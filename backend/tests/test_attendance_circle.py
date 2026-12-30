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
    svc.real_notify_request = svc._notify_request   # for the test that checks the real helper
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


def test_search_is_free_names_only_and_open_to_the_whole_college(circle):
    from services.circle_ids import roll_from_person_id
    # A has not paid and has not opted in to anything.
    found = circle.discover("A", "e")
    assert circle.discover("A", "") == [] and circle.discover("A", "b") == []   # needs 2+ letters
    names = [f["name"] for f in circle.discover("A", "il")]
    assert names == ["Bilal"]
    assert [f["name"] for f in circle.discover("A", "sha")] == ["Esha"]          # Asha herself is excluded
    chitra = circle.discover("A", "chi")      # Chitra is in Semester I
    dev = circle.discover("A", "dev")         # Dev is in BCA
    assert [(f["name"], f["classmate"]) for f in chitra + dev] == [("Chitra", False), ("Dev", False)]
    assert circle.discover("A", "il")[0]["classmate"] is True
    # Names only: no attendance, and an opaque id instead of the roll number.
    everyone = circle.discover("A", "il") + chitra + dev
    assert all(set(f) == {"id", "name", "relation", "group", "classmate"} for f in everyone)
    assert [roll_from_person_id("icfai", f["id"]) for f in everyone] == ["B", "C", "D"]
    assert found == []


def _add_students(svc, rows):
    from db.models.student_registry import StudentRegistry
    with svc.SessionLocal() as s:
        for roll, name, program, sem in rows:
            s.add(StudentRegistry(roll_number=roll, display_name=name, program=program, current_semester=sem,
                                  last_login_method="guest", created_via="guest",
                                  first_seen_at=datetime.utcnow(), last_seen_at=datetime.utcnow()))
        s.commit()


def test_search_lists_classmates_first_then_names_that_start_with_it(circle):
    _add_students(circle, [
        ("F", "Ayesha", "BCA", "Semester - III"),
        ("G", "Shabana", "B.Sc Psychology", "Semester - I"),
        ("H", "Nisha Shah", BBA, "Semester - III"),
    ])
    # Bilal (BBA, Semester V) searches "sha": Asha and Esha are his classmates.
    found = circle.discover("B", "sha")
    assert [(f["name"], f["classmate"]) for f in found] == [
        ("Asha", True), ("Esha", True),          # classmates first
        ("Shabana", False),                      # the name starts with it
        ("Nisha Shah", False),                   # a later word starts with it
        ("Ayesha", False),                       # inside a word
    ]


def test_your_batch_uses_the_year_in_the_roll_number_not_the_saved_semester(circle):
    """
    The bug: "Your class" compared the semester saved at each student's last
    login, so batchmates who had not opened the app since the new term were
    left out. The year in the roll number does not go out of date.
    """
    _add_students(circle, [
        ("24FMUCHH014059", "Ibran Ansari", BBA, "Semester - VI"),        # logged in this term
        ("24FMUCHH011111", "Mohammed Sameer", BBA, "Semester - V"),      # last seen a term ago
        ("24FMUCHH011112", "Mohammed Sameer Khan", BBA, "Semester - VI"),
        ("24FMUCHH011113", "Mohammed Sameeruddin", BBA, "RRG - III"),     # a re-registration term
        ("24FMUCHH011114", "Mohammed Sameer Ali", BBA, None),             # no semester saved
        ("23FMUCHH000999", "Mohammed Sameer Pasha", BBA, "Semester - VI"),  # a senior, last seen in their Semester VI
        ("24BCAHH0003333", "Mohammed Sameer Rao", "BCA", "Semester - VI"),  # same year, other program
    ])
    found = circle.discover("24FMUCHH014059", "mohammed sameer")
    assert [(f["name"], f["group"]) for f in found] == [
        ("Mohammed Sameer", "batch"),
        ("Mohammed Sameer Ali", "batch"),
        ("Mohammed Sameer Khan", "batch"),
        ("Mohammed Sameeruddin", "batch"),
        ("Mohammed Sameer Pasha", None),
        ("Mohammed Sameer Rao", None),
    ]
    assert [f["classmate"] for f in found] == [True, True, True, True, False, False]


