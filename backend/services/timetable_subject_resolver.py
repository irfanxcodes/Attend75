"""
Timetable Subject Resolver — Zero-cost subject caching for push notification reminders.

Resolves each push subscriber's timetable subjects using only data already stored
in the database. Zero portal requests. Called in two situations:

  1. On subscribe (POST /push/subscribe) — uses the session's in-memory attendance
     rows to resolve subjects immediately for the subscribing student.

  2. When a new timetable notice is scraped — parses the timetable once, then
     matches every push subscriber against it using their already-cached
     attendance rows (cached_subjects_json). No portal logins needed at all.

How matching works (all in-DB, no network):
  - Parse the timetable notice's cleaned_text (already in DB) into schedule entries.
  - For students WITH cached_subjects_json: run _match_student_classes directly.
    If we get ≥1 match, their has_timetable = True and subjects stay as-is.
  - For students WITHOUT cached_subjects_json but with cached_attendance_rows
    (stored in-session at login): resolve using the abbr lookup from the notice,
    then match. This handles students who subscribed and logged in but never
    viewed the timetable page.
  - Students with neither (push subscription but no attendance data at all) are
    left for the background_fetcher to resolve on its next 6-hour cycle.
"""

import json
import logging
from typing import TYPE_CHECKING

from sqlalchemy import func

from db.models.push_subscription import PushSubscription
from db.session import SessionLocal

if TYPE_CHECKING:
    pass

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def _set_for_roll(session, roll_number: str, values: dict) -> int:
    """Update every subscription row of a student, ignoring letter case."""
    return (
        session.query(PushSubscription)
        .filter(func.upper(func.trim(PushSubscription.roll_number)) == roll_number.strip().upper())
        .update(values, synchronize_session=False)
    )


def resolve_and_cache_subjects_for_student(
    roll_number: str,
    attendance_rows: list[dict],
) -> bool:
    """
    Resolve timetable subjects from attendance rows and persist to DB.
    Uses only already-scraped timetable notices — zero portal requests.

    Args:
        roll_number: Student roll number.
        attendance_rows: Raw rows from portal scraper, each with at least
            'course_abbr' and 'section'. Same shape as
            scraper.fetch_attendance_for_semester()["attendance"].

    Returns:
        True if subjects were resolved and cached, False otherwise.
    """
    if not attendance_rows:
        return False

    from services.timetable_service import (
        _build_abbr_lookup,
        _extract_subjects,
        _find_latest_timetable_notice,
        _registry_semester,
    )
    from services.timetable_reminder_engine import student_has_timetable
    from services.notice_service import get_student_program as _gsp

    roll = roll_number.strip().upper()
    student_program = _gsp(roll)
    student_sem = _registry_semester(roll)

    # Build the abbreviation lookup from the student's best timetable notice
    # (e.g. course code "SHIS460" -> timetable abbr "CSCL").
    subjects = _extract_subjects(attendance_rows, {})
    notice = _find_latest_timetable_notice(
        student_subjects=subjects or None, roll_number=roll,
        student_program=student_program, student_sem=student_sem,
    )
    if notice and notice.cleaned_text:
        resolved = _extract_subjects(attendance_rows, _build_abbr_lookup(notice.cleaned_text, student_sem))
        if resolved:
            subjects = resolved
    if not subjects:
        logger.debug(
            "resolve_and_cache: could not extract subjects from %d rows for %s",
            len(attendance_rows), roll,
        )
        return False

    with SessionLocal() as session:
        updated = _set_for_roll(session, roll, {"cached_subjects_json": json.dumps(subjects)})
        session.commit()

    # Same rule the reminder engine uses (all timetable formats and uploads).
    # A failed match never turns has_timetable off at login; the nightly
    # refresh after a new timetable notice does that.
    has_matches = student_has_timetable(roll)
    if has_matches:
        with SessionLocal() as session:
            _set_for_roll(session, roll, {"has_timetable": True})
            session.commit()

    logger.info(
        "resolve_and_cache: roll=%s subjects=%d has_matches=%s rows_updated=%d",
        roll, len(subjects), has_matches, updated,
    )
    return updated > 0


def refresh_all_subscribers_from_timetable(notice_id: int | None = None) -> dict:
    """
    Re-validate every push subscriber's has_timetable flag, e.g. after a new
    timetable notice. Uses the reminder engine's rule, so every timetable
    format and students' own uploaded timetables count. Zero portal requests.

    Returns:
        Stats dict: {total, updated_has_match, updated_no_match, skipped_no_subjects}.
    """
    from services.timetable_reminder_engine import student_has_timetable

    with SessionLocal() as session:
        rolls = sorted({
            row[0] for row in
            session.query(func.upper(func.trim(PushSubscription.roll_number))).distinct().all()
            if row[0]
        })

    stats = {"total": len(rolls), "updated_has_match": 0, "updated_no_match": 0, "skipped_no_subjects": 0}
    with_match: list[str] = []
    without_match: list[str] = []
    for roll in rolls:
        try:
            (with_match if student_has_timetable(roll) else without_match).append(roll)
        except Exception:
            logger.exception("refresh_all_subscribers: could not evaluate %s; left unchanged", roll)

    with SessionLocal() as session:
        for roll in with_match:
            _set_for_roll(session, roll, {"has_timetable": True})
        for roll in without_match:
            _set_for_roll(session, roll, {"has_timetable": False})
        session.commit()

    stats["updated_has_match"] = len(with_match)
    stats["updated_no_match"] = len(without_match)
    logger.info(
        "refresh_all_subscribers: notice_id=%s total=%d matched=%d no_match=%d",
        notice_id, stats["total"], stats["updated_has_match"], stats["updated_no_match"],
    )
    return stats
