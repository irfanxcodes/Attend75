"""
Notice Service — Orchestrator for notice API operations.
"""

import logging
import os
import threading
import time
from datetime import datetime

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError

from db.models.notice import Notice
from db.models.notice_baseline import NoticeBaseline
from db.models.student_registry import StudentRegistry
from db.models.user_notice import UserNotice
from db.session import SessionLocal
from services.session_store import session_store

logger = logging.getLogger(__name__)

# How long a student's portal notice list stays fresh, and how long to wait
# before retrying after the portal could not be read.
_PORTAL_LIST_TTL_SECONDS = float(os.getenv("NOTICE_PORTAL_LIST_TTL_SECONDS", "900"))
_PORTAL_LIST_RETRY_SECONDS = 120.0
# "failed" = the PDF could not be read; the notice is still on the portal list,
# so it is shown with its title. The fallback feed only ever returns "done" IDs.
_LISTABLE_STATUSES = ("done", "failed")


def _is_student_upload(title: str | None) -> bool:
    upper = (title or "").upper()
    return upper.startswith("[STUDENT_TIMETABLE]") or upper.startswith("[STUDENT_UPLOAD]")


# One-time fresh start: each student begins with their newest 5 portal notices.
# Anything newer is added without a limit.
_FRESH_START_COUNT = 5


def apply_notice_baseline(roll_number: str, notices: list[dict]) -> list[dict]:
    """
    Drop notices older than the student's starting point.

    The first read stores the id of the student's 5th newest notice. Later
    reads keep that point, so notices published afterwards all come through.
    """
    ids = sorted((int(n["notice_id"]) for n in notices), reverse=True)
    if not ids:
        return notices
    newest = ids[:_FRESH_START_COUNT]
    try:
        with SessionLocal() as session:
            row = session.get(NoticeBaseline, roll_number)
            if row is None:
                row = NoticeBaseline(roll_number=roll_number, baseline_notice_id=newest[-1])
                try:
                    with session.begin_nested():
                        session.add(row)
                except IntegrityError:
                    row = session.get(NoticeBaseline, roll_number)
                session.commit()
            baseline = row.baseline_notice_id
    except Exception:
        logger.warning("Notices: baseline lookup failed for %s", roll_number, exc_info=True)
        baseline = newest[-1]  # fail closed to the newest 5
    return [n for n in notices if int(n["notice_id"]) >= baseline]


def remember_portal_notice_list(record, notices: list[dict]) -> list[dict]:
    """
    Store the notice IDs listed on this student's own portal notice board.
    Returns the notices after the fresh-start cut-off.
    """
    if not notices:
        return notices  # an empty list means the page could not be read, not "no notices"
    notices = apply_notice_baseline(record.roll_number, notices)
    record.portal_notice_ids = {int(n["notice_id"]) for n in notices}
    record.portal_notices_checked_at = time.time()
    return notices


def refresh_portal_notice_list(record, force: bool = False) -> bool:
    """
    Read the student's own Notice.aspx list so the feed shows exactly what the
    portal shows them. The portal filters that list by program, semester and
    batch; the app cannot reliably work that out from notice titles.

    Returns True when a list (fresh or older) is available for this student.
    """
    def _fresh() -> bool:
        return (record.portal_notice_ids is not None
                and time.time() - record.portal_notices_checked_at < _PORTAL_LIST_TTL_SECONDS)

    if not force:
        if _fresh():
            return True
        if time.time() < record.portal_notices_retry_after:
            return record.portal_notice_ids is not None

    from services.notice_scraper import scrape_notice_list

    with record.scraper_lock:
        # Another request (e.g. the stats call) may have refreshed while we waited.
        if not force and _fresh():
            return True
        notices = scrape_notice_list(record.scraper)
        if not notices:
            # Usually an expired portal session: re-login when credentials are stored.
            from colleges.contracts import PortalNetworkError
            from services.auth_service import _try_refresh_portal_session
            try:
                if _try_refresh_portal_session(record):
                    notices = scrape_notice_list(record.scraper)
            except PortalNetworkError:
                pass  # portal busy: keep the last known list, retry later

    if not notices:
        record.portal_notices_retry_after = time.time() + _PORTAL_LIST_RETRY_SECONDS
        logger.warning("Notices: could not read portal notice list for %s", record.roll_number)
        return record.portal_notice_ids is not None

    notices = remember_portal_notice_list(record, notices)
    _queue_discovered_notices(record, notices)
    return True


def _queue_discovered_notices(record, notices: list[dict]) -> None:
    """Process notices on this student's list that the app has never stored."""
    from services.notice_scheduler import _filter_new_notices, notice_scheduler

    try:
        new_notices = _filter_new_notices(notices)
    except Exception:
        logger.warning("Notices: could not check for new notices", exc_info=True)
        return
    if not new_notices:
        return
    source_program = record.program_full or record.program_sn
    threading.Thread(
        target=notice_scheduler.process_discovered,
        args=(new_notices, record, source_program),
        daemon=True,
        name=f"notice-discover-{record.roll_number}",
    ).start()