def _set_section(svc, roll, section, semester):
    from db.models.student_registry import StudentRegistry
    with svc.SessionLocal() as s:
        row = s.get(StudentRegistry, roll)
        row.section, row.section_semester = section, semester
        s.commit()


def test_your_section_first_then_your_batch(circle):
    _add_students(circle, [
        ("24FMUCHH014059", "Ibran Ansari", BBA, "Semester - VI"),
        ("24FMUCHH011111", "Sameer Ali", BBA, "Semester - VI"),       # section L this semester
        ("24FMUCHH011112", "Sameer Khan", BBA, "Semester - VI"),      # section K this semester
        ("24FMUCHH011113", "Sameer Rao", BBA, "Semester - V"),        # section L, saved last semester
        ("24FMUCHH011114", "Sameer Baig", BBA, "Semester - V"),       # no section saved yet
        ("23FMUCHH000999", "Sameer Pasha", BBA, "Semester - VIII"),   # a senior, also in an "L"
    ])
    _set_section(circle, "24FMUCHH014059", "L", "Semester - VI")
    _set_section(circle, "24FMUCHH011111", "L", "Semester - VI")
    _set_section(circle, "24FMUCHH011112", "K", "Semester - VI")
    _set_section(circle, "24FMUCHH011113", "L", "Semester - V")
    _set_section(circle, "23FMUCHH000999", "L", "Semester - VIII")
    found = circle.discover("24FMUCHH014059", "sameer")
    assert [(f["name"], f["group"]) for f in found] == [
        ("Sameer Ali", "section"),
        # Same year, other or unknown section. Sameer Rao's "L" is from last
        # semester, and sections can change, so it does not count yet.
        ("Sameer Baig", "batch"),
        ("Sameer Khan", "batch"),
        ("Sameer Rao", "batch"),
        ("Sameer Pasha", None),
    ]
    assert [f["classmate"] for f in found] == [True, True, True, True, False]
    # Until the viewer's own section is saved, everyone in the batch is "batch".
    _set_section(circle, "24FMUCHH014059", None, None)
    assert {f["group"] for f in circle.discover("24FMUCHH014059", "sameer ali")} == {"batch"}


def test_main_section_is_where_most_courses_are_and_never_a_guess():
    from services.student_registry_service import main_section
    rows = lambda *sections: [{"course_abbr": f"C{i}", "section": sec} for i, sec in enumerate(sections)]
    assert main_section(rows("L", "L", "l ", "K")) == "L"       # an elective elsewhere does not matter
    assert main_section(rows("L", "K")) is None                 # tied: unknown
    assert main_section(rows("", "-", None)) is None            # no real section
    assert main_section([]) is None and main_section(None) is None


def test_the_section_is_saved_with_its_semester_at_login_and_on_refresh(circle):
    from db.models.student_registry import StudentRegistry
    from services import student_registry_service as registry
    registry.SessionLocal = circle.SessionLocal
    registry.register_student_login("24FMUCHH020001", "guest", display_name="New Student", program=BBA,
                                    current_semester="Semester - VI", section="L")
    with circle.SessionLocal() as s:
        row = s.get(StudentRegistry, "24FMUCHH020001")
        assert (row.section, row.section_semester) == ("L", "Semester - VI")
    # A login without attendance (a new term not started) keeps the old pair.
    registry.register_student_login("24FMUCHH020001", "guest", program=BBA, current_semester="Semester - VII")
    with circle.SessionLocal() as s:
        row = s.get(StudentRegistry, "24FMUCHH020001")
        assert (row.current_semester, row.section, row.section_semester) == ("Semester - VII", "L", "Semester - VI")
    # Opening the dashboard in the new term saves the new section with it.
    assert registry.refresh_student_snapshot("24FMUCHH020001", current_semester="Semester - VII", section="k") is True
    assert registry.refresh_student_snapshot("24FMUCHH020001", current_semester="Semester - VII", section="K") is False
    with circle.SessionLocal() as s:
        row = s.get(StudentRegistry, "24FMUCHH020001")
        assert (row.section, row.section_semester) == ("K", "Semester - VII")


