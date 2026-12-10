"""reply_to_feedback must not crash when feedback replies are enabled.

A misindented line made `user_name` a local that was only ever assigned
inside the disabled-notifications branch, after its own `return`. Any call
with replies enabled hit UnboundLocalError on the next line.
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
    import services.feedback_reply_service as reply_service
    import services.feedback_service as feedback_service
    monkeypatch.setattr(reply_service, "SessionLocal", Session)
    monkeypatch.setattr(feedback_service, "SessionLocal", Session)
    monkeypatch.setattr("services.notification_policy.is_kind_enabled", lambda kind: True)
    return Session


def _add_feedback(db, *, user_name="Anonymous"):
    from db.models.feedback_entry import FeedbackEntry
    entry_id = str(uuid.uuid4())
    with db() as session:
        session.add(FeedbackEntry(id=entry_id, message="hello", user_name=user_name, status="new"))
        session.commit()
    return entry_id


def test_reply_does_not_crash_when_notifications_are_enabled(db):
    from services.feedback_reply_service import reply_to_feedback
    entry_id = _add_feedback(db, user_name="Anonymous")
    # No roll number can be resolved from "Anonymous", so this must return a
    # clear non-queued result rather than raising.
    result = reply_to_feedback(entry_id, "thanks!")
    assert result["queued"] is False
    assert result["roll_number"] is None


def test_reply_returns_none_for_missing_feedback(db):
    from services.feedback_reply_service import reply_to_feedback
    assert reply_to_feedback("does-not-exist", "x") is None


def test_reply_is_queued_for_a_resolvable_student(db, monkeypatch):
    from db.models.student_registry import StudentRegistry
    from db.models.push_subscription import PushSubscription
    with db() as session:
        session.add(StudentRegistry(
            roll_number="24FMUCHH014059", display_name="IRFAN ANSARI",
            last_login_method="guest", created_via="guest",
        ))
        from datetime import datetime
        session.add(PushSubscription(
            roll_number="24FMUCHH014059", endpoint="https://push.example/abc",
            p256dh_key="p256dh", auth_key="auth", consent_at=datetime.utcnow(),
        ))
        session.commit()
    entry_id = _add_feedback(db, user_name="24FMUCHH014059")

    enqueued = []
    import services.feedback_reply_service as reply_service
    monkeypatch.setattr(reply_service.notification_queue, "enqueue", lambda *a, **k: enqueued.append((a, k)))

    from services.feedback_reply_service import reply_to_feedback
    result = reply_to_feedback(entry_id, "thanks!")

    assert result["queued"] is True
    assert result["roll_number"] == "24FMUCHH014059"
    assert len(enqueued) == 1
    with db() as session:
        from db.models.feedback_entry import FeedbackEntry
        entry = session.query(FeedbackEntry).filter(FeedbackEntry.id == entry_id).one()
        assert entry.status == "reviewed"
