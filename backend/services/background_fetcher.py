"""
Background Fetcher — Queue-based portal login for Firebase-linked premium students.

Runs every 6 hours (6:00 AM, 12:00 PM, 6:00 PM, 12:00 AM IST).
For each eligible student: decrypt credentials → login → fetch attendance →
compare via attendance_monitor → update student_registry → logout.

Rate limiting: 10-second spacing between portal logins. Round-robin ordering
(least-recently-fetched first). Skips students inactive >30 days.
"""

import logging
import threading
import time
from datetime import datetime, timedelta, timezone

from db.models.background_fetch_state import BackgroundFetchState
from db.models.portal_credential import PortalCredential
from db.models.student_registry import StudentRegistry
from db.models.user import User
from db.session import SessionLocal
from services.crypto_service import credential_crypto_service

logger = logging.getLogger(__name__)

IST = timezone(timedelta(hours=5, minutes=30))
FETCH_INTERVAL_SECONDS = 6 * 3600  # 6 hours
LOGIN_SPACING_SECONDS = 10
MAX_RETRIES_PER_JOB = 2
PAUSE_AFTER_CONSECUTIVE_FAILURES = 3
PAUSE_DURATION_HOURS = 24
INACTIVE_THRESHOLD_DAYS = 30
_UTC_MIN = datetime.min.replace(tzinfo=timezone.utc)


def _as_utc(value: datetime | None) -> datetime | None:
    """Return value as an aware UTC datetime. Naive values (SQLite, old rows) are treated as UTC."""
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


# background_fetch_state.last_fetch_status is VARCHAR(16). "transient_failure"
# (17 chars) and "invalid_credentials" (19) do not fit, so on PostgreSQL the
# first failed fetch raised StringDataRightTruncation and ended the whole cycle.
# Results keep their long names in code; these short forms are what is stored.
_STORED_STATUS = {
    "success": "success",
    "transient_failure": "transient",
    "invalid_credentials": "invalid_creds",
}


def _stored_status(status: str) -> str:
    return _STORED_STATUS.get(status, status)[:16]


def get_eligible_students() -> list[dict]:
    """
    Get students with valid portal credentials eligible for background fetch.
    Ordered by last_fetch_at ascending (round-robin, least-recently-fetched first).
    Excludes: inactive >30 days, invalid credentials, paused students.
    """
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=INACTIVE_THRESHOLD_DAYS)

    with SessionLocal() as session:
        # Join: PortalCredential → User → StudentRegistry
        rows = (
            session.query(
                PortalCredential.roll_number,
                PortalCredential.encrypted_password,
                PortalCredential.status,
            )
            .join(User, User.id == PortalCredential.user_id)
            .join(StudentRegistry, StudentRegistry.roll_number == PortalCredential.roll_number)
            .filter(
                PortalCredential.status == "valid",
                StudentRegistry.last_seen_at >= cutoff,
            )
            .all()
        )

        eligible = []
        for roll, encrypted_pw, cred_status in rows:
            # Check BackgroundFetchState for eligibility
            state = session.query(BackgroundFetchState).filter(BackgroundFetchState.roll_number == roll).one_or_none()
            if state and _as_utc(state.next_eligible_at) > now:
                continue  # Paused
            eligible.append({
                "roll_number": roll,
                "encrypted_password": encrypted_pw,
                "last_fetch_at": state.last_fetch_at if state else None,
            })

    # Sort by last_fetch_at ascending (least recently fetched first)
    eligible.sort(key=lambda x: _as_utc(x["last_fetch_at"]) or _UTC_MIN)
    return eligible


