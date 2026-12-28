from datetime import datetime
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from colleges.cmr.models import (
    CmrCircleFriendship,
    CmrCircleMember,
    CmrGameScore,
    CmrStudentRegistry,
)
from db.models.circle import CircleFriendship, CircleMember
from db.models.game_score import GameScore
from db.models.student_registry import StudentRegistry
from db.models.user import User


@pytest.fixture
def social_db(monkeypatch, tmp_path):
    engine = create_engine(
        f"sqlite:///{tmp_path / 'cmr-social.db'}",
        connect_args={"check_same_thread": False},
    )
    for model in (
        User,
        StudentRegistry,
        CircleMember,
        CircleFriendship,
        GameScore,
        CmrStudentRegistry,
        CmrCircleMember,
        CmrCircleFriendship,
        CmrGameScore,
    ):
        model.__table__.create(engine, checkfirst=True)
    Session = sessionmaker(bind=engine)

    from colleges.cmr import arcade_service, circle_service, student_service
    monkeypatch.setattr(circle_service, "SessionLocal", Session)
    monkeypatch.setattr(student_service, "SessionLocal", Session)

    with Session() as session:
        for roll, name, section, attendance in (
            ("24CMR0001", "Asha", "CSE-A", 82.0),
            ("24CMR0002", "Bilal", "CSE-A", 71.0),
            ("24CMR0003", "Chitra", "CSE-B", 91.0),
        ):
            session.add(CmrStudentRegistry(
                roll_number=roll,
                display_name=name,
                program="B.Tech CSE R22 [2024-2028]",
                current_semester="III Year II Semester",
                section=section,
                last_attendance_percent=attendance,
                attendance_updated_at=datetime.utcnow(),
                first_seen_at=datetime.utcnow(),
                last_seen_at=datetime.utcnow(),
            ))
        # Same roll exists in ICFAI's registry to prove the namespaces do not mix.
        session.add(StudentRegistry(
            roll_number="24CMR0001",
            display_name="ICFAI Same Roll",
            program="BBA",
            current_semester="Semester V",
            last_login_method="guest",
            created_via="guest",
            first_seen_at=datetime.utcnow(),
            last_seen_at=datetime.utcnow(),
        ))
        session.commit()

    return SimpleNamespace(
        Session=Session,
        circle=circle_service,
        arcade=arcade_service,
        student=student_service,
    )


def test_cmr_friend_circle_is_separate_and_open_to_all_of_cmr(social_db):
    circle = social_db.circle
    from services.circle_ids import roll_from_person_id

    assert [person["name"] for person in circle.discover("24CMR0001", "bil")] == ["Bilal"]
    # Chitra is in another section: found too, after classmates.
    assert circle.discover("24CMR0001", "bil")[0]["group"] == "class"
    chitra = circle.discover("24CMR0001", "chi")
    assert [(p["name"], p["group"], p["classmate"]) for p in chitra] == [("Chitra", None, False)]
    assert roll_from_person_id("cmr", chitra[0]["id"]) == "24CMR0003"
    assert roll_from_person_id("icfai", chitra[0]["id"]) is None
    # The ICFAI student with the same roll number never shows up at CMR.
    assert circle.discover("24CMR0002", "same roll") == []

    circle.request_access("24CMR0001", "Asha Payer", "CMR-UTR")
    circle.admin_decide("24CMR0001", "approved")
    assert circle.send_request("24CMR0001", "24CMR0002")["relation"] == "requested"
    assert circle.respond("24CMR0002", "24CMR0001", True)["relation"] == "friends"
    overview = circle.circle_overview("24CMR0001")
    assert overview["friends"][0]["name"] == "Bilal"
    assert overview["friends"][0]["attendancePercent"] == 71.0

    with social_db.Session() as session:
        assert session.query(CmrCircleMember).count() == 1
        assert session.query(CmrCircleFriendship).count() == 1
        assert session.query(CircleMember).count() == 0
        assert session.query(CircleFriendship).count() == 0


def test_cmr_your_class_is_the_section_even_when_a_saved_semester_is_old(social_db):
    with social_db.Session() as session:
        # Bilal last logged in a term ago; his section is the same as Asha's.
        session.get(CmrStudentRegistry, "24CMR0002").current_semester = "III Year I Semester"
        session.commit()
    found = social_db.circle.discover("24CMR0001", "bil")
    assert [(p["name"], p["group"]) for p in found] == [("Bilal", "class")]


def test_cmr_arcade_has_a_separate_leaderboard_and_scores(social_db):
    with social_db.Session() as session:
        social_db.arcade.submit_score("24CMR0001", "Asha", "flappy", 10, session)
        social_db.arcade.submit_score("24CMR0002", "Bilal", "flappy", 20, session)
        session.commit()
        board = social_db.arcade.get_leaderboard(
            "flappy",
            session,
            roll_number="24CMR0001",
        )
        assert [entry["username"] for entry in board["entries"]] == ["Bilal", "Asha"]
        assert board["user_entry"]["rank"] == 2
        assert board["metadata"] == {"college_id": "cmr"}
        assert session.query(CmrGameScore).count() == 2
        assert session.query(GameScore).count() == 0
        assert session.query(User).count() == 0


