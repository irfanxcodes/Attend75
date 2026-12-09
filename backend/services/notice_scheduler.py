"""
Notice Scheduler — Periodic background notice scraping every 30 minutes.
"""

import logging
import threading
import time
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func

from db.models.notice import Notice
from db.session import SessionLocal
from services.notice_processor import PROCESSING_VERSION, process_batch
from services.notice_scraper import scrape_notice_list
from services.session_store import session_store

logger = logging.getLogger(__name__)

_INTERVAL_SECONDS = 1800  # 30 minutes
_FAILED_NOTICE_RETRY_COOLDOWN_SECONDS = 6 * 3600
_FAILED_NOTICE_MAX_AGE_DAYS = 30


class NoticeScheduler:
    def __init__(self):
        self._running = False
        self._lock = threading.Lock()
        self._state_lock = threading.Lock()
        self._timer: threading.Timer | None = None
        self._scrape_in_progress = False

    def start(self):
        """Start one timer chain and schedule its first cycle immediately."""
        with self._state_lock:
            if self._running:
                logger.debug("NoticeScheduler already running")
                return
            self._running = True
        self._schedule_next(delay_seconds=0)
        logger.info("NoticeScheduler started (interval=%ds)", _INTERVAL_SECONDS)

    def stop(self):
        """Stop the scheduler gracefully."""
        with self._state_lock:
            self._running = False
            timer = self._timer
            self._timer = None
        if timer:
            timer.cancel()
        logger.info("NoticeScheduler stopped")

    @property
    def is_scraping(self) -> bool:
        return self._scrape_in_progress

    def _schedule_next(self, delay_seconds: float | None = None):
        delay = _INTERVAL_SECONDS if delay_seconds is None else delay_seconds
        with self._state_lock:
            if not self._running:
                return
            if self._timer is not None and self._timer.is_alive():
                return
            timer = threading.Timer(delay, self._run_cycle)
            timer.daemon = True
            self._timer = timer
            timer.start()

    def _run_cycle(self):
        """Run one scrape cycle, then schedule one successor after completion."""
        with self._state_lock:
            if not self._running:
                return
            if self._timer is threading.current_thread():
                self._timer = None
        try:
            self._execute_scrape()
        except Exception as exc:
            logger.exception("NoticeScheduler cycle failed: %s", exc)
        finally:
            self._schedule_next()

    def _execute_scrape(self):
        """Pick one active session per program and scrape notices for each."""
        with self._lock:
            if self._scrape_in_progress:
                logger.debug("Scrape already in progress, skipping")
                return
            self._scrape_in_progress = True

        try:
            # Only use FRESH sessions (portal cookies last ~30-60 min; skip sessions
            # last accessed more than 20 minutes ago — their portal cookies are stale)
            MAX_SESSION_AGE_FOR_SCRAPING = 1200  # 20 minutes
            sessions_by_program = {}
            now = time.time()
            with session_store._lock:
                for r in session_store._sessions.values():
                    if (now - r.last_accessed_at) > MAX_SESSION_AGE_FOR_SCRAPING:
                        continue  # Stale — portal cookies likely expired
                    prog = r.program_full or r.program_sn or "unknown"
                    if prog not in sessions_by_program:
                        sessions_by_program[prog] = r

            if not sessions_by_program:
                logger.debug("No fresh sessions available for notice scraping (all sessions stale)")
                return

            for prog, record in sessions_by_program.items():
                try:
                    scraper = record.scraper
                    source_program = record.program_full or record.program_sn

                    with record.scraper_lock:
                        notices = scrape_notice_list(scraper)
                    if not notices:
                        continue
                    from services.notice_service import remember_portal_notice_list
                    notices = remember_portal_notice_list(record, notices)

                    new_notices = _filter_new_notices(notices)
                    if not new_notices:
                        continue

                    logger.info("Scheduled scrape found %d new notices for program=%s", len(new_notices), prog)
                    with record.scraper_lock:
                        process_batch(new_notices, scraper, source_program=source_program)
                    # Dispatch push notifications for newly processed notices
                    try:
                        from services.notice_dispatcher import dispatch_for_new_notices
                        processed_ids = [n["notice_id"] for n in new_notices]
                        dispatch_for_new_notices(processed_ids)
                    except Exception as dispatch_exc:
                        logger.warning("Notice dispatch failed for program=%s: %s", prog, dispatch_exc)
                except Exception as exc:
                    logger.warning("Scheduled scrape failed for program=%s: %s", prog, exc)

        finally:
            self._scrape_in_progress = False

    def trigger_immediate(self, scraper, source_program: str | None = None, record=None) -> dict:
        """Trigger an immediate scrape (called from API endpoint)."""
        with self._lock:
            if self._scrape_in_progress:
                return {"status": "in_progress", "message": "Scrape already running"}
            self._scrape_in_progress = True

        try:
            notices = scrape_notice_list(scraper)
            if not notices:
                return {"status": "done", "new_count": 0, "message": "No notices found"}
            if record is not None:
                from services.notice_service import remember_portal_notice_list
                notices = remember_portal_notice_list(record, notices)

            new_notices = _filter_new_notices(notices)
            if not new_notices:
                return {"status": "done", "new_count": 0, "message": "All notices already processed"}

            count = process_batch(new_notices, scraper, source_program=source_program)
            # Dispatch push notifications for newly processed notices
            try:
                from services.notice_dispatcher import dispatch_for_new_notices
                processed_ids = [n["notice_id"] for n in new_notices]
                dispatch_for_new_notices(processed_ids)
            except Exception as dispatch_exc:
                logger.warning("Notice dispatch failed on immediate scrape: %s", dispatch_exc)
            return {"status": "done", "new_count": count, "message": f"{count} new notices processed"}
        finally:
            self._scrape_in_progress = False


    def process_discovered(self, notices: list[dict], record, source_program: str | None = None) -> int:
        """
        Process notices found on one student's portal list that the app has
        never stored, then dispatch pushes for them. The scheduler only reads
        one student's list per program, so notices aimed at other semesters
        were otherwise never picked up. Skipped if a scrape is already running;
        they are found again on the student's next list refresh.
        """
        with self._lock:
            if self._scrape_in_progress:
                return 0
            self._scrape_in_progress = True
        try:
            new_notices = _filter_new_notices(notices)
            if not new_notices:
                return 0
            logger.info("Found %d new notices on %s's portal list", len(new_notices), record.roll_number)
            with record.scraper_lock:
                count = process_batch(new_notices, record.scraper, source_program=source_program)
            try:
                from services.notice_dispatcher import dispatch_for_new_notices
                dispatch_for_new_notices([n["notice_id"] for n in new_notices])
            except Exception as dispatch_exc:
                logger.warning("Notice dispatch failed for discovered notices: %s", dispatch_exc)
            return count
        except Exception:
            logger.exception("Processing discovered notices failed for %s", record.roll_number)
            return 0
        finally:
            self._scrape_in_progress = False