def process_single_fetch(roll_number: str, encrypted_password: str) -> dict:
    """
    Perform a single background attendance fetch for one student.
    Returns {"status": "success"|"invalid_credentials"|"transient_failure", ...}
    """
    from scrapers.portal_scraper import PortalScraper, PortalAuthenticationError, PortalNetworkError
    from services.stage_preserving_session import StagePreservingSession
    from services.tier_selector import get_scraper_config, mark_current_tier_failed

    try:
        password = credential_crypto_service.decrypt(encrypted_password)
        logger.debug("Background fetch: decrypted credentials for %s", roll_number)
    except Exception as exc:
        # Retrying cannot help: the password was encrypted with a key the
        # server no longer has. Mark it invalid so the student is asked to
        # link their account again (Google login asks for the password).
        logger.warning("Background fetch: stored password for %s cannot be decrypted (%s); marking for re-link",
                       roll_number, exc)
        _mark_credential_invalid(roll_number)
        return {"status": "invalid_credentials", "error": "undecryptable stored password"}

    base_url, stage_prefix = get_scraper_config()
    session = StagePreservingSession(stage_prefix=stage_prefix)
    scraper = PortalScraper(session=session, base_url=base_url)
    try:
        data = scraper.login(roll_number=roll_number, password=password)
        attendance_rows = data.get("attendance", [])

        # Compute overall percentage
        total_attended = sum(int(r.get("attended") or 0) for r in attendance_rows)
        total_sessions = sum(int(r.get("sessions") or 0) for r in attendance_rows)
        overall = round((total_attended / total_sessions) * 100, 1) if total_sessions > 0 else None

        # Update student_registry.last_attendance_percent
        with SessionLocal() as session:
            student = session.query(StudentRegistry).filter(StudentRegistry.roll_number == roll_number).one_or_none()
            if student and overall is not None:
                student.last_attendance_percent = overall
                student.attendance_updated_at = datetime.utcnow()
                session.commit()

        # Evaluate attendance alerts
        try:
            from services.attendance_monitor import evaluate_attendance
            subject_data = [
                {"abbr": r.get("course_abbr", ""), "attended": r.get("attended", 0), "sessions": r.get("sessions", 0), "percentage": r.get("attendance", 0)}
                for r in attendance_rows if r.get("course_abbr")
            ]
            evaluate_attendance(roll_number, overall, subject_data)
        except Exception as eval_exc:
            logger.warning("Background fetch: attendance evaluation failed for %s: %s", roll_number, eval_exc)

        # Auto-populate cached_subjects_json so timetable reminders work without
        # the student ever opening the timetable page.
        try:
            _populate_cached_subjects(roll_number, attendance_rows)
        except Exception as subj_exc:
            logger.warning("Background fetch: subject caching failed for %s: %s", roll_number, subj_exc)

        return {"status": "success", "overall": overall, "subjects": len(attendance_rows)}

    except PortalAuthenticationError as exc:
        code = str(getattr(exc, "code", "")).upper()
        if code in ("INCORRECT_PASSWORD", "INVALID_USERNAME"):
            # Mark credential invalid
            _mark_credential_invalid(roll_number)
            _send_relink_notification(roll_number)
            return {"status": "invalid_credentials", "error": str(exc)}
        if code == "LOGIN_FAILED":
            mark_current_tier_failed(is_session_issue=True)
        # CAPTCHA_FAILED — don't penalise the tier, just return transient failure
        return {"status": "transient_failure", "error": str(exc)}
    except (PortalNetworkError, Exception) as exc:
        return {"status": "transient_failure", "error": str(exc)}


def run_fetch_cycle() -> dict:
    """
    Run one background fetch cycle: get eligible students, fetch sequentially
    with LOGIN_SPACING_SECONDS between each.
    Returns stats dict.
    """
    eligible = get_eligible_students()
    logger.info("Background fetch cycle: %d eligible students", len(eligible))

    stats = {"total": len(eligible), "success": 0, "failed": 0, "invalid": 0}
    now = datetime.now(timezone.utc)

    for i, student in enumerate(eligible):
        roll = student["roll_number"]

        if i > 0:
            time.sleep(LOGIN_SPACING_SECONDS)

        result = process_single_fetch(roll, student["encrypted_password"])
        _update_fetch_state(roll, result["status"], now)

        if result["status"] == "success":
            stats["success"] += 1
        elif result["status"] == "invalid_credentials":
            stats["invalid"] += 1
        else:
            stats["failed"] += 1

    logger.info("Background fetch cycle complete: %s", stats)
    return stats


def _update_fetch_state(roll_number: str, status: str, now: datetime) -> None:
    """Update BackgroundFetchState after a fetch attempt."""
    with SessionLocal() as session:
        state = session.query(BackgroundFetchState).filter(BackgroundFetchState.roll_number == roll_number).one_or_none()

        if state is None:
            state = BackgroundFetchState(roll_number=roll_number)
            session.add(state)

        state.last_fetch_at = now
        state.last_fetch_status = _stored_status(status)

        if status == "success":
            state.consecutive_failures = 0
            state.next_eligible_at = now
        elif status == "transient_failure":
            # A new, unsaved state has consecutive_failures=None
            state.consecutive_failures = (state.consecutive_failures or 0) + 1
            if state.consecutive_failures >= PAUSE_AFTER_CONSECUTIVE_FAILURES:
                state.next_eligible_at = now + timedelta(hours=PAUSE_DURATION_HOURS)
            else:
                state.next_eligible_at = now
        elif status == "invalid_credentials":
            # Terminal state — handled via PortalCredential.status
            state.next_eligible_at = now + timedelta(days=365)

        session.commit()


