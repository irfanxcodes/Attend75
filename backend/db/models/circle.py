from datetime import datetime

from sqlalchemy import DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from db.base import Base


class CircleMember(Base):
    """A student's paid Friend Circle access. access_status: pending / approved / rejected."""

    __tablename__ = "circle_members"

    roll_number: Mapped[str] = mapped_column(String(32), primary_key=True)
    access_status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    payer_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    utr_reference: Mapped[str | None] = mapped_column(String(100), nullable=True)
    requested_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # When the student saw the "you have access" notice in the app. A grant
    # after this time (decided_at later) is news and is shown on next open.
    access_seen_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class CircleFriendship(Base):
    """A friend request between two students. status: pending / accepted / declined."""

    __tablename__ = "circle_friendships"
    __table_args__ = (UniqueConstraint("requester", "addressee", name="uq_circle_friendship"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    requester: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    addressee: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
