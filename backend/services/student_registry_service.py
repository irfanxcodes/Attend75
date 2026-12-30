"""
Student Registry Service

Tracks unique students by roll_number.
Called on every successful login (guest or Google-linked).
"""

import re
from collections import Counter
from datetime import datetime, timedelta

from db.models.student_registry import StudentRegistry
from db.session import SessionLocal

_SECTION = re.compile(r"^[A-Z0-9]{1,8}$")


def main_section(attendance_rows) -> str | None:
    """
    The section most of a student's courses are in ("L"), from their attendance
    rows. None when no row has a section, or when two sections are tied (say,
    half the courses are electives elsewhere), so it is never a guess.
    """
    counts = Counter()
    for row in attendance_rows or []:
        section = str((row or {}).get("section") or "").strip().upper()
        if _SECTION.match(section):
            counts[section] += 1
    if not counts:
        return None
    ranked = counts.most_common(2)
    if len(ranked) > 1 and ranked[0][1] == ranked[1][1]:
        return None
    return ranked[0][0]


def register_student_login(roll_number: str, method: str = "guest", display_name: str | None = None, attendance_percent: float | None = None, user_agent: str | None = None, program: str | None = None, current_semester: str | None = None, section: str | None = None) -> None:
    """
    Register or update a student's login record.

    Args:
        roll_number: The student's unique college roll number.
        method: 'guest' or 'google' — how they logged in this time.
        display_name: The student's name (from portal scraper or Firebase).
        attendance_percent: Overall attendance percentage at login time.
        user_agent: Browser/device user-agent string.
        program: Full program name from portal (e.g. 'Faculty of Management').
        current_semester: Semester label the student is currently in
            (e.g. 'Semester III'). Updated on every login so the notice
            dispatcher can target notifications to the right semester.
        section: The student's section this semester (see main_section).
            Saved with the semester it belongs to.
    """
    normalized_roll = (roll_number or "").strip().upper()
    if not normalized_roll:
        return

    normalized_method = (method or "guest").strip().lower()
    normalized_name = (display_name or "").strip() or None
    normalized_program = (program or "").strip() or None
    normalized_semester = (current_semester or "").strip() or None
    normalized_section = (section or "").strip().upper()[:32] or None
    device = _parse_device(user_agent)
    now = datetime.utcnow()

    with SessionLocal() as session:
        record = session.query(StudentRegistry).filter(
            StudentRegistry.roll_number == normalized_roll
        ).one_or_none()

        if record is None:
            record = StudentRegistry(
                roll_number=normalized_roll,
                display_name=normalized_name,
                program=normalized_program,
                current_semester=normalized_semester,
                first_seen_at=now,
                last_seen_at=now,
                login_count=1,
                last_login_method=normalized_method,
                created_via=normalized_method,
                has_google_linked=(normalized_method == "google"),
                linked_google_at=now if normalized_method == "google" else None,
                last_attendance_percent=attendance_percent,
                attendance_updated_at=now if attendance_percent is not None else None,
                last_device=device,
                section=normalized_section,
                section_semester=normalized_semester if normalized_section else None,
            )
            session.add(record)
        else:
            record.last_seen_at = now
            record.login_count += 1
            record.last_login_method = normalized_method

            if normalized_name and (not record.display_name or record.display_name == normalized_roll):
                record.display_name = normalized_name

            # Always update program when we have it from the portal
            if normalized_program:
                record.program = normalized_program

            # Always update semester — it changes each academic term
            if normalized_semester:
                record.current_semester = normalized_semester

            # The section always goes with the semester it was read in.
            if normalized_section:
                record.section = normalized_section
                record.section_semester = normalized_semester

            if attendance_percent is not None:
                record.last_attendance_percent = attendance_percent
                record.attendance_updated_at = now
            if device:
                record.last_device = device

            if normalized_method == "google" and not record.has_google_linked:
                record.has_google_linked = True
                record.linked_google_at = now

        session.commit()


