"""
Notice Dispatcher — Enqueues push notifications when new notices are scraped.

Called from notice_scheduler after process_batch succeeds. Handles:
- Individual notice notifications (Req 3)
- Batch consolidation when >3 notices arrive together (Req 3.3)
- Timetable-change detection and cache invalidation (Req 13)
- Idempotent dispatch via notification_sent_at field on Notice
"""

import logging
from datetime import datetime, timezone

from sqlalchemy import or_

from db.models.notification_preference import NotificationPreference
from db.models.notice import Notice
from db.models.push_subscription import PushSubscription
from db.models.student_registry import StudentRegistry
from db.session import IS_POSTGRES, SessionLocal
from services import notification_queue
from services.payload_builder import (
    build_payload,
    highest_priority_category,
    is_high_priority,
    notice_deep_link,
)
from services.preference_filter import get_or_create_preferences, should_send_notice

logger = logging.getLogger(__name__)

BATCH_CONSOLIDATION_THRESHOLD = 5  # >5 new notices in one cycle → single summary

_ROMAN_SEMESTERS = {
    "I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6,
    "VII": 7, "VIII": 8, "IX": 9, "X": 10, "XI": 11, "XII": 12,
}


def _semester_number(value) -> int | None:
    """Parse numeric or Roman semester labels without the timetable PDF stack."""
    if value is None:
        return None
    import re

    text = str(value).strip().upper()
    if not text:
        return None

    def convert(token: str) -> int | None:
        if token.isdigit():
            number = int(token)
            return number if 1 <= number <= 12 else None
        return _ROMAN_SEMESTERS.get(token)

    direct = convert(text)
    if direct is not None:
        return direct
    match = re.search(r"\bSEM(?:ESTER)?\b\.?\s*[-:]?\s*([IVX]+|\d{1,2})\b", text)
    if match:
        return convert(match.group(1))
    match = re.search(r"\b(\d{1,2})(?:ST|ND|RD|TH)?\s*SEM", text) or re.search(
        r"\b([IVX]+)\s+SEM", text
    )
    return convert(match.group(1)) if match else None


def is_timetable_change_title(title: str) -> bool:
    """
    True iff title contains TIMETABLE or TIME TABLE and does NOT contain
    SPECIAL, SUMMER, REMEDIAL, or EXAM. Mirrors timetable_service filtering.
    """
    upper = (title or "").upper()
    if "TIMETABLE" not in upper and "TIME TABLE" not in upper:
        return False
    for excluded in ("SPECIAL", "SUMMER", "REMEDIAL", "EXAM"):
        if excluded in upper:
            return False
    return True


def _preferences_for_dispatch(roll_number: str, session):
    """Read or create preferences inside the dispatch transaction."""
    if session is None:
        return get_or_create_preferences(roll_number)

    prefs = (
        session.query(NotificationPreference)
        .filter(NotificationPreference.roll_number == roll_number)
        .one_or_none()
    )
    if prefs is None:
        now = datetime.now(timezone.utc)
        prefs = NotificationPreference(
            roll_number=roll_number,
            created_at=now,
            updated_at=now,
        )
        session.add(prefs)
        session.flush()
    return prefs


