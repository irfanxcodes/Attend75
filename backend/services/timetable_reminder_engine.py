"""
Timetable Reminder Engine — class reminders.

Every day at 05:30 IST (and once shortly after startup, so a mid-day restart
does not lose the day) it queues one reminder `lead` minutes before each of
today's classes, for students who have a timetable
(push_subscriptions.has_timetable) and have class reminders turned on.

- Classes come from the same matching the timetable page uses, so reminders
  match what the student sees. A student's own uploaded timetable is used
  when it is the timetable the page would show.
- The start time is read from each class's "time" text (e.g. "12:20 – 1:10 PM"),
  so every timetable format (BBA/B.Com, B.Tech/BCA, Law, uploads) is correct.
- Each reminder has a dedupe key (day + start + course-section), so running
  the schedule twice never queues the same reminder twice.
- Reminders expire at class start: a phone that was offline does not show
  "in 15 min" after the class has begun.

Uses stored timetable text from the DB (no live portal request).
"""

import json
import logging
import re
import threading
from datetime import datetime, timedelta, timezone

from sqlalchemy import func

from db.models.push_subscription import PushSubscription
from db.session import SessionLocal
from services import notification_queue
from services.notification_policy import CLASS_REMINDER
from services.payload_builder import build_payload
from services.preference_filter import get_or_create_preferences, should_send
from services.timetable_service import (
    _build_student_classes,
    _find_latest_timetable_notice,
    _parse_notice_cached,
    _registry_semester,
)

logger = logging.getLogger(__name__)

IST = timezone(timedelta(hours=5, minutes=30))
VALID_LEAD_MINUTES = {10, 15, 30, 60}
DEFAULT_LEAD_MINUTES = 15
_DAILY_RUN_AT = (5, 30)
_STARTUP_CATCH_UP_DELAY_SECONDS = 60
_UPLOAD_PREFIXES = ("[STUDENT_TIMETABLE]", "[STUDENT_UPLOAD]")

# Serialises scheduling: the 05:30 run, the startup catch-up and the
# "new timetable" reschedule thread must not interleave their duplicate checks.
_schedule_lock = threading.RLock()

_MERIDIEM = r"(?:\s*([AP])\.?\s*M\.?)?"
_TIME_RANGE_RE = re.compile(
    r"(\d{1,2})[:.](\d{2})" + _MERIDIEM + r"\s*(?:[–—-]|TO)\s*(\d{1,2})[:.](\d{2})" + _MERIDIEM,
    re.IGNORECASE,
)
_SINGLE_TIME_RE = re.compile(r"(\d{1,2})[:.](\d{2})" + _MERIDIEM, re.IGNORECASE)


def _to_24h(hour: int, meridiem: str | None) -> int:
    if meridiem == "A":
        return 0 if hour == 12 else hour
    if meridiem == "P":
        return hour if hour == 12 else hour + 12
    return hour


def _college_hour(hour: int) -> int:
    """A clock time with no AM/PM: 13-23 is 24-hour; 1-7 is afternoon class time."""
    return hour + 12 if 1 <= hour <= 7 else hour


def class_start_time(time_text: str | None) -> tuple[int, int] | None:
    """
    Start (hour, minute) in 24-hour time from a class's time text.

    "9:30 – 10:20 AM" -> (9, 30); "12:20 – 1:10 PM" -> (12, 20);
    "11:20 AM – 12:10 PM" -> (11, 20); "1:45 – 2:35 PM" -> (13, 45);
    "09.30 AM to 10.20 AM" -> (9, 30); "14:00 - 15:00" -> (14, 0).
    Returns None for text without a time (e.g. "Period 8").
    """
    text = (time_text or "").strip()
    match = _TIME_RANGE_RE.search(text)
    if match:
        h1, m1, ap1, h2, m2, ap2 = match.groups()
        h1, m1, h2, m2 = int(h1), int(m1), int(h2), int(m2)
        ap1 = ap1.upper() if ap1 else None
        ap2 = ap2.upper() if ap2 else None
        if ap1 or ap2:
            start = _to_24h(h1, ap1 or ap2)
            end = _to_24h(h2, ap2 or ap1)
            # "11:40 – 12:30 PM": the start borrowed PM from the end but is morning.
            if not ap1 and start * 60 + m1 > end * 60 + m2:
                start -= 12
        else:
            start = _college_hour(h1)
    else:
        match = _SINGLE_TIME_RE.search(text)
        if not match:
            return None
        h1, m1, ap1 = int(match.group(1)), int(match.group(2)), match.group(3)
        start = _to_24h(h1, ap1.upper()) if ap1 else _college_hour(h1)
    if not (0 <= start <= 23 and 0 <= m1 <= 59):
        return None
    return start, m1