def _ensure_portal_notice_list(record) -> None:
    try:
        refresh_portal_notice_list(record)
    except Exception:
        logger.warning("Notices: portal notice list refresh failed for %s", record.roll_number, exc_info=True)


def _visible_notice_ids(session, record, program: str | None) -> set[int]:
    """
    IDs of notices this student may see in their feed.

    The student's portal notice board is authoritative for program, semester,
    and batch visibility. If it cannot be read and there is no cached list, the
    service returns no notices rather than guessing and exposing another term.
    Bookmarks are state, not an authorization source.
    """
    _ = session, program  # kept in the signature for existing callers
    if record.portal_notice_ids is None:
        return set()
    return set(record.portal_notice_ids)


def can_view_notice(record, notice: Notice) -> bool:
    """Whether this student may open, bookmark, dismiss, or download a notice."""
    if _is_student_upload(notice.title):
        return (notice.source_program or "").strip().upper() == record.roll_number.strip().upper()
    if record.portal_notice_ids is None:
        return False
    return notice.notice_id in record.portal_notice_ids


def _get_or_create_user_notice(session, roll_number: str, notice_id: int, now: datetime) -> tuple[UserNotice, bool]:
    """
    Return (row, created). Two requests for the same notice (e.g. the detail
    page and the PDF opening together) used to both insert and hit the
    uq_user_notice constraint; the loser now reuses the winner's row.
    """
    def _find():
        return (
            session.query(UserNotice)
            .filter(UserNotice.user_id == roll_number, UserNotice.notice_id == notice_id)
            .one_or_none()
        )

    row = _find()
    if row is not None:
        return row, False
    row = UserNotice(user_id=roll_number, notice_id=notice_id, created_at=now)
    try:
        with session.begin_nested():
            session.add(row)
    except IntegrityError:
        existing = _find()
        if existing is None:
            raise
        return existing, False
    return row, True


def get_student_program(roll_number: str) -> str | None:
    """Look up the student's program from student_registry."""
    with SessionLocal() as session:
        record = session.query(StudentRegistry.program).filter(
            func.upper(StudentRegistry.roll_number) == roll_number.strip().upper()
        ).one_or_none()
        return record.program if record else None


def fetch_notices_for_user(
    token: str,
    limit: int = 10,
    offset: int = 0,
    category: str | None = None,
    include_dismissed: bool = False,
) -> dict:
    """Fetch paginated notices: the ones on this student's own portal notice board."""
    record = session_store.get(token)
    if record is None:
        raise PermissionError("Session expired")

    roll_number = record.roll_number
    program = get_student_program(roll_number) or record.program_full or record.program_sn
    _ensure_portal_notice_list(record)

    with SessionLocal() as session:
        visible_ids = _visible_notice_ids(session, record, program)
        query = session.query(Notice).filter(
            Notice.processing_status.in_(_LISTABLE_STATUSES),
            Notice.notice_id.in_(visible_ids),
        )

        # Category filter
        if category and category != "All":
            query = query.filter(Notice.category == category)

        # Dismiss filter
        if not include_dismissed:
            dismissed_ids = (
                session.query(UserNotice.notice_id)
                .filter(UserNotice.user_id == roll_number, UserNotice.dismissed == True)
                .subquery()
            )
            query = query.filter(~Notice.notice_id.in_(dismissed_ids))

        total = query.count()
        notices = (
            query.order_by(Notice.notice_id.desc())
            .offset(offset)
            .limit(limit)
            .all()
        )

        # Get user interaction states
        notice_ids = [n.notice_id for n in notices]
        user_states = {}
        if notice_ids:
            user_notice_rows = (
                session.query(UserNotice)
                .filter(UserNotice.user_id == roll_number, UserNotice.notice_id.in_(notice_ids))
                .all()
            )
            for un in user_notice_rows:
                user_states[un.notice_id] = {
                    "bookmarked": un.bookmarked,
                    "dismissed": un.dismissed,
                    "opened": un.opened_at is not None,
                }

        result_notices = []
        for n in notices:
            state = user_states.get(n.notice_id, {})
            result_notices.append({
                "noticeId": n.notice_id,
                "title": n.title,
                "portalDate": n.portal_date.isoformat() if n.portal_date else None,
                "category": n.category,
                "categoryConfidence": n.category_confidence,
                "summary": n.summary,
                "deadline": n.deadline.isoformat() if n.deadline else None,
                "deadlineRaw": n.deadline_raw,
                "priority": n.priority,
                "isImportant": n.is_important,
                "keywords": n.keywords,
                "bookmarked": state.get("bookmarked", False),
                "dismissed": state.get("dismissed", False),
                "isRead": state.get("opened", False),
            })

    return {"notices": result_notices, "total": total, "limit": limit, "offset": offset}


