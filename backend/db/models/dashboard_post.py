"""Dashboard posts: club events and messages that students send for the
dashboard slot (cards 2 and 3).

A post waits for an admin ("pending"). Approving puts it on the dashboard of
every student of that college ("live") and takes down the one shown before.
Removing takes it down ("removed") and the card goes back to its invite. A
club event also comes down by itself when its show_until time passes.

Anonymous messages keep no name and no roll number. author_key is a keyed
hash of the roll number; it only counts posts per student for the limits.
Times are naive UTC like the rest of the app; event_date, start_time and
end_time are the event's own wall-clock values in India time.
"""
from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from db.base import Base


class DashboardPost(Base):
    __tablename__ = "dashboard_posts"
    __table_args__ = (
        Index("ix_dashboard_posts_board", "college_id", "kind", "status"),
        Index("ix_dashboard_posts_author_time", "author_key", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    college_id: Mapped[str] = mapped_column(String(16), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)  # event | message
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")  # pending | live | rejected | removed

    # Club event
    club: Mapped[str | None] = mapped_column(String(60), nullable=True)
    title: Mapped[str | None] = mapped_column(String(80), nullable=True)
    event_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    start_time: Mapped[str | None] = mapped_column(String(5), nullable=True)  # "HH:MM"
    end_time: Mapped[str | None] = mapped_column(String(5), nullable=True)
    place: Mapped[str | None] = mapped_column(String(60), nullable=True)
    details: Mapped[str | None] = mapped_column(Text, nullable=True)
    show_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    # Message
    text: Mapped[str | None] = mapped_column(Text, nullable=True)
    anonymous: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Who sent it. Both stay empty for an anonymous message.
    author_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    author_roll: Mapped[str | None] = mapped_column(String(40), nullable=True)
    author_key: Mapped[str] = mapped_column(String(64), nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