def test_search_returns_at_most_twenty_and_treats_symbols_as_text(circle):
    _add_students(circle, [(f"M{i:02d}", f"Meera {i:02d}", "BCA", "Semester - I") for i in range(30)])
    found = circle.discover("A", "meera")
    assert len(found) == 20 and found[0]["name"] == "Meera 00"
    # "%" and "_" are matched as written, not as SQL wildcards.
    assert circle.discover("A", "%%") == [] and circle.discover("A", "__") == []


def test_search_ids_are_opaque_and_tied_to_the_college(circle):
    from services.circle_ids import person_id, roll_from_person_id
    bilal = circle.discover("A", "bil")[0]["id"]
    assert bilal.startswith("p_") and "B" not in bilal.split("_", 1)[0]
    assert roll_from_person_id("icfai", bilal) == "B"
    assert roll_from_person_id("other", bilal) is None
    assert roll_from_person_id("icfai", bilal[:-4] + "AAAA") is None        # tampered
    assert roll_from_person_id("icfai", "B") is None                        # a plain roll is not an id
    _unlock(circle, "A")
    with pytest.raises(CircleError) as exc:                                  # another college's id at ICFAI
        circle.send_request("A", person_id("other", "B"))
    assert exc.value.status_code == 404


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


def test_can_request_anyone_at_the_college_but_not_yourself_or_a_stranger(circle):
    _unlock(circle, "A")
    for target in ("A", "NOPE", "p_not-a-real-id"):
        with pytest.raises(CircleError):
            circle.send_request("A", target)
    assert circle.pushes == []
    # Chitra (another semester) and Dev (another program), found by search.
    for query in ("chi", "dev"):
        person = circle.discover("A", query)[0]
        assert circle.send_request("A", person["id"])["relation"] == "requested"
        assert circle.discover("A", query)[0]["relation"] == "requested"
    assert circle.pushes == [("C", "A", "Asha"), ("D", "A", "Asha")]
    assert [r["name"] for r in circle.circle_overview("D")["incoming"]] == ["Asha"]


def test_free_student_accepts_a_paid_students_request_without_paying(circle):
    _unlock(circle, "A")                      # A paid, B is free
    circle.send_request("A", "B")
    assert circle.get_status("B")["access"] == "none"
    assert circle.respond("B", "A", True)["relation"] == "friends"
    assert circle.discover("A", "bil")[0]["relation"] == "friends"
    # The paid student now sees the free friend's attendance.
    assert circle.circle_overview("A")["friends"] == [{"rollNumber": "B", "name": "Bilal", "attendancePercent": 71.0, "updatedAt": None}]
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
    circle_service.real_notify_request("b", "a", "Asha")   # the fixture stubbed the module attribute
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
    assert [p["name"] for p in found["people"]] == ["Bilal"]   # search is free
    assert "rollNumber" not in found["people"][0]
    bilal = found["people"][0]["id"]

    # Asha is free: sending is locked.
    r = client.post("/circle/friend-request", json={"token": "ta", "person_id": bilal})
    assert r.status_code == 403 and "send" in r.json()["message"]

    # She pays, the admin approves, and the request goes out.
    r = client.post("/circle/request-access", json={"token": "ta", "payer_name": "Asha Rao"})
    assert r.status_code == 200 and r.json()["data"]["access"] == "pending"
    assert client.post("/circle/request-access", json={"token": "ta", "payer_name": ""}).status_code == 400
    circle.admin_decide("A", "approved")
    assert client.post("/circle/friend-request", json={"token": "ta", "person_id": bilal}).status_code == 200
    # A roll number still works, for clients that have not updated yet.
    assert client.post("/circle/friend-request", json={"token": "ta", "roll_number": "B"}).json()["data"]["relation"] == "requested"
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