# A saved percentage that has not changed is only re-stamped this often, so
# opening the dashboard repeatedly does not write to the database every time.
_RESTAMP_AFTER = timedelta(minutes=10)


def refresh_student_snapshot(
    roll_number: str,
    attendance_percent: float | None = None,
    display_name: str | None = None,
    program: str | None = None,
    current_semester: str | None = None,
    section: str | None = None,
) -> bool:
    """
    Keep a student's saved details current when they open the app on an existing
    session (no new login). Friend Circle reads these, so a friend always sees
    the number the student last saw on their own dashboard.

    Does not touch login_count or last_seen_at. Returns True when a row changed.
    """
    normalized_roll = (roll_number or "").strip().upper()
    if not normalized_roll:
        return False
    name = (display_name or "").strip() or None
    now = datetime.utcnow()
    with SessionLocal() as session:
        record = session.query(StudentRegistry).filter(StudentRegistry.roll_number == normalized_roll).one_or_none()
        if record is None:
            return False  # students are added at login, never from here
        changed = False
        if attendance_percent is not None:
            fresh_enough = (
                record.attendance_updated_at is not None
                and now - record.attendance_updated_at < _RESTAMP_AFTER
            )
            if record.last_attendance_percent != attendance_percent or not fresh_enough:
                record.last_attendance_percent = attendance_percent
                record.attendance_updated_at = now
                changed = True
        # A real name replaces a missing one or a roll number saved as the name.
        if name and name.upper() != normalized_roll and (
            not record.display_name or record.display_name.strip().upper() == normalized_roll
        ):
            record.display_name = name
            changed = True
        if (program or "").strip() and record.program != program.strip():
            record.program = program.strip()
            changed = True
        if (current_semester or "").strip() and record.current_semester != current_semester.strip():
            record.current_semester = current_semester.strip()
            changed = True
        # The section always goes with the semester it was read in.
        section_now = (section or "").strip().upper()[:32] or None
        semester_now = (current_semester or "").strip() or None
        if section_now and (record.section != section_now or record.section_semester != semester_now):
            record.section = section_now
            record.section_semester = semester_now
            changed = True
        if changed:
            session.commit()
        return changed


def get_known_display_name(roll_number: str) -> str | None:
    """The real name stored for this student, or None if we only know the roll number."""
    normalized_roll = (roll_number or "").strip().upper()
    if not normalized_roll:
        return None
    try:
        with SessionLocal() as session:
            name = session.query(StudentRegistry.display_name).filter(
                StudentRegistry.roll_number == normalized_roll
            ).scalar()
    except Exception:
        return None
    name = (name or "").strip()
    if not name or name.upper() == normalized_roll:
        return None
    return name


def _parse_device(ua: str | None) -> str | None:
    """Extract a short device label from user-agent string."""
    if not ua:
        return None
    if 'iPhone' in ua:
        return 'iOS'
    if 'Android' in ua:
        return 'Android'
    if 'Mac OS' in ua:
        return 'macOS'
    if 'Windows' in ua:
        return 'Windows'
    if 'Linux' in ua:
        return 'Linux'
    return 'Web'


def mark_google_linked(roll_number: str) -> None:
    """
    Permanently mark a student as Google-linked.
    Called when a student completes credential linking via Firebase.
    """
    normalized_roll = (roll_number or "").strip().upper()
    if not normalized_roll:
        return

    now = datetime.utcnow()

    with SessionLocal() as session:
        record = session.query(StudentRegistry).filter(
            StudentRegistry.roll_number == normalized_roll
        ).one_or_none()

        if record is None:
            record = StudentRegistry(
                roll_number=normalized_roll,
                first_seen_at=now,
                last_seen_at=now,
                login_count=1,
                last_login_method="google",
                created_via="google",
                has_google_linked=True,
                linked_google_at=now,
            )
            session.add(record)
        else:
            if not record.has_google_linked:
                record.has_google_linked = True
                record.linked_google_at = now
            record.last_seen_at = now
            record.last_login_method = "google"

        session.commit()
