from datetime import datetime

from sqlalchemy import DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from db.base import Base


class UserRating(Base):
    __tablename__ = "user_ratings"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    user_identifier: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    # Which college the row came from ('icfai' or 'cmr'). Lets the admin console
    # show each college's numbers separately.
    college_id: Mapped[str] = mapped_column(String(16), nullable=False, default="icfai", server_default="icfai", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=datetime.utcnow,
        onupdate=datetime.utcnow,
        nullable=False,
    )