# ── Fresh attendance and names ──────────────────────────────────────────────
def test_friend_sees_the_new_number_and_time_after_the_student_opens_the_app(circle):
    from datetime import timedelta
    from services import student_registry_service as registry
    registry.SessionLocal = circle.SessionLocal
    _unlock(circle, "A")
    circle.send_request("A", "B")
    circle.respond("B", "A", True)
    assert circle.circle_overview("A")["friends"][0]["updatedAt"] is None   # nothing recorded yet

    # B opens the app: the dashboard shows a new overall number and the server saves it.
    assert registry.refresh_student_snapshot("B", attendance_percent=64.2) is True
    friend = circle.circle_overview("A")["friends"][0]
    assert friend["attendancePercent"] == 64.2
    assert datetime.utcnow() - datetime.fromisoformat(friend["updatedAt"]) < timedelta(seconds=5)

    # Opening the dashboard again straight away changes nothing, so it writes nothing.
    assert registry.refresh_student_snapshot("B", attendance_percent=64.2) is False
    # A different number is saved at once.
    assert registry.refresh_student_snapshot("B", attendance_percent=66.0) is True
    assert circle.circle_overview("A")["friends"][0]["attendancePercent"] == 66.0


def test_snapshot_refresh_only_fills_a_missing_name_and_ignores_unknown_students(circle):
    from services import student_registry_service as registry
    from db.models.student_registry import StudentRegistry
    registry.SessionLocal = circle.SessionLocal
    with circle.SessionLocal() as s:
        s.add(StudentRegistry(roll_number="N1", display_name="N1", program=BBA, current_semester="Semester - V",
                              last_login_method="guest", created_via="guest",
                              first_seen_at=datetime.utcnow(), last_seen_at=datetime.utcnow()))
        s.commit()
    # A roll number saved as the name is replaced by the real name...
    assert registry.refresh_student_snapshot("N1", display_name="Nisha Rao") is True
    # ...but a real name is never overwritten, and a name equal to the roll is not a name.
    assert registry.refresh_student_snapshot("N1", display_name="Someone Else") is False
    assert registry.refresh_student_snapshot("N1", display_name="N1") is False
    with circle.SessionLocal() as s:
        assert s.get(StudentRegistry, "N1").display_name == "Nisha Rao"
    assert registry.refresh_student_snapshot("GHOST", attendance_percent=50.0) is False   # no row is created
    with circle.SessionLocal() as s:
        assert s.get(StudentRegistry, "GHOST") is None


def test_student_without_a_name_is_shown_by_roll_number(circle):
    from db.models.student_registry import StudentRegistry
    with circle.SessionLocal() as s:
        s.add(StudentRegistry(roll_number="25BBA777", display_name="25bba777", program=BBA,
                              current_semester="Semester - V", last_login_method="guest", created_via="guest",
                              first_seen_at=datetime.utcnow(), last_seen_at=datetime.utcnow()))
        s.add(StudentRegistry(roll_number="25BBA778", display_name=None, program=BBA,
                              current_semester="Semester - V", last_login_method="guest", created_via="guest",
                              first_seen_at=datetime.utcnow(), last_seen_at=datetime.utcnow()))
        s.commit()
    # Both have no real name on file, so both are shown, and found, by roll number...
    from services.circle_ids import roll_from_person_id
    names = {roll_from_person_id("icfai", p["id"]): p["name"] for p in circle.discover("A", "bba77")}
    assert names == {"25BBA777": "25BBA777", "25BBA778": "25BBA778"}
    # ...but only to their classmates: Dev (BCA) does not see bare roll numbers.
    assert circle.discover("D", "bba77") == []


