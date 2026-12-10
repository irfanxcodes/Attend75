"""contributors_this_month must actually filter by the current month. It
previously counted all-time distinct contributors despite its name.
"""
from datetime import datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@pytest.fixture
def db(monkeypatch):
    from db.base import Base
    import db.models  # noqa: F401
    from db.models.support_contribution import SupportContribution
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    SupportContribution.__table__.create(engine, checkfirst=True)
    Session = sessionmaker(bind=engine)
    import services.support_service as svc
    monkeypatch.setattr(svc, "SessionLocal", Session)
    return Session


def test_contributors_this_month_excludes_contributions_from_last_month(db):
    from db.models.support_contribution import SupportContribution
    from services.support_service import get_contribution_stats

    now = datetime.utcnow()
    this_month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    last_month = this_month_start - timedelta(days=1)  # safely in the previous month

    with db() as session:
        session.add(SupportContribution(
            roll_number="THIS_MONTH", amount=50, card_style="pulse",
            action_type="submit", status="pending", created_at=now,
        ))
        session.add(SupportContribution(
            roll_number="LAST_MONTH", amount=50, card_style="pulse",
            action_type="submit", status="pending", created_at=last_month,
        ))
        session.commit()

    stats = get_contribution_stats()
    assert stats["contributors_this_month"] == 1, (
        f"Expected only the this-month contributor, got {stats['contributors_this_month']}. "
        "A missing date filter would count both, giving 2."
    )


def test_confirmed_total_amount_is_unaffected_by_the_month_filter(db):
    """total_amount should stay an all-time sum — only contributors_this_month
    is scoped to the current month."""
    from db.models.support_contribution import SupportContribution
    from services.support_service import get_contribution_stats

    with db() as session:
        session.add(SupportContribution(
            roll_number="OLD", amount=100, card_style="pulse", action_type="submit",
            status="confirmed", created_at=datetime(2020, 1, 1),
        ))
        session.commit()

    stats = get_contribution_stats()
    assert stats["total_amount"] == 100