def _load_cached_subjects_for_roll(roll_number: str) -> list[dict]:
    """Timetable subjects cached on the student's subscription rows."""
    with SessionLocal() as session:
        row = (
            session.query(PushSubscription.cached_subjects_json)
            .filter(
                func.upper(func.trim(PushSubscription.roll_number)) == roll_number,
                PushSubscription.cached_subjects_json.isnot(None),
            )
            .order_by(PushSubscription.last_used_at.desc().nullslast())
            .first()
        )
    if row and row[0]:
        try:
            subjects = json.loads(row[0])
            return subjects if isinstance(subjects, list) else []
        except (json.JSONDecodeError, TypeError):
            pass
    return []


def _own_uploaded_schedule(roll_number: str) -> list[dict]:
    """Classes from the student's own uploaded timetable, if they uploaded one."""
    titles = [f"{prefix} {roll_number}".upper() for prefix in _UPLOAD_PREFIXES]
    with SessionLocal() as session:
        from db.models.notice import Notice
        notice = (
            session.query(Notice)
            .filter(
                func.upper(func.trim(Notice.title)).in_(titles),
                Notice.processing_status == "done",
            )
            .order_by(Notice.portal_date.desc(), Notice.notice_id.desc())
            .first()
        )
        if notice is None or not notice.cleaned_text:
            return []
        return _parse_notice_cached(notice)


def student_week_classes(roll_number: str) -> list[dict]:
    """
    The student's classes for the week, as the timetable page would show them:
    the timetable notice matched to their subjects, otherwise their own
    uploaded timetable (students whose program has no class timetable notice).
    """
    from services.notice_service import get_student_program

    classes: list[dict] = []
    subjects = _load_cached_subjects_for_roll(roll_number)
    if subjects:
        student_sem = _registry_semester(roll_number)
        notice = _find_latest_timetable_notice(
            subjects,
            roll_number=roll_number,
            student_program=get_student_program(roll_number),
            student_sem=student_sem,
        )
        schedule = _parse_notice_cached(notice) if notice and notice.cleaned_text else []
        if schedule and (notice.title or "").upper().startswith(_UPLOAD_PREFIXES):
            classes = schedule  # the student's own upload holds only their classes
        elif schedule:
            classes, _ = _build_student_classes(schedule, subjects, student_sem)
    if not classes:
        classes = _own_uploaded_schedule(roll_number)
    return classes


def student_has_timetable(roll_number: str) -> bool:
    """Whether the student has any class to be reminded about (sets has_timetable)."""
    roll = str(roll_number or "").strip().upper()
    return bool(roll) and any(class_start_time(c.get("time")) for c in student_week_classes(roll))


def _todays_classes(roll_number: str, today_name: str) -> list[dict]:
    return [c for c in student_week_classes(roll_number) if c.get("day") == today_name]


def _reminder_key(day_iso: str, start: tuple[int, int], cls: dict) -> str:
    course = str(cls.get("course") or "?").strip().upper()
    section = str(cls.get("section") or "").strip().upper()
    return f"class:{day_iso}:{start[0]:02d}{start[1]:02d}:{course}-{section}"


def _already_queued_keys(roll_number: str, day_start_utc: datetime, day_end_utc: datetime) -> set[str]:
    """Dedupe keys of today's class reminders that are queued, in flight or sent."""
    from db.models.notification_job import NotificationJob

    with SessionLocal() as session:
        rows = (
            session.query(NotificationJob.payload)
            .filter(
                NotificationJob.job_type == "push_send",
                func.upper(func.trim(NotificationJob.target_roll)) == roll_number,
                NotificationJob.status.in_(["pending", "processing", "done"]),
                NotificationJob.scheduled_at >= day_start_utc,
                NotificationJob.scheduled_at < day_end_utc,
            )
            .all()
        )
    keys = set()
    for (raw,) in rows:
        try:
            key = (json.loads(raw).get("notification") or {}).get("dedupeKey")
        except (json.JSONDecodeError, TypeError, AttributeError):
            continue
        if key:
            keys.add(key)
    return keys


