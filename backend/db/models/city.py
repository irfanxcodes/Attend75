"""City Clash: players, counted visits and claimed daily quests.

Privacy: raw GPS coordinates are never stored. A visit keeps only how far the
student was from the spot and how accurate their phone said the fix was,
which is enough to audit cheating without recording where anyone stands.
"""
from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from db.base import Base


class CityPlayer(Base):
    __tablename__ = "city_players"
    __table_args__ = (
        UniqueConstraint("college_id", "roll_number", name="uq_city_players_student"),
        UniqueConstraint("alias_key", name="uq_city_players_alias_key"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    college_id: Mapped[str] = mapped_column(String(16), nullable=False)
    roll_number: Mapped[str] = mapped_column(String(40), nullable=False)
    # Public explorer name. Real names and roll numbers are never shown.
    alias: Mapped[str] = mapped_column(String(24), nullable=False)
    # Lowercase alias without spaces or punctuation, so look-alike names clash.
    alias_key: Mapped[str] = mapped_column(String(24), nullable=False)
    alias_changed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Place ids this player ruled the last time they opened the map, used to
    # tell them which spots were taken while they were away.
    seen_ruled: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)


class CityVisit(Base):
    __tablename__ = "city_visits"
    __table_args__ = (
        # One counted visit per place per player per game day.
        UniqueConstraint("player_id", "place_id", "game_day", name="uq_city_visits_daily"),
        Index("ix_city_visits_place_time", "place_id", "visited_at"),
        Index("ix_city_visits_player_time", "player_id", "visited_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("city_players.id", ondelete="CASCADE"),
        nullable=False,
    )
    place_id: Mapped[str] = mapped_column(String(48), nullable=False)
    game_day: Mapped[date] = mapped_column(Date, nullable=False)
    visited_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
    distance_m: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    accuracy_m: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    xp: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    first_visit: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class CityQuestClaim(Base):
    __tablename__ = "city_quest_claims"
    __table_args__ = (
        UniqueConstraint("player_id", "game_day", "quest_id", name="uq_city_quest_claims_daily"),
        Index("ix_city_quest_claims_player_time", "player_id", "claimed_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("city_players.id", ondelete="CASCADE"),
        nullable=False,
    )
    game_day: Mapped[date] = mapped_column(Date, nullable=False)
    quest_id: Mapped[str] = mapped_column(String(32), nullable=False)
    xp: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    claimed_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