def test_opening_the_dashboard_saves_attendance_for_friends_through_the_real_fetch(circle, monkeypatch):
    """The path a student takes on an existing session: /attendance -> fetch -> friend sees it."""
    import threading
    from types import SimpleNamespace
    import services.auth_service as auth_service
    from services import student_registry_service as registry
    registry.SessionLocal = circle.SessionLocal

    rows = [{"course_abbr": "FM", "section": "A", "attended": 18, "sessions": 20},
            {"course_abbr": "OM", "section": "A", "attended": 12, "sessions": 20}]   # 30/40 = 75.0
    scraper = SimpleNamespace(fetch_attendance_for_semester=lambda **kw: {"attendance": rows, "selected_semester": "10"})
    record = SimpleNamespace(roll_number="B", user_name="Bilal Khan", program_full=BBA,
                             selected_semester_label="Semester - V", scraper=scraper,
                             scraper_lock=threading.RLock(), cached_subjects=[], cached_attendance_rows=[])
    monkeypatch.setattr(auth_service.session_store, "get", lambda token: record)
    monkeypatch.setattr(auth_service, "_run_with_session_lock", lambda rec, fn: fn())
    monkeypatch.setattr(auth_service, "_run_with_portal_session_refresh", lambda rec, fn, operation_name=None: fn())
    monkeypatch.setattr(auth_service, "_run_with_network_retry", lambda fn, **_: fn())
    monkeypatch.setattr(auth_service, "_resolve_semester_usage_context", lambda payload, sid: ("10", "Semester - V"))
    monkeypatch.setattr(auth_service, "_resolve_semester_label", lambda payload: "Semester - V")
    monkeypatch.setattr(auth_service, "observe_scrape", lambda **kw: None)
    monkeypatch.setattr(auth_service, "observe_sync_attendance", lambda **kw: None)

    _unlock(circle, "A")
    circle.send_request("A", "B")
    circle.respond("B", "A", True)
    assert circle.circle_overview("A")["friends"][0]["attendancePercent"] == 71.0   # the old saved number

    auth_service.fetch_attendance_for_semester("token", "10")                        # B opens the app

    friend = circle.circle_overview("A")["friends"][0]
    assert friend["attendancePercent"] == 75.0 and friend["updatedAt"]
    from db.models.student_registry import StudentRegistry
    with circle.SessionLocal() as s:
        row = s.get(StudentRegistry, "B")
        assert (row.section, row.section_semester) == ("A", "Semester - V")

    # Looking at an older semester must not overwrite the current number.
    record.selected_semester_label = "Semester - V"
    monkeypatch.setattr(auth_service, "_resolve_semester_label", lambda payload: "Semester - III")
    scraper.fetch_attendance_for_semester = lambda **kw: {"attendance": [{"course_abbr": "X", "section": "A", "attended": 1, "sessions": 10}]}
    auth_service.fetch_attendance_for_semester("token", "7")
    assert circle.circle_overview("A")["friends"][0]["attendancePercent"] == 75.0


# ── Admin: what the admin needs to decide ───────────────────────────────────
def _admin_client():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers.admin import router as admin_router
    from services.admin_service import require_admin_user
    app = FastAPI()
    app.include_router(admin_router)
    app.dependency_overrides[require_admin_user] = lambda: {"username": "admin"}
    return TestClient(app)


def test_admin_sees_a_warning_when_two_students_share_one_transaction_id(circle):
    circle.request_access("A", "Asha Rao", "UTR-777")
    circle.request_access("B", "Bilal Khan", "utr-777")      # same transaction, different case
    circle.request_access("E", "Esha V", "UTR-999")
    rows = {r["rollNumber"]: r for r in circle.admin_list("pending")}
    assert rows["A"]["utrAlsoUsedBy"] == ["B"] and rows["B"]["utrAlsoUsedBy"] == ["A"]
    assert rows["E"]["utrAlsoUsedBy"] == []


def test_admin_can_search_by_payer_name_student_roll_or_utr(circle):
    circle.request_access("A", "Asha Rao", "UTR-111")
    circle.request_access("B", "Priya Menon", "UTR-222")
    assert [r["rollNumber"] for r in circle.admin_list(None, "priya")] == ["B"]       # payer name
    assert [r["rollNumber"] for r in circle.admin_list(None, "bilal")] == ["B"]       # student name
    assert [r["rollNumber"] for r in circle.admin_list(None, "utr-111")] == ["A"]     # transaction id
    assert [r["rollNumber"] for r in circle.admin_list(None, "a")] != []               # roll number "A"
    assert circle.admin_list(None, "nobody-here") == []