def dispatch_for_new_notices(notice_ids: list[int]) -> int:
    """Atomically stamp notices and enqueue their push notification jobs."""
    if not notice_ids:
        return 0

    now = datetime.now(timezone.utc)
    reschedule_notice_id: int | None = None

    with SessionLocal() as session:
        try:
            query = session.query(Notice).filter(
                Notice.notice_id.in_(notice_ids),
                Notice.processing_status == "done",
                Notice.notification_sent_at.is_(None),
            )
            # Concurrent PostgreSQL dispatchers must claim disjoint notices.
            # SQLite remains compatible and relies on its normal write locking.
            if IS_POSTGRES:
                query = query.with_for_update(skip_locked=True)
            notices = query.all()

            if not notices:
                return 0

            for notice in notices:
                notice.notification_sent_at = now
            session.flush()

            timetable_notices = [n for n in notices if is_timetable_change_title(n.title)]
            regular_notices = [n for n in notices if not is_timetable_change_title(n.title)]
            enqueued_count = 0

            if timetable_notices:
                all_timetable_targets: set[str] = set()
                best_timetable_title = timetable_notices[-1].title
                for notice in timetable_notices:
                    all_timetable_targets.update(
                        _subscribed_students_for_program(
                            notice.source_program,
                            notice.target_semesters,
                            session=session,
                        )
                    )

                for roll in all_timetable_targets:
                    payload = build_payload(
                        category="timetable",
                        title="Timetable Updated",
                        body=best_timetable_title[:100],
                        deep_link="/app/notices",
                        priority="standard",
                    )
                    notification_queue.enqueue(
                        "push_send",
                        {"roll_number": roll, "notification": payload},
                        target_roll=roll,
                        session=session,
                    )
                    enqueued_count += 1
                reschedule_notice_id = timetable_notices[-1].notice_id

            if len(regular_notices) > BATCH_CONSOLIDATION_THRESHOLD:
                enqueued_count += _dispatch_consolidated(regular_notices, now, session)
            else:
                for notice in regular_notices:
                    enqueued_count += _dispatch_single_notice(notice, now, session)

            # The notice stamps and all queue rows become visible together.
            session.commit()
        except Exception:
            session.rollback()
            raise

    # Start non-transactional timetable follow-up only after the atomic commit.
    if reschedule_notice_id is not None:
        try:
            from services.timetable_service import _timetable_cache
            _timetable_cache.clear()
        except ImportError:
            pass

        try:
            import threading
            thread = threading.Thread(
                target=_reschedule_todays_reminders_for_new_timetable,
                args=(reschedule_notice_id,),
                daemon=True,
                name="timetable-subject-refresh",
            )
            thread.start()
        except Exception as refresh_exc:
            logger.warning("Failed to start timetable reschedule thread: %s", refresh_exc)

    return enqueued_count


def _dispatch_single_notice(notice: Notice, now: datetime, session=None) -> int:
    """Enqueue push_send jobs for a single notice to all matching subscribers."""
    targets = _subscribed_students_for_program(
        notice.source_program, notice.target_semesters, session=session
    )
    priority = "high" if is_high_priority(notice.category, notice.priority) else "standard"
    count = 0

    for roll in targets:
        prefs = _preferences_for_dispatch(roll, session)
        if not should_send_notice(prefs, notice.category):
            continue

        payload = build_payload(
            category="notice",
            title=notice.title[:80],
            body=(notice.summary or notice.title)[:100],
            deep_link=notice_deep_link(notice.notice_id),
            priority=priority,
        )
        notification_queue.enqueue(
            "push_send",
            {"roll_number": roll, "notification": payload},
            target_roll=roll,
            priority=1 if priority == "high" else 0,
            session=session,
        )
        count += 1

    return count


def _dispatch_consolidated(notices: list, now: datetime, session) -> int:
    """
    Batch consolidation: >3 notices in one dispatch → single summary notification.
    Uses the highest-priority category from the batch (Req 3.3).
    """
    categories = [n.category for n in notices]
    top_category = highest_priority_category(categories)
    has_high = any(is_high_priority(n.category, n.priority) for n in notices)
    priority = "high" if has_high else "standard"

    # Get the union of all targeted programs, keyed by (program, target_semesters) pair
    # so semester-specific notices don't bleed into other semesters.
    all_targets: set[str] = set()
    for notice in notices:
        all_targets.update(
            _subscribed_students_for_program(
                notice.source_program, notice.target_semesters, session=session
            )
        )

    count = 0
    for roll in all_targets:
        prefs = _preferences_for_dispatch(roll, session)
        if not prefs.notices_enabled:
            continue

        payload = build_payload(
            category="notice",
            title=f"{len(notices)} new notices",
            body=f"Including {top_category} and {len(notices) - 1} more",
            deep_link="/app/notices",
            priority=priority,
        )
        notification_queue.enqueue(
            "push_send",
            {"roll_number": roll, "notification": payload},
            target_roll=roll,
            priority=1 if priority == "high" else 0,
            session=session,
        )
        count += 1

    return count


