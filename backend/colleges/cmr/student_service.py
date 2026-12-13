"""CMR-only student registry used by Friend Circle and Arcade."""

from __future__ import annotations

from datetime import datetime

from colleges.cmr.models import CmrStudentRegistry
from db.session import SessionLocal


def _clean(value: str | None) -> str | None:
    cleaned = " ".join(str(value or "").split())
    return cleaned or None


def register_student_login(
    roll_number: str,
    *,
    display_name: str | None,
    program: str | None,
    current_semester: str | None,
    section: str | None,
    attendance_percent: float | None,
) -> None:
    roll = str(roll_number or "").strip().upper()
    if not roll:
        return
    now = datetime.utcnow()
    with SessionLocal() as session:
        student = session.get(CmrStudentRegistry, roll)
        if student is None:
            student = CmrStudentRegistry(
                roll_number=roll,
                first_seen_at=now,
                login_count=1,
            )
            session.add(student)
        else:
            student.login_count = int(student.login_count or 0) + 1
        student.display_name = _clean(display_name) or student.display_name or roll
        student.program = _clean(program) or student.program
        student.current_semester = _clean(current_semester) or student.current_semester
        student.section = _clean(section) or student.section
        student.last_seen_at = now
        if attendance_percent is not None:
            student.last_attendance_percent = float(attendance_percent)
            student.attendance_updated_at = now
        session.commit()


def refresh_attendance_snapshot(
    roll_number: str,
    *,
    display_name: str | None,
    attendance_percent: float | None,
) -> bool:
    roll = str(roll_number or "").strip().upper()
    if not roll:
        return False
    with SessionLocal() as session:
        student = session.get(CmrStudentRegistry, roll)
        if student is None:
            return False
        changed = False
        name = _clean(display_name)
        if name and name.upper() != roll and student.display_name != name:
            student.display_name = name
            changed = True
        if attendance_percent is not None and student.last_attendance_percent != float(attendance_percent):
            student.last_attendance_percent = float(attendance_percent)
            student.attendance_updated_at = datetime.utcnow()
            changed = True
        if changed:
            session.commit()
        return changed