def test_pending_requests_are_listed_oldest_first_and_decided_newest_first(circle):
    from db.models.circle import CircleMember
    circle.request_access("A", "Asha Rao", None)
    circle.request_access("B", "Bilal Khan", None)
    with circle.SessionLocal() as s:
        s.get(CircleMember, "A").requested_at = datetime(2026, 12, 1, 10, 0)
        s.get(CircleMember, "B").requested_at = datetime(2026, 12, 2, 10, 0)
        s.commit()
    assert [r["rollNumber"] for r in circle.admin_list("pending")] == ["A", "B"]
    circle.admin_decide("A", "approved")
    circle.admin_decide("B", "approved")
    assert [r["rollNumber"] for r in circle.admin_list("approved")] == ["B", "A"]


def test_admin_sees_how_each_student_uses_the_circle(circle):
    for roll in ("A", "B", "E"):
        circle.request_access(roll, f"Payer {roll}", None)
        circle.admin_decide(roll, "approved")
    circle.send_request("A", "B")
    circle.respond("B", "A", True)
    circle.send_request("A", "E")                                  # still waiting
    rows = {r["rollNumber"]: r for r in circle.admin_list("approved")}
    assert (rows["A"]["friends"], rows["A"]["requestsSent"], rows["A"]["requestsReceived"]) == (1, 2, 0)
    assert (rows["B"]["friends"], rows["B"]["requestsReceived"]) == (1, 1)
    assert (rows["E"]["friends"], rows["E"]["requestsReceived"]) == (0, 1)


def test_admin_summary_counts_the_queue_income_and_usage(circle):
    for roll in ("A", "B", "E"):
        circle.request_access(roll, f"Payer {roll}", None)
    circle.admin_decide("A", "approved")
    circle.admin_decide("B", "approved")
    circle.admin_decide("E", "rejected")
    circle.request_access("E", "Esha V", None)                      # reapplies: pending again
    circle.send_request("A", "B")
    circle.respond("B", "A", True)
    summary = circle.admin_summary()
    assert (summary["pending"], summary["approved"], summary["rejected"]) == (1, 2, 0)
    assert summary["estimatedRevenueInr"] == 2 * circle.CIRCLE_PRICE_INR
    assert summary["newRequests24h"] == 3 and summary["approvedLast7d"] == 2
    assert summary["friendPairs"] == 1 and summary["studentsInACircle"] == 2
    assert summary["friendRequestsWaiting"] == 0


def test_admin_can_grant_access_to_someone_who_paid_on_instagram(circle):
    with pytest.raises(CircleError) as exc:
        circle.admin_grant("NOBODY", "x")
    assert exc.value.status_code == 404
    assert circle.admin_grant("b", "Bilal on Instagram")["status"] == "approved"      # roll is normalised
    assert circle.get_status("B")["access"] == "approved"
    row = circle.admin_list("approved")[0]
    assert row["payerName"] == "Bilal on Instagram" and row["decidedAt"]
    # Granting someone who already asked keeps their typed name unless a new one is given.
    circle.request_access("E", "Esha V", "UTR-5")
    circle.admin_grant("E")
    assert [r["payerName"] for r in circle.admin_list("approved") if r["rollNumber"] == "E"] == ["Esha V"]


def test_admin_http_summary_search_and_grant(circle):
    client = _admin_client()
    circle.request_access("A", "Asha Rao", "UTR-1")
    summary = client.get("/admin/circle/summary").json()["data"]
    assert summary["pending"] == 1 and summary["priceInr"] == circle.CIRCLE_PRICE_INR
    found = client.get("/admin/circle/requests", params={"q": "asha"}).json()["data"]["requests"]
    assert [r["rollNumber"] for r in found] == ["A"]
    assert client.get("/admin/circle/requests", params={"status": "bogus"}).status_code == 422
    assert client.post("/admin/circle/grant", json={"roll_number": "GHOST"}).status_code == 404
    ok = client.post("/admin/circle/grant", json={"roll_number": "B", "payer_name": "Bilal"})
    assert ok.status_code == 200 and circle.get_status("B")["access"] == "approved"