def schedule_reminders_for_student(roll_number: str, now_ist: datetime | None = None) -> int:
    """Queue today's remaining class reminders for one student. Returns jobs queued."""
    roll = str(roll_number or "").strip().upper()
    if not roll:
        return 0
    now_ist = now_ist or datetime.now(IST)
    with _schedule_lock:
        prefs = get_or_create_preferences(roll)
        if not should_send(prefs, "timetable_enabled"):
            return 0
        lead_minutes = prefs.reminder_lead_minutes
        if lead_minutes not in VALID_LEAD_MINUTES:
            lead_minutes = DEFAULT_LEAD_MINUTES

        classes = _todays_classes(roll, now_ist.strftime("%A"))
        if not classes:
            return 0

        day_start = now_ist.replace(hour=0, minute=0, second=0, microsecond=0)
        queued = _already_queued_keys(
            roll,
            day_start.astimezone(timezone.utc),
            (day_start + timedelta(days=1)).astimezone(timezone.utc),
        )
        day_iso = now_ist.date().isoformat()
        enqueued = 0
        for cls in classes:
            start = class_start_time(cls.get("time"))
            if not start:
                continue
            class_start = now_ist.replace(hour=start[0], minute=start[1], second=0, microsecond=0)
            reminder_time = class_start - timedelta(minutes=lead_minutes)
            if reminder_time <= now_ist:
                continue  # already past
            key = _reminder_key(day_iso, start, cls)
            if key in queued:
                continue
            queued.add(key)

            course = cls.get("course") or "Class"
            section = cls.get("section") or ""
            body_parts = [f"{course}-{section}" if section else course]
            if cls.get("room"):
                body_parts.append(f"Room: {cls['room']}")
            if cls.get("faculty"):
                body_parts.append(cls["faculty"])
            body_parts.append(f"Starts in {lead_minutes} min")
            payload = build_payload(
                category="timetable",
                title=f"🔔 {course} in {lead_minutes} min",
                body=" · ".join(body_parts),
                deep_link="/app/history",
                priority="standard",
                kind=CLASS_REMINDER,
                ttl_seconds=lead_minutes * 60,
                dedupe_key=key,
            )
            job_id = notification_queue.enqueue(
                "push_send",
                {"roll_number": roll, "notification": payload},
                target_roll=roll,
                scheduled_at=reminder_time.astimezone(timezone.utc),
            )
            if job_id:
                enqueued += 1
        return enqueued


def _students_with_timetable() -> list[str]:
    with SessionLocal() as session:
        rows = (
            session.query(func.upper(func.trim(PushSubscription.roll_number)))
            .filter(PushSubscription.has_timetable.is_(True))
            .distinct()
            .all()
        )
    return sorted({row[0] for row in rows if row[0]})


def schedule_reminders_for_today() -> int:
    """Queue today's remaining class reminders for every student with a timetable."""
    now_ist = datetime.now(IST)
    total = 0
    with _schedule_lock:
        students = _students_with_timetable()
        logger.info("Class reminders: %d students with a timetable for %s", len(students), now_ist.strftime("%A"))
        for roll in students:
            try:
                total += schedule_reminders_for_student(roll, now_ist)
            except Exception:
                logger.exception("Class reminders: scheduling failed for %s", roll)
    logger.info("Class reminders: %d jobs queued for today", total)
    return total


class TimetableReminderScheduler:
    """Daily 05:30 IST class-reminder run, plus one catch-up run after startup."""

    def __init__(self):
        self._running = False
        self._timer: threading.Timer | None = None
        self._catch_up_timer: threading.Timer | None = None

    def start(self) -> None:
        self._running = True
        self._schedule_next()
        self._schedule_startup_catch_up()
        logger.info("TimetableReminderScheduler started")

    def stop(self) -> None:
        self._running = False
        for timer in (self._timer, self._catch_up_timer):
            if timer:
                timer.cancel()

    def _schedule_next(self) -> None:
        if not self._running:
            return
        now_ist = datetime.now(IST)
        target = now_ist.replace(hour=_DAILY_RUN_AT[0], minute=_DAILY_RUN_AT[1], second=0, microsecond=0)
        if now_ist >= target:
            target += timedelta(days=1)
        self._timer = threading.Timer((target - now_ist).total_seconds(), self._run_cycle)
        self._timer.daemon = True
        self._timer.start()

    def _schedule_startup_catch_up(self) -> None:
        """If the server starts after today's 05:30 run, schedule today's remaining reminders."""
        now_ist = datetime.now(IST)
        if now_ist < now_ist.replace(hour=_DAILY_RUN_AT[0], minute=_DAILY_RUN_AT[1], second=0, microsecond=0):
            return
        self._catch_up_timer = threading.Timer(_STARTUP_CATCH_UP_DELAY_SECONDS, self._run_catch_up)
        self._catch_up_timer.daemon = True
        self._catch_up_timer.start()

    def _run_catch_up(self) -> None:
        if not self._running:
            return
        try:
            count = schedule_reminders_for_today()
            logger.info("TimetableReminderScheduler startup catch-up queued %d reminders", count)
        except Exception:
            logger.exception("TimetableReminderScheduler startup catch-up failed")

    def _run_cycle(self) -> None:
        try:
            schedule_reminders_for_today()
        except Exception:
            logger.exception("TimetableReminderScheduler cycle failed")
        finally:
            self._schedule_next()


timetable_reminder_scheduler = TimetableReminderScheduler()
