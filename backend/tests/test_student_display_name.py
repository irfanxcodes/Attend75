"""The app shows the student's name, not their roll number, even when the
portal gives no name on a particular login."""
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@pytest.fixture
def db(monkeypatch):
    from db.models.student_registry import StudentRegistry
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    StudentRegistry.__table__.create(engine)
    Session = sessionmaker(bind=engine)
    import services.student_registry_service as registry
    monkeypatch.setattr(registry, "SessionLocal", Session)
    return Session


def _register(roll, name):
    from services.student_registry_service import register_student_login
    register_student_login(roll, "guest", display_name=name)


def test_known_name_ignores_roll_number_placeholders(db):
    from services.student_registry_service import get_known_display_name
    _register("24FMUCHH014059", "IRFAN ANSARI")
    _register("24FMUCHH000001", "24FMUCHH000001")
    assert get_known_display_name("24fmuchh014059") == "IRFAN ANSARI"
    assert get_known_display_name("24FMUCHH000001") is None
    assert get_known_display_name("24FMUCHH999999") is None


def test_a_nameless_login_does_not_erase_the_stored_name(db):
    from services.student_registry_service import get_known_display_name
    _register("24FMUCHH014059", "IRFAN ANSARI")
    _register("24FMUCHH014059", "24FMUCHH014059")
    assert get_known_display_name("24FMUCHH014059") == "IRFAN ANSARI"


def test_session_status_repairs_a_roll_number_name(db):
    from services.auth_service import _name_payload
    _register("24FMUCHH014059", "IRFAN ANSARI")
    record = SimpleNamespace(roll_number="24FMUCHH014059", user_name="24FMUCHH014059")
    assert _name_payload(record) == {"student_name": "IRFAN ANSARI"}
    assert record.user_name == "IRFAN ANSARI"

    unknown = SimpleNamespace(roll_number="24FMUCHH999999", user_name="24FMUCHH999999")
    assert _name_payload(unknown) == {}
