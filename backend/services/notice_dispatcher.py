"""
Notice Dispatcher — runs after new notices are processed.

Notice push alerts were removed in Dec 2026: no notice (including timetable
notices) sends a push. This module still:
- stamps notification_sent_at on new notices, atomically, so they are never
  picked up again by the scheduler's "undispatched" retry and could never send
  a backlog if alerts were turned back on;
- when a new class timetable notice arrives, refreshes students' timetable
  subjects and reschedules today's class reminders from the new timetable.
"""

import logging
from datetime import datetime, timezone

from db.models.notice import Notice
from db.session import IS_POSTGRES, SessionLocal

logger = logging.getLogger(__name__)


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


def dispatch_for_new_notices(notice_ids: list[int]) -> int:
    """
    Stamp newly processed notices and refresh class reminders when a new
    timetable arrived. Sends no push. Returns the number of notices stamped.
    """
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
            timetable_notices = [n for n in notices if is_timetable_change_title(n.title)]
            if timetable_notices:
                reschedule_notice_id = timetable_notices[-1].notice_id
            stamped = len(notices)
            session.commit()
        except Exception:
            session.rollback()
            raise

    # Timetable follow-up runs only after the stamps are committed.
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

    return stamped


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
