"""CMR-only social and Arcade tables.

These tables are additive and intentionally do not share primary keys or rows
with ICFAI's student_registry, circle_* or game_scores tables.
"""

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from db.base import Base


class CmrStudentRegistry(Base):
    __tablename__ = "cmr_student_registry"

    roll_number: Mapped[str] = mapped_column(String(32), primary_key=True)
    display_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    program: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    current_semester: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    section: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
    login_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    last_attendance_percent: Mapped[float | None] = mapped_column(nullable=True)
    attendance_updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class CmrCircleMember(Base):
    __tablename__ = "cmr_circle_members"

    roll_number: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("cmr_student_registry.roll_number", ondelete="CASCADE"),
        primary_key=True,
    )
    access_status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    payer_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    utr_reference: Mapped[str | None] = mapped_column(String(100), nullable=True)
    requested_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # When the student saw the "you have access" notice in the app. A grant
    # after this time (decided_at later) is news and is shown on next open.
    access_seen_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class CmrCircleFriendship(Base):
    __tablename__ = "cmr_circle_friendships"
    __table_args__ = (
        UniqueConstraint("requester", "addressee", name="uq_cmr_circle_friendship"),
        Index("ix_cmr_circle_requester_status", "requester", "status"),
        Index("ix_cmr_circle_addressee_status", "addressee", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    requester: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("cmr_student_registry.roll_number", ondelete="CASCADE"),
        nullable=False,
    )
    addressee: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("cmr_student_registry.roll_number", ondelete="CASCADE"),
        nullable=False,
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)


class CmrGameScore(Base):
    __tablename__ = "cmr_game_scores"
    __table_args__ = (
        Index("ix_cmr_game_scores_leaderboard", "game_name", "score"),
        Index("ix_cmr_game_scores_personal", "roll_number", "game_name"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    roll_number: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("cmr_student_registry.roll_number", ondelete="CASCADE"),
        nullable=False,
    )
    game_name: Mapped[str] = mapped_column(String(50), nullable=False)
    score: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
