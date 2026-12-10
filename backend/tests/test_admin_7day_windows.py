"""Waitlist and Arcade "last 7 days" must mean the same 7 days as every
other "last 7 days" figure on the admin dashboard: today plus the previous
6 (an 8th day back was previously included, inflating these two counts
relative to engagement WAU and the notices "this week" figure, which both
use today plus the previous 6).
"""
from datetime import date, datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@pytest.fixture
def db(monkeypatch):
    from db.base import Base
    import db.models  # noqa: F401
    from db.models.game_score import GameScore  # not re-exported by db.models
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    GameScore.__table__.create(engine, checkfirst=True)
    Session = sessionmaker(bind=engine)
    import services.admin_analytics_service as svc
    monkeypatch.setattr(svc, "SessionLocal", Session)
    return Session


def test_waitlist_last7days_excludes_the_8th_day_back(db):
    from db.models.premium_waitlist import PremiumWaitlist
    from services.admin_analytics_service import get_waitlist_analytics

    today = date.today()
    with db() as session:
        # One signup each on today, 6 days ago (included) and 7 days ago (excluded).
        session.add(PremiumWaitlist(roll_number="ROLL_TODAY", joined_at=datetime.combine(today, datetime.min.time())))
        session.add(PremiumWaitlist(roll_number="ROLL_6_AGO", joined_at=datetime.combine(today - timedelta(days=6), datetime.min.time())))
        session.add(PremiumWaitlist(roll_number="ROLL_7_AGO", joined_at=datetime.combine(today - timedelta(days=7), datetime.min.time())))
        session.commit()

    result = get_waitlist_analytics()
    assert result["last7days"] == 2, (
        f"Expected 2 (today + 6 days ago), got {result['last7days']}. "
        "An 8-day window would count the 7-days-ago row too, giving 3."
    )


def test_arcade_new_players_7d_excludes_the_8th_day_back(db):
    from db.models.game_score import GameScore
    from services.admin_analytics_service import get_arcade_analytics

    today = date.today()
    with db() as session:
        # Each player's FIRST score sets their "joined" day for this metric.
        session.add(GameScore(user_id=1, game_name="flappy", score=10, created_at=datetime.combine(today, datetime.min.time())))
        session.add(GameScore(user_id=2, game_name="flappy", score=10, created_at=datetime.combine(today - timedelta(days=6), datetime.min.time())))
        session.add(GameScore(user_id=3, game_name="flappy", score=10, created_at=datetime.combine(today - timedelta(days=7), datetime.min.time())))
        session.commit()

    result = get_arcade_analytics()
    assert result["newPlayers7d"] == 2, (
        f"Expected 2 (today + 6 days ago), got {result['newPlayers7d']}. "
        "An 8-day window would count the player from 7 days ago too, giving 3."
    )
