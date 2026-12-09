"""
Attendance Circle: paid gate, opt-in sharing, same-class discovery, friends.
"""
from datetime import datetime

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from services.circle_service import CircleError, semester_number

BBA = "Bachelor of Business Administration"


@pytest.fixture
def circle(monkeypatch, tmp_path):
    from db.models.circle import CircleFriendship, CircleMember
    from db.models.student_registry import StudentRegistry

    engine = create_engine(f"sqlite:///{tmp_path / 'circle.db'}", connect_args={"check_same_thread": False})
    for model in (CircleMember, CircleFriendship, StudentRegistry):
        model.__table__.create(engine, checkfirst=True)
    Session = sessionmaker(bind=engine)
    import services.circle_service as svc
    monkeypatch.setattr(svc, "SessionLocal", Session)

    with Session() as s:
        for roll, name, program, sem, pct in [
            ("A", "Asha", BBA, "Semester - V", 82.5),
            ("B", "Bilal", BBA, "Semester V", 71.0),
            ("C", "Chitra", BBA, "Semester - I", 90.0),   # other semester
            ("D", "Dev", "BCA", "Semester - V", 60.0),     # other program
            ("E", "Esha", BBA, "Semester - V", 95.0),
        ]:
            s.add(StudentRegistry(roll_number=roll, display_name=name, program=program,
                                  current_semester=sem, last_attendance_percent=pct,
                                  last_login_method="guest", created_via="guest",
                                  first_seen_at=datetime.utcnow(), last_seen_at=datetime.utcnow()))
        s.commit()
    return svc


def _unlock(svc, roll):
    from db.models.circle import CircleMember
    with svc.SessionLocal() as s:
        m = s.get(CircleMember, roll)
        if m is None:
            m = CircleMember(roll_number=roll)
            s.add(m)
        m.access_status = "approved"
        s.commit()


def test_semester_number():
    assert semester_number("Semester - V") == 5
    assert semester_number("Semester III") == 3
    assert semester_number("Sem 5") == 5
    assert semester_number(None) is None


def test_payment_request_needs_a_name_then_waits_for_admin(circle):
    with pytest.raises(CircleError):
        circle.request_access("A", " ", None)
    assert circle.request_access("A", "  Asha   Rao ", "UTR1")["access"] == "pending"
    assert circle.admin_list("pending")[0]["payerName"] == "Asha Rao"
    with pytest.raises(CircleError) as exc:
        circle.discover("A", "")
    assert exc.value.status_code == 403
    circle.admin_decide("A", "approved")
    assert circle.get_status("A")["access"] == "approved"
    assert circle.discover("A", "") == []


def test_rejected_student_stays_locked_and_can_reapply(circle):
    circle.request_access("A", "Asha", None)
    circle.admin_decide("A", "rejected")
    with pytest.raises(CircleError):
        circle.discover("A", "")
    assert circle.request_access("A", "Asha R", "UTR2")["access"] == "pending"


def test_only_opted_in_same_class_students_are_discoverable(circle):
    _unlock(circle, "A")
    for roll in ("B", "C", "D"):
        circle.set_sharing(roll, True)
    # E has not opted in.
    found = circle.discover("A", "")
    assert [f["rollNumber"] for f in found] == ["B"]   # not C (sem 1), D (BCA), E (private)
    assert "attendancePercent" not in found[0]          # no attendance before friending
    assert [f["name"] for f in circle.discover("A", "bil")] == ["Bilal"]
    assert circle.discover("A", "zzz") == []


def test_cannot_request_someone_who_is_private_or_in_another_class(circle):
    _unlock(circle, "A")
    circle.set_sharing("C", True)
    for target in ("E", "C", "D", "NOPE"):
        with pytest.raises(CircleError):
            circle.send_request("A", target)
    with pytest.raises(CircleError):
        circle.send_request("A", "A")


def test_friend_flow_shows_attendance_only_while_friend_shares(circle):
    _unlock(circle, "A")
    circle.set_sharing("B", True)
    assert circle.send_request("A", "B")["relation"] == "requested"
    assert circle.send_request("A", "B")["relation"] == "requested"   # no duplicates
    assert circle.get_status("B")["incomingRequests"] == 1
    assert circle.circle_overview("A")["friends"] == []
    assert circle.circle_overview("A")["outgoing"][0]["name"] == "Bilal"

    circle.respond("B", "A", True)   # B is free: accepting needs no premium
    friends = circle.circle_overview("A")["friends"]
    assert friends == [{"rollNumber": "B", "name": "Bilal", "sharing": True, "attendancePercent": 71.0}]
    assert circle.discover("A", "")[0]["relation"] == "friends"

    circle.set_sharing("B", False)   # B pulls their attendance back
    friend = circle.circle_overview("A")["friends"][0]
    assert friend["attendancePercent"] is None and friend["sharing"] is False

    circle.remove_friend("B", "A")
    assert circle.circle_overview("A")["friends"] == []


def test_decline_and_crossed_requests(circle):
    _unlock(circle, "A")
    _unlock(circle, "B")
    circle.set_sharing("A", True)
    circle.set_sharing("B", True)
    circle.send_request("A", "B")
    circle.respond("B", "A", False)
    assert circle.discover("A", "")[0]["relation"] == "none"
    circle.send_request("A", "B")
    assert circle.send_request("B", "A")["relation"] == "friends"   # both asked: auto-accept
    with pytest.raises(CircleError):
        circle.respond("B", "A", True)   # nothing pending any more


def test_circle_overview_is_sorted_best_attendance_first(circle):
    _unlock(circle, "A")
    for roll in ("B", "E"):
        circle.set_sharing(roll, True)
        circle.send_request("A", roll)
        circle.respond(roll, "A", True)
    assert [f["rollNumber"] for f in circle.circle_overview("A")["friends"]] == ["E", "B"]


# ── HTTP layer ──────────────────────────────────────────────────────────────
def test_http_endpoints_return_objects_and_enforce_the_gate(circle, monkeypatch):
    from types import SimpleNamespace
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    import routers.circle as circle_router

    sessions = {"ta": SimpleNamespace(roll_number="A"), "tb": SimpleNamespace(roll_number="B")}
    monkeypatch.setattr(circle_router.session_store, "get", lambda token: sessions.get(token))
    app = FastAPI()
    app.include_router(circle_router.router)
    client = TestClient(app)

    assert client.get("/circle/status", params={"token": "nope"}).status_code == 401
    assert client.get("/circle/discover", params={"token": "ta"}).status_code == 403

    r = client.post("/circle/request-access", json={"token": "ta", "payer_name": "Asha Rao"})
    assert r.status_code == 200 and r.json()["data"]["access"] == "pending"
    assert client.post("/circle/request-access", json={"token": "ta", "payer_name": ""}).status_code == 400

    circle.admin_decide("A", "approved")
    client.post("/circle/sharing", json={"token": "tb", "enabled": True})
    found = client.get("/circle/discover", params={"token": "ta", "q": ""}).json()["data"]
    assert [p["rollNumber"] for p in found["people"]] == ["B"]

    assert client.post("/circle/friend-request", json={"token": "ta", "roll_number": "B"}).status_code == 200
    assert client.get("/circle/requests", params={"token": "tb"}).json()["data"]["requests"][0]["rollNumber"] == "A"
    client.post("/circle/respond", json={"token": "tb", "roll_number": "A", "accept": True})
    friends = client.get("/circle/friends", params={"token": "ta"}).json()["data"]["friends"]
    assert friends[0]["attendancePercent"] == 71.0
    assert client.post("/circle/friend-request", json={"token": "ta", "roll_number": "E"}).status_code == 404
