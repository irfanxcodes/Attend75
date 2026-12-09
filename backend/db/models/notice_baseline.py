from datetime import datetime

from sqlalchemy import DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from db.base import Base


class NoticeBaseline(Base):
    """
    One-time fresh start for a student's notices.

    The first time a student's portal notice list is read, the id of their 5th
    newest notice is stored here. Older notices are ignored from then on, and
    anything newer is added without a limit.
    """

    __tablename__ = "notice_baselines"

    roll_number: Mapped[str] = mapped_column(String(32), primary_key=True)
    baseline_notice_id: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