def test_deleting_an_account_removes_them_from_friend_circle(circle, monkeypatch):
    import services.account_deletion_service as deletion
    from db.models.circle import CircleFriendship, CircleMember
    monkeypatch.setattr(deletion, "SessionLocal", circle.SessionLocal)
    for model in (deletion.PushSubscription, deletion.NotificationHistory, deletion.NotificationPreference, deletion.AttendanceAlertState):
        model.__table__.create(circle.SessionLocal().get_bind(), checkfirst=True)
    for roll in ("A", "B"):
        _unlock(circle, roll)
    circle.send_request("A", "B")
    circle.respond("B", "A", True)
    circle.send_request("B", "E")
    assert circle.circle_overview("A")["friendCount"] == 1

    result = deletion.delete_notification_data_for_student("b")   # lowercase on purpose
    assert result["circle_members"] == 1 and result["circle_friendships"] == 2
    assert circle.circle_overview("A")["friendCount"] == 0
    assert circle.get_status("E")["incomingRequests"] == 0
    with circle.SessionLocal() as s:
        assert s.get(CircleMember, "B") is None
        assert s.get(CircleMember, "A") is not None                       # other students untouched
        assert s.query(CircleFriendship).count() == 0


# ── "Friend Circle unlocked" notice ──────────────────────────────────────────

def test_admin_grant_is_news_until_the_student_sees_it(circle):
    assert circle.get_status("A")["accessGranted"] is False
    circle.admin_grant("A")
    assert circle.get_status("A")["accessGranted"] is True
    assert circle.get_status("A")["accessGranted"] is True   # still news until seen
    assert circle.mark_access_seen("A")["accessGranted"] is False
    assert circle.get_status("A")["accessGranted"] is False


def test_approving_a_request_is_news_and_a_rejection_is_not(circle):
    circle.request_access("B", "Bilal Payer", "UTR1")
    assert circle.get_status("B")["accessGranted"] is False   # pending
    circle.admin_decide("B", "rejected")
    assert circle.get_status("B")["accessGranted"] is False
    circle.admin_decide("B", "approved")
    assert circle.get_status("B")["accessGranted"] is True


def test_access_granted_again_after_being_removed_is_news_again(circle):
    import time
    circle.admin_grant("E")
    circle.mark_access_seen("E")
    circle.admin_decide("E", "rejected")
    time.sleep(0.01)
    circle.admin_decide("E", "approved")
    assert circle.get_status("E")["accessGranted"] is True


def test_seeing_the_notice_without_access_changes_nothing(circle):
    from db.models.circle import CircleMember
    circle.request_access("C", "Chitra Payer", None)
    circle.mark_access_seen("C")
    with circle.SessionLocal() as s:
        assert s.get(CircleMember, "C").access_seen_at is None


# ── "X wants to add you" banner ──────────────────────────────────────────────

def test_status_names_the_newest_waiting_request(circle):
    import time
    assert circle.get_status("B")["latestRequest"] is None
    _unlock(circle, "A")
    _unlock(circle, "E")
    circle.send_request("A", "B")
    first = circle.get_status("B")["latestRequest"]
    assert first["name"] == "Asha" and first["rollNumber"] == "A" and first["sentAt"].endswith("Z")
    time.sleep(0.01)
    circle.send_request("E", "B")
    newest = circle.get_status("B")
    assert newest["incomingRequests"] == 2 and newest["latestRequest"]["name"] == "Esha"
    assert newest["latestRequest"]["sentAt"] > first["sentAt"]
    circle.respond("B", "E", accept=True)
    assert circle.get_status("B")["latestRequest"]["name"] == "Asha"
    circle.respond("B", "A", accept=False)
    assert circle.get_status("B")["latestRequest"] is None