def _populate_cached_subjects(roll_number: str, attendance_rows: list[dict]) -> None:
    """
    Resolve and persist timetable subjects from freshly fetched attendance rows.
    Uses only the timetable notice already stored in DB — zero additional
    portal requests. Called after every successful background fetch.
    """
    from services.timetable_subject_resolver import resolve_and_cache_subjects_for_student
    resolve_and_cache_subjects_for_student(roll_number, attendance_rows)


def _mark_credential_invalid(roll_number: str) -> None:
    """Mark a student's portal credential as invalid."""
    with SessionLocal() as session:
        cred = (
            session.query(PortalCredential)
            .filter(PortalCredential.roll_number == roll_number)
            .one_or_none()
        )
        if cred:
            cred.status = "invalid"
            session.commit()
    logger.info("Background fetch: marked credentials invalid for %s", roll_number)


def _send_relink_notification(roll_number: str) -> None:
    """Send a one-time 'please re-link your account' push notification."""
    from services.notification_history_service import log_notification
    from services import notification_queue
    from services.payload_builder import build_payload

    # Check if we already sent one (don't spam)
    from db.models.notification_history import NotificationHistory
    with SessionLocal() as session:
        existing = (
            session.query(NotificationHistory)
            .filter(
                NotificationHistory.roll_number == roll_number,
                NotificationHistory.category == "relink",
            )
            .first()
        )
        if existing:
            return  # Already sent

    payload = build_payload(
        category="relink",
        title="⚠️ Account re-link required",
        body="Your portal password has changed. Please re-link your account to continue receiving attendance alerts.",
        deep_link="/app/profile",
        priority="high",
    )
    notification_queue.enqueue("push_send", {"roll_number": roll_number, "notification": payload}, target_roll=roll_number)


def get_fetcher_health() -> dict:
    """Admin health endpoint data."""
    now = datetime.now(timezone.utc)
    with SessionLocal() as session:
        total_states = session.query(BackgroundFetchState).count()
        success_count = session.query(BackgroundFetchState).filter(BackgroundFetchState.last_fetch_status == "success").count()
        failed_count = session.query(BackgroundFetchState).filter(
            BackgroundFetchState.last_fetch_status.in_(["transient", "transient_failure"])).count()
        invalid_count = session.query(BackgroundFetchState).filter(
            BackgroundFetchState.last_fetch_status.in_(["invalid_creds", "invalid_credentials"])).count()
        paused_count = session.query(BackgroundFetchState).filter(BackgroundFetchState.next_eligible_at > now).count()

    eligible = get_eligible_students()

    return {
        "eligible_students": len(eligible),
        "total_tracked": total_states,
        "last_cycle_success": success_count,
        "last_cycle_failed": failed_count,
        "invalid_credentials": invalid_count,
        "currently_paused": paused_count,
    }


class BackgroundFetchScheduler:
    """6-hour interval scheduler (6:00, 12:00, 18:00, 00:00 IST)."""

    def __init__(self):
        self._running = False
        self._timer: threading.Timer | None = None

    def start(self) -> None:
        self._running = True
        self._schedule_next()
        logger.info("BackgroundFetchScheduler started")

    def stop(self) -> None:
        self._running = False
        if self._timer:
            self._timer.cancel()

    def _schedule_next(self) -> None:
        if not self._running:
            return
        now_ist = datetime.now(IST)
        # Next 6-hour boundary: 0, 6, 12, 18
        current_slot = (now_ist.hour // 6) * 6
        next_slot_hour = current_slot + 6
        if next_slot_hour >= 24:
            next_slot_hour = 0
            target = (now_ist + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        else:
            target = now_ist.replace(hour=next_slot_hour, minute=0, second=0, microsecond=0)
        delay = max((target - now_ist).total_seconds(), 60)
        self._timer = threading.Timer(delay, self._run_cycle)
        self._timer.daemon = True
        self._timer.start()

    def _run_cycle(self) -> None:
        try:
            run_fetch_cycle()
        except Exception:
            logger.exception("BackgroundFetchScheduler cycle failed")
        finally:
            self._schedule_next()


background_fetch_scheduler = BackgroundFetchScheduler()