def _subscribed_students_for_program(
    program: str | None,
    target_semesters: str | None = None,
    session=None,
) -> list[str]:
    """Select subscribed students with robust program and semester matching."""
    wanted_semesters = {
        number
        for label in (target_semesters or "").split(",")
        if (number := _semester_number(label)) is not None
    }

    owns_session = session is None
    if owns_session:
        session = SessionLocal()
    try:
        query = session.query(
            PushSubscription.roll_number,
            StudentRegistry.current_semester,
        ).join(
            StudentRegistry,
            StudentRegistry.roll_number == PushSubscription.roll_number,
            isouter=True,
        )

        if program:
            query = query.filter(
                or_(
                    StudentRegistry.program == program,
                    StudentRegistry.program.is_(None),
                )
            )

        rows = query.distinct().all()
        rolls: list[str] = []
        seen: set[str] = set()
        for roll, current_semester in rows:
            if roll in seen:
                continue
            if wanted_semesters:
                student_semester = _semester_number(current_semester)
                if student_semester is not None and student_semester not in wanted_semesters:
                    continue
            seen.add(roll)
            rolls.append(roll)
        return rolls
    finally:
        if owns_session:
            session.close()


def _reschedule_todays_reminders_for_new_timetable(notice_id: int) -> None:
    """
    Called in a daemon thread whenever a new timetable notice is scraped.

    Does three things, all without any portal requests:

    1. Cancel today's still-pending timetable/digest reminder jobs that were
       built from the old timetable schedule. Jobs that have already fired
       (scheduled_at <= now) are left alone.

    2. Re-validate every push subscriber's has_timetable flag against the new
       timetable (their cached_subjects_json subjects may map to different
       classes/sections in the new schedule).

    3. Re-run schedule_reminders_for_today() so new jobs are created from the
       new timetable. This only enqueues reminders for classes that haven't
       started yet (reminder_time > now), so already-delivered reminders are
       not duplicated.
    """
    try:
        # Step 1: cancel stale jobs from old timetable
        from services.notification_queue import cancel_pending_timetable_jobs_for_today
        cancelled = cancel_pending_timetable_jobs_for_today()
        logger.info(
            "_reschedule_todays_reminders: cancelled %d stale jobs for notice %d",
            cancelled, notice_id,
        )

        # Step 2: re-validate has_timetable for all subscribers against new schedule
        from services.timetable_subject_resolver import refresh_all_subscribers_from_timetable
        stats = refresh_all_subscribers_from_timetable(notice_id=notice_id)
        logger.info("_reschedule_todays_reminders: subject refresh stats=%s", stats)

        # Step 3: re-enqueue today's reminders from the new timetable
        from services.timetable_reminder_engine import schedule_reminders_for_today
        enqueued = schedule_reminders_for_today()
        logger.info(
            "_reschedule_todays_reminders: re-enqueued %d jobs from new timetable notice %d",
            enqueued, notice_id,
        )
    except Exception as exc:
        logger.exception(
            "_reschedule_todays_reminders_for_new_timetable failed (notice %d): %s",
            notice_id, exc,
        )


def _refresh_subjects_from_new_timetable(notice_id: int | None = None) -> None:
    """Kept for backwards compatibility — delegates to the full reschedule flow."""
    if notice_id is not None:
        _reschedule_todays_reminders_for_new_timetable(notice_id)
    else:
        try:
            from services.timetable_subject_resolver import refresh_all_subscribers_from_timetable
            stats = refresh_all_subscribers_from_timetable(notice_id=None)
            logger.info("_refresh_subjects_from_new_timetable (no notice_id): %s", stats)
        except Exception as exc:
            logger.exception("_refresh_subjects_from_new_timetable failed: %s", exc)