def test_cmr_student_registry_updates_without_touching_icfai(social_db):
    social_db.student.register_student_login(
        "24CMR0004",
        display_name="Dev",
        program="B.Tech CSE R22 [2024-2028]",
        current_semester="III Year II Semester",
        section="CSE-A",
        attendance_percent=76.5,
    )
    assert social_db.student.refresh_attendance_snapshot(
        "24CMR0004",
        display_name="Dev Kumar",
        attendance_percent=78.0,
    ) is True

    with social_db.Session() as session:
        cmr = session.get(CmrStudentRegistry, "24CMR0004")
        assert cmr.display_name == "Dev Kumar"
        assert cmr.last_attendance_percent == 78.0
        assert session.query(StudentRegistry).count() == 1


def test_admin_can_manage_cmr_circle_without_mixing_namespaces(social_db):
    from routers.admin import router as admin_router
    from services.admin_service import require_admin_user

    social_db.circle.request_access("24CMR0001", "Asha Payer", "CMR-UTR")
    app = FastAPI()
    app.include_router(admin_router)
    app.dependency_overrides[require_admin_user] = lambda: {"username": "admin"}
    client = TestClient(app)

    rows = client.get(
        "/admin/circle/requests",
        params={"college_id": "cmr", "status": "pending"},
    ).json()["data"]["requests"]
    assert rows[0]["collegeId"] == "cmr"
    assert rows[0]["rollNumber"] == "24CMR0001"
    response = client.patch(
        "/admin/circle/requests/24CMR0001",
        params={"college_id": "cmr"},
        json={"status": "approved"},
    )
    assert response.status_code == 200
    assert social_db.circle.get_status("24CMR0001")["access"] == "approved"

    with social_db.Session() as session:
        assert session.query(CircleMember).count() == 0


def test_circle_router_dispatches_by_session_college(monkeypatch):
    from routers import circle as router_module

    calls = []
    monkeypatch.setattr(router_module.circle_service, "get_status", lambda roll: calls.append(("icfai", roll)) or {"access": "none"})
    monkeypatch.setattr(router_module.cmr_circle_service, "get_status", lambda roll: calls.append(("cmr", roll)) or {"access": "none"})
    sessions = {
        "i": SimpleNamespace(roll_number="SAME", college_id="icfai"),
        "c": SimpleNamespace(roll_number="SAME", college_id="cmr"),
    }
    monkeypatch.setattr(router_module.session_store, "get", lambda token: sessions.get(token))

    app = FastAPI()
    app.include_router(router_module.router)
    client = TestClient(app)
    assert client.get("/circle/status", params={"token": "i"}).status_code == 200
    assert client.get("/circle/status", params={"token": "c"}).status_code == 200
    assert calls == [("icfai", "SAME"), ("cmr", "SAME")]


def test_arcade_router_uses_cmr_tables_for_cmr_token(social_db, monkeypatch):
    from routers import arcade as router_module

    monkeypatch.setattr(router_module, "SessionLocal", social_db.Session)
    monkeypatch.setattr(
        router_module.session_store,
        "get",
        lambda token: SimpleNamespace(
            roll_number="24CMR0001",
            user_name="Asha",
            college_id="cmr",
        ) if token == "cmr-token" else None,
    )
    app = FastAPI()
    app.include_router(router_module.router)
    client = TestClient(app)

    assert client.get(
        "/api/arcade/snake/leaderboard",
        params={"token": "expired"},
    ).status_code == 401
    score = client.post(
        "/api/arcade/snake/score",
        json={"token": "cmr-token", "score": 12},
    )
    assert score.status_code == 200
    board = client.get(
        "/api/arcade/snake/leaderboard",
        params={"token": "cmr-token"},
    ).json()["data"]
    assert board["metadata"]["college_id"] == "cmr"
    assert board["entries"][0]["username"] == "Asha"

    with social_db.Session() as session:
        assert session.query(CmrGameScore).count() == 1
        assert session.query(GameScore).count() == 0


def test_cmr_access_notice_is_separate_from_icfai(social_db):
    social_db.circle.request_access("24CMR0001", "Asha Payer", "CMR-UTR")
    social_db.circle.admin_decide("24CMR0001", "approved")
    assert social_db.circle.get_status("24CMR0001")["accessGranted"] is True
    assert social_db.circle.mark_access_seen("24CMR0001")["accessGranted"] is False
    with social_db.Session() as session:
        assert session.query(CircleMember).count() == 0   # nothing written to ICFAI


def test_circle_router_marks_access_seen_for_the_session_college(social_db, monkeypatch):
    from routers import circle as circle_router
    social_db.circle.request_access("24CMR0002", "Bilal Payer", None)
    social_db.circle.admin_decide("24CMR0002", "approved")
    record = SimpleNamespace(roll_number="24CMR0002", college_id="cmr")
    monkeypatch.setattr(circle_router.session_store, "get", lambda token: record if token == "cmr-token" else None)
    app = FastAPI()
    app.include_router(circle_router.router)
    client = TestClient(app)
    assert client.get("/circle/status", params={"token": "cmr-token"}).json()["data"]["accessGranted"] is True
    response = client.post("/circle/access-seen", json={"token": "cmr-token"})
    assert response.status_code == 200 and response.json()["data"]["accessGranted"] is False
    assert client.post("/circle/access-seen", json={"token": "nope"}).status_code == 401


def test_cmr_status_names_the_newest_waiting_request(social_db):
    social_db.circle.request_access("24CMR0001", "Asha Payer", None)
    social_db.circle.admin_decide("24CMR0001", "approved")
    assert social_db.circle.get_status("24CMR0002")["latestRequest"] is None
    social_db.circle.send_request("24CMR0001", "24CMR0002")
    latest = social_db.circle.get_status("24CMR0002")["latestRequest"]
    assert latest["name"] == "Asha" and latest["rollNumber"] == "24CMR0001"
