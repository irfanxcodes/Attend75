"""Updating a contribution with only a UTR reference must not reset its
status. The router used to default a missing status to "pending", so
attaching a UTR to an already-confirmed row silently demoted it, dropping
it out of the "Confirmed amount" total.
"""
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@pytest.fixture
def db(monkeypatch):
    from db.base import Base
    import db.models  # noqa: F401
    from db.models.support_contribution import SupportContribution  # not in db.models.__init__
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    SupportContribution.__table__.create(engine, checkfirst=True)
    Session = sessionmaker(bind=engine)
    import services.support_service as svc
    monkeypatch.setattr(svc, "SessionLocal", Session)
    return Session


def _add(db, *, status="pending"):
    from db.models.support_contribution import SupportContribution
    with db() as session:
        row = SupportContribution(roll_number="24FMUCHH014059", amount=50, card_style="pulse", action_type="submit", status=status)
        session.add(row)
        session.commit()
        session.refresh(row)
        return row.id


def test_utr_only_update_does_not_touch_a_confirmed_status(db):
    from services.support_service import update_contribution_status
    contribution_id = _add(db, status="confirmed")

    result = update_contribution_status(contribution_id, status=None, utr_reference="UTR123456")

    assert result["status"] == "confirmed"
    assert result["utr_reference"] == "UTR123456"


def test_status_update_still_works_when_provided(db):
    from services.support_service import update_contribution_status
    contribution_id = _add(db, status="pending")

    result = update_contribution_status(contribution_id, status="confirmed")

    assert result["status"] == "confirmed"


def test_invalid_status_is_rejected(db):
    from services.support_service import update_contribution_status
    contribution_id = _add(db, status="pending")

    with pytest.raises(ValueError):
        update_contribution_status(contribution_id, status="bogus")


def test_missing_contribution_returns_none(db):
    from services.support_service import update_contribution_status
    assert update_contribution_status(999999, status="confirmed") is None