def _filter_new_notices(notices: list[dict]) -> list[dict]:
    """Return unseen, failed, or undispatched notices.

    ``processing_version`` marks notices introduced before the atomic dispatch
    gate. The startup migration stamps those once so legacy notices cannot spam
    users, while newer dispatch failures remain retryable.

    A failed notice (its PDF could not be read) is retried at most every
    _FAILED_NOTICE_RETRY_COOLDOWN_SECONDS, and only while it is less than
    _FAILED_NOTICE_MAX_AGE_DAYS old, so a PDF that never loads is not
    downloaded forever.
    """
    notice_ids = [n["notice_id"] for n in notices]
    if not notice_ids:
        return []
    with SessionLocal() as session:
        rows = session.query(
            Notice.notice_id,
            Notice.processing_status,
            Notice.notification_sent_at,
            Notice.processing_version,
            Notice.updated_at,
            Notice.portal_date,
            func.coalesce(func.length(Notice.cleaned_text), 0).label("text_length"),
        ).filter(Notice.notice_id.in_(notice_ids)).all()

    failed_retry_cutoff = datetime.now(timezone.utc) - timedelta(
        seconds=_FAILED_NOTICE_RETRY_COOLDOWN_SECONDS
    )
    oldest_retry_date = date.today() - timedelta(days=_FAILED_NOTICE_MAX_AGE_DAYS)
    by_id = {row.notice_id: row for row in rows}
    selected = []
    for n in notices:
        row = by_id.get(n["notice_id"])
        if row is None:
            selected.append(n)
            continue
        if row.processing_status == "failed":
            if row.portal_date is not None and row.portal_date < oldest_retry_date:
                continue
            updated_at = row.updated_at
            if updated_at is not None and updated_at.tzinfo is None:
                updated_at = updated_at.replace(tzinfo=timezone.utc)
            if updated_at is None or updated_at <= failed_retry_cutoff:
                selected.append(n)
            continue
        if row.notification_sent_at is None and (row.processing_version or 1) >= 2:
            selected.append(n)
            continue
        # Stored with no text before PDFs from the Lambda tier were decoded:
        # re-read it once. The push was already sent, so none is re-sent.
        if (
            row.processing_status == "done"
            and (row.processing_version or 1) < PROCESSING_VERSION
            and not row.text_length
            and (row.portal_date is None or row.portal_date >= oldest_retry_date)
        ):
            selected.append(n)
    return selected


# Global scheduler instance
notice_scheduler = NoticeScheduler()