def get_notice_detail(token: str, notice_id: int) -> dict | None:
    """Get full notice detail and mark as opened."""
    record = session_store.get(token)
    if record is None:
        raise PermissionError("Session expired")

    roll_number = record.roll_number
    now = datetime.utcnow()
    _ensure_portal_notice_list(record)

    with SessionLocal() as session:
        notice = session.query(Notice).filter(Notice.notice_id == notice_id).one_or_none()
        if not notice or not can_view_notice(record, notice):
            return None

        # Update viewed count
        notice.viewed_count += 1

        # Update user_notices
        user_notice, _ = _get_or_create_user_notice(session, roll_number, notice_id, now)
        user_notice.last_viewed = now
        if not user_notice.opened_at:
            user_notice.opened_at = now

        session.commit()

        return {
            "noticeId": notice.notice_id,
            "title": notice.title,
            "portalDate": notice.portal_date.isoformat() if notice.portal_date else None,
            "category": notice.category,
            "categoryConfidence": notice.category_confidence,
            "summary": notice.summary,
            "extractedText": notice.extracted_text,
            "cleanedText": notice.cleaned_text,
            "keywords": notice.keywords,
            "deadline": notice.deadline.isoformat() if notice.deadline else None,
            "deadlineRaw": notice.deadline_raw,
            "priority": notice.priority,
            "isImportant": notice.is_important,
            "targetProgram": notice.target_program,
            "pdfUrlPath": notice.pdf_url_path,
            "bookmarked": user_notice.bookmarked if user_notice else False,
            "dismissed": user_notice.dismissed if user_notice else False,
        }


def get_notice_stats(token: str) -> dict:
    """Get notice counts: unread, critical, bookmarked, dismissed, total."""
    record = session_store.get(token)
    if record is None:
        raise PermissionError("Session expired")

    roll_number = record.roll_number
    program = get_student_program(roll_number) or record.program_full or record.program_sn
    _ensure_portal_notice_list(record)

    with SessionLocal() as session:
        base_query = session.query(Notice).filter(
            Notice.processing_status.in_(_LISTABLE_STATUSES),
            Notice.notice_id.in_(_visible_notice_ids(session, record, program)),
        )

        # Get user interactions
        user_notices = (
            session.query(UserNotice)
            .filter(UserNotice.user_id == roll_number)
            .all()
        )
        read_ids = {un.notice_id for un in user_notices if un.opened_at}
        bookmarked_ids = {un.notice_id for un in user_notices if un.bookmarked}
        dismissed_ids = {un.notice_id for un in user_notices if un.dismissed}

        # All visible notice IDs
        visible_ids = {row[0] for row in base_query.with_entities(Notice.notice_id).all()}
        total = len(visible_ids - dismissed_ids)
        unread = len(visible_ids - read_ids - dismissed_ids)

        # Critical (priority > 60, not dismissed)
        critical = base_query.filter(Notice.priority > 60, ~Notice.notice_id.in_(dismissed_ids)).count()

    return {
        "unread": unread,
        "critical": critical,
        "bookmarked": len(bookmarked_ids & visible_ids),
        "dismissed": len(dismissed_ids & visible_ids),
        "total": total,
    }


def toggle_bookmark(token: str, notice_id: int) -> dict:
    """Toggle a bookmark only for a notice visible to this student."""
    record = session_store.get(token)
    if record is None:
        raise PermissionError("Session expired")

    roll_number = record.roll_number
    now = datetime.utcnow()
    _ensure_portal_notice_list(record)

    with SessionLocal() as session:
        notice = session.query(Notice).filter(Notice.notice_id == notice_id).one_or_none()
        if not notice or not can_view_notice(record, notice):
            raise LookupError("Notice not found")
        user_notice, created = _get_or_create_user_notice(session, roll_number, notice_id, now)
        user_notice.bookmarked = True if created else not user_notice.bookmarked
        new_state = user_notice.bookmarked
        session.commit()

    return {"bookmarked": new_state}


def dismiss_notice(token: str, notice_id: int) -> dict:
    """Dismiss a notice only if it is visible to this student."""
    record = session_store.get(token)
    if record is None:
        raise PermissionError("Session expired")

    roll_number = record.roll_number
    now = datetime.utcnow()
    _ensure_portal_notice_list(record)

    with SessionLocal() as session:
        notice = session.query(Notice).filter(Notice.notice_id == notice_id).one_or_none()
        if not notice or not can_view_notice(record, notice):
            raise LookupError("Notice not found")
        user_notice, _ = _get_or_create_user_notice(session, roll_number, notice_id, now)
        user_notice.dismissed = True
        session.commit()

    return {"dismissed": True}
