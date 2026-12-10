"""Feedback totals must come from a full-table SQL count, not from
len(items) on a capped page. The admin feedback list defaults to 50 items;
once there are more than 50 entries, counting the returned array
undercounts "total" and "unread" on the dashboard and the sidebar badge.
"""
import uuid

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@pytest.fixture
def db(monkeypatch):
    from db.base import Base
    import db.models  # noqa: F401
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    import services.feedback_service as feedback_service
    monkeypatch.setattr(feedback_service, "SessionLocal", Session)
    return Session


def _seed(db, n_new, n_reviewed, n_resolved):
    from db.models.feedback_entry import FeedbackEntry
    from datetime import datetime
    with db() as session:
        for i, status in enumerate(["new"] * n_new + ["reviewed"] * n_reviewed + ["resolved"] * n_resolved):
            session.add(FeedbackEntry(
                id=str(uuid.uuid4()), message=f"msg {i}", user_name="Anonymous",
                status=status, timestamp=datetime.utcnow(),
            ))
        session.commit()


def test_counts_cover_the_whole_table_beyond_the_default_page_size(db):
    from services.admin_service import get_feedback_counts
    # 60 "new" entries: more than the default list limit of 50.
    _seed(db, n_new=60, n_reviewed=5, n_resolved=3)

    counts = get_feedback_counts()
    assert counts["total"] == 68
    assert counts["unread"] == 60, (
        "Counting only the first 50 returned items would undercount this as 50."
    )


def test_counts_with_nothing_resolved_or_new(db):
    from services.admin_service import get_feedback_counts
    _seed(db, n_new=0, n_reviewed=4, n_resolved=0)

    counts = get_feedback_counts()
    assert counts["total"] == 4
    assert counts["unread"] == 0
