"""
Friend Circle: free search, paid sending, free accepting, privacy.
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
    pushes = []
    monkeypatch.setattr(svc, "_notify_request", lambda addressee, requester, name: pushes.append((addressee, requester, name)))
    svc.pushes = pushes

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
    assert circle.circle_overview("A")["locked"] is True
    circle.admin_decide("A", "approved")
    assert circle.get_status("A")["access"] == "approved"
    assert circle.circle_overview("A")["locked"] is False


def test_rejected_student_stays_locked_and_can_reapply(circle):
    circle.request_access("A", "Asha", None)
    circle.admin_decide("A", "rejected")
    assert circle.circle_overview("A")["locked"] is True
    assert circle.request_access("A", "Asha R", "UTR2")["access"] == "pending"


def test_search_is_free_names_only_and_limited_to_the_same_class(circle):
    # A has not paid and has not opted in to anything.
    found = circle.discover("A", "e")
    assert circle.discover("A", "") == [] and circle.discover("A", "b") == []   # needs 2+ letters
    names = [f["name"] for f in circle.discover("A", "il")]
    assert names == ["Bilal"]
    assert [f["name"] for f in circle.discover("A", "sha")] == ["Esha"]          # Asha herself is excluded
    assert circle.discover("A", "chi") == []   # Chitra is Semester I
    assert circle.discover("A", "dev") == []   # Dev is in BCA
    assert all(set(f) == {"rollNumber", "name", "relation"} for f in circle.discover("A", "il"))
    assert found == []


def test_free_student_cannot_send_a_request(circle):
    with pytest.raises(CircleError) as exc:
        circle.send_request("A", "B")
    assert exc.value.status_code == 403 and "send" in str(exc.value)
    assert circle.pushes == []
    assert circle.get_status("B")["incomingRequests"] == 0


def test_paid_student_sends_a_request_and_the_other_is_notified(circle):
    _unlock(circle, "A")
    assert circle.send_request("A", "B")["relation"] == "requested"
    assert circle.send_request("A", "B")["relation"] == "requested"   # no duplicate request
    assert circle.pushes == [("B", "A", "Asha")]                        # one push only
    assert circle.get_status("B")["incomingRequests"] == 1
    assert circle.circle_overview("B")["incoming"] == [{"rollNumber": "A", "name": "Asha"}]
    assert circle.discover("A", "bil")[0]["relation"] == "requested"
    assert circle.discover("B", "ash")[0]["relation"] == "incoming"


def test_cannot_request_yourself_or_another_class(circle):
    _unlock(circle, "A")
    for target in ("A", "C", "D", "NOPE"):
        with pytest.raises(CircleError):
            circle.send_request("A", target)
    assert circle.pushes == []


def test_free_student_accepts_a_paid_students_request_without_paying(circle):
    _unlock(circle, "A")                      # A paid, B is free
    circle.send_request("A", "B")
    assert circle.get_status("B")["access"] == "none"
    assert circle.respond("B", "A", True)["relation"] == "friends"
    assert circle.discover("A", "bil")[0]["relation"] == "friends"
    # The paid student now sees the free friend's attendance.
    assert circle.circle_overview("A")["friends"] == [{"rollNumber": "B", "name": "Bilal", "attendancePercent": 71.0}]
    # The free student sees only a count until they pay.
    locked = circle.circle_overview("B")
    assert locked["locked"] is True and locked["friends"] == [] and locked["friendCount"] == 1
    _unlock(circle, "B")
    assert circle.circle_overview("B")["friends"][0]["attendancePercent"] == 82.5


def test_removing_a_friend_hides_attendance_again(circle):
    _unlock(circle, "A")
    circle.send_request("A", "B")
    circle.respond("B", "A", True)
    circle.remove_friend("B", "A")
    assert circle.circle_overview("A")["friends"] == []
    assert circle.discover("A", "bil")[0]["relation"] == "none"


def test_declined_request_cannot_be_sent_again_and_stays_quiet(circle):
    _unlock(circle, "A")
    circle.send_request("A", "B")
    circle.respond("B", "A", False)           # free to decline
    assert circle.send_request("A", "B")["relation"] == "requested"   # looks pending to A
    assert len(circle.pushes) == 1                                      # B is not pinged again
    assert circle.circle_overview("B")["incoming"] == []
    assert circle.discover("A", "bil")[0]["relation"] == "requested"
    assert circle.discover("B", "ash")[0]["relation"] == "none"
    # B changed their mind, but sending needs paid access.
    with pytest.raises(CircleError):
        circle.send_request("B", "A")
    assert circle.discover("B", "ash")[0]["relation"] == "none"       # still not deleted by a failed attempt
    _unlock(circle, "B")
    assert circle.send_request("B", "A")["relation"] == "requested"
    assert circle.pushes[-1] == ("A", "B", "Bilal")


def test_free_student_answering_back_is_accepting_so_it_is_free(circle):
    _unlock(circle, "A")
    circle.send_request("A", "B")
    assert circle.send_request("B", "A")["relation"] == "friends"      # B is free
    assert circle.circle_overview("A")["friends"][0]["rollNumber"] == "B"


def test_pending_requests_are_capped(circle, monkeypatch):
    from db.models.student_registry import StudentRegistry
    _unlock(circle, "A")
    monkeypatch.setattr(circle, "MAX_PENDING_SENT", 2)
    with circle.SessionLocal() as s:
        for i in range(3):
            s.add(StudentRegistry(roll_number=f"X{i}", display_name=f"Extra {i}", program=BBA,
                                  current_semester="Semester - V", last_login_method="guest",
                                  created_via="guest", first_seen_at=datetime.utcnow(),
                                  last_seen_at=datetime.utcnow()))
        s.commit()
    circle.send_request("A", "X0")
    circle.send_request("A", "X1")
    with pytest.raises(CircleError):
        circle.send_request("A", "X2")


def test_circle_overview_is_sorted_best_attendance_first(circle):
    for roll in ("A", "B", "E"):
        _unlock(circle, roll)
    for roll in ("B", "E"):
        circle.send_request(roll, "A")
        circle.respond("A", roll, True)
    assert [f["rollNumber"] for f in circle.circle_overview("A")["friends"]] == ["E", "B"]


def test_request_push_is_queued_and_allowed_by_policy(circle, monkeypatch):
    from services import circle_service, notification_queue
    from services.notification_policy import CIRCLE_REQUEST, is_enabled
    from services.payload_builder import build_payload
    assert is_enabled(build_payload("circle", "t", "b", kind=CIRCLE_REQUEST))
    queued = []
    monkeypatch.setattr(notification_queue, "enqueue", lambda job_type, payload, **kw: queued.append((job_type, payload, kw)))
    # the real helper (the fixture stubbed the module attribute, so call it by its source)
    import importlib
    real = importlib.reload(circle_service)._notify_request
    real("b", "a", "Asha")
    job_type, payload, kw = queued[0]
    assert job_type == "push_send" and kw["target_roll"] == "B"
    assert payload["notification"]["kind"] == CIRCLE_REQUEST
    assert payload["notification"]["deepLink"] == "/app/circle"
    assert "Asha" in payload["notification"]["body"]


# ── HTTP layer ──────────────────────────────────────────────────────────────
def test_http_flow_free_search_paid_send_free_accept(circle, monkeypatch):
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
    found = client.get("/circle/discover", params={"token": "ta", "q": "bil"}).json()["data"]
    assert [p["rollNumber"] for p in found["people"]] == ["B"]   # search is free

    # Asha is free: sending is locked.
    r = client.post("/circle/friend-request", json={"token": "ta", "roll_number": "B"})
    assert r.status_code == 403 and "send" in r.json()["message"]

    # She pays, the admin approves, and the request goes out.
    r = client.post("/circle/request-access", json={"token": "ta", "payer_name": "Asha Rao"})
    assert r.status_code == 200 and r.json()["data"]["access"] == "pending"
    assert client.post("/circle/request-access", json={"token": "ta", "payer_name": ""}).status_code == 400
    circle.admin_decide("A", "approved")
    assert client.post("/circle/friend-request", json={"token": "ta", "roll_number": "B"}).status_code == 200
    assert client.post("/circle/friend-request", json={"token": "ta", "roll_number": "E-NOPE"}).status_code == 404

    # Bilal is free. He sees the request and accepts it without paying.
    pending = client.get("/circle/requests", params={"token": "tb"}).json()["data"]["requests"]
    assert pending[0]["rollNumber"] == "A"
    assert client.get("/circle/status", params={"token": "tb"}).json()["data"]["incomingRequests"] == 1
    assert client.post("/circle/respond", json={"token": "tb", "roll_number": "A", "accept": True}).status_code == 200

    # Asha (paid) sees Bilal's attendance. Bilal (free) sees only a count.
    asha = client.get("/circle/friends", params={"token": "ta"}).json()["data"]
    assert asha["locked"] is False and asha["friends"][0]["attendancePercent"] == 71.0
    bilal = client.get("/circle/friends", params={"token": "tb"}).json()["data"]
    assert bilal["locked"] is True and bilal["friends"] == [] and bilal["friendCount"] == 1


def test_admin_sees_each_payment_claim_and_can_approve(circle, monkeypatch):
    """The admin endpoints show who pressed 'I have made the payment' and let the admin decide."""
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers.admin import router as admin_router
    from services.admin_service import require_admin_user

    app = FastAPI()
    app.include_router(admin_router)
    app.dependency_overrides[require_admin_user] = lambda: {"username": "admin"}
    client = TestClient(app)

    assert client.get("/admin/circle/requests").json()["data"]["requests"] == []

    circle.request_access("A", "Asha Rao", "UTR-123")
    circle.request_access("B", "Bilal K", None)
    rows = client.get("/admin/circle/requests", params={"status": "pending"}).json()["data"]["requests"]
    by_roll = {r["rollNumber"]: r for r in rows}
    assert set(by_roll) == {"A", "B"}
    asha = by_roll["A"]
    assert asha["payerName"] == "Asha Rao" and asha["utrReference"] == "UTR-123"
    assert asha["studentName"] == "Asha" and asha["program"] == BBA and asha["requestedAt"]

    assert client.patch("/admin/circle/requests/A", json={"status": "approved"}).status_code == 200
    assert client.patch("/admin/circle/requests/A", json={"status": "bogus"}).status_code == 400
    assert client.patch("/admin/circle/requests/NOBODY", json={"status": "approved"}).status_code == 404
    pending = client.get("/admin/circle/requests", params={"status": "pending"}).json()["data"]["requests"]
    assert [r["rollNumber"] for r in pending] == ["B"]
    assert circle.get_status("A")["access"] == "approved"


def test_admin_endpoints_refuse_requests_without_an_admin_session(circle):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers.admin import router as admin_router

    client = TestClient(FastAPI())
    app = FastAPI()
    app.include_router(admin_router)
    client = TestClient(app)
    assert client.get("/admin/circle/requests").status_code in (401, 403)
    assert client.patch("/admin/circle/requests/A", json={"status": "approved"}).status_code in (401, 403)
