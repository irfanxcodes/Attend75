from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from db.base import Base


class StudentRegistry(Base):
    __tablename__ = "student_registry"

    roll_number: Mapped[str] = mapped_column(String(32), primary_key=True)
    display_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    program: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # Semester label as shown in the portal (e.g. "Semester I", "Semester III").
    # Updated on every login so the notification dispatcher can target notices
    # at students in the right semester.
    current_semester: Mapped[str | None] = mapped_column(String(64), nullable=True)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
    login_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    last_login_method: Mapped[str] = mapped_column(String(16), nullable=False)
    created_via: Mapped[str] = mapped_column(String(16), nullable=False)
    has_google_linked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    linked_google_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_attendance_percent: Mapped[float | None] = mapped_column(nullable=True)
    # When last_attendance_percent was last saved. Friend Circle shows it so a
    # stale number is never mistaken for a fresh one.
    attendance_updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_device: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # The section most of the student's courses are in ("L"), read from their
    # attendance, and the semester it was read in. Friend Circle shows "Your
    # section" only when two students' sections were read in the same semester,
    # because sections can change from one semester to the next.
    section: Mapped[str | None] = mapped_column(String(32), nullable=True)
    section_semester: Mapped[str | None] = mapped_column(String(64), nullable=True)
