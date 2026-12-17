"""The Jewel Box shop: pieces for sale and the seller's contact numbers.

Edited from the admin console; read by the public /jewel-box endpoint.
"""
from datetime import date, datetime

from sqlalchemy import JSON, Date, DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from db.base import Base


class JewelBoxPiece(Base):
    __tablename__ = "jewel_box_pieces"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    # 'daily' (Daily Essentials) or 'ethnic' (Ethnic Jewellery)
    collection: Mapped[str] = mapped_column(String(16), nullable=False, default="daily")
    type: Mapped[str] = mapped_column(String(24), nullable=False, default="Other")
    # Up to 3 photo paths: '/uploads/jewel_box/<file>.jpg' (admin uploads) or
    # '/shop/<file>.jpg' (photos shipped with the frontend). The first is the cover.
    images: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    price_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    price_max: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # 'in_stock' | 'few_left' | 'sold_out'
    stock: Mapped[str] = mapped_column(String(16), nullable=False, default="in_stock")
    # Day the piece was listed; the shop shows "Just in" for 14 days after it
    added_on: Mapped[date] = mapped_column(Date, nullable=False)
    description: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    details: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    # Lower comes first; new pieces go to the top
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class JewelBoxSettings(Base):
    """A single row (id = 1) with the numbers buyers contact."""

    __tablename__ = "jewel_box_settings"

    id: Mapped[int] = mapped_column(primary_key=True)
    whatsapp: Mapped[str] = mapped_column(String(20), nullable=False, default="")
    phone: Mapped[str] = mapped_column(String(20), nullable=False, default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
