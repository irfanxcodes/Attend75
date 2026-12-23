"""Arcade leaderboards: one row per student, their portal name, their real best."""
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from colleges.cmr.models import CmrGameScore, CmrStudentRegistry
from db.base import Base
from db.models.game_score import GameScore
from db.models.portal_credential import PortalCredential
from db.models.student_registry import StudentRegistry
from db.models.user import User

T0 = datetime(2026, 12, 20, 9, 0)


@pytest.fixture
def db():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine, tables=[
        User.__table__,
        PortalCredential.__table__,
        StudentRegistry.__table__,
        GameScore.__table__,
        CmrStudentRegistry.__table__,
        CmrGameScore.__table__,
    ])
    Session = sessionmaker(bind=engine)
    with Session() as session:
        yield SimpleNamespace(session=session, Session=Session)


def registry(session, roll, name):
    session.add(StudentRegistry(
        roll_number=roll, display_name=name, last_login_method="guest", created_via="guest",
        first_seen_at=T0, last_seen_at=T0,
    ))


def arcade_account(session, roll_as_saved, name):
    user = User(firebase_uid=f"portal:{roll_as_saved}", display_name=name)
    session.add(user)
    session.flush()
    return user


def google_account(session, uid, google_name, roll, updated_at=T0):
    user = User(firebase_uid=uid, display_name=google_name)
    session.add(user)
    session.flush()
    session.add(PortalCredential(user_id=user.id, roll_number=roll, encrypted_password="x", updated_at=updated_at))
    session.flush()
    return user


def run(session, user, score, at, game="flappy"):
    session.add(GameScore(user_id=user.id, game_name=game, score=score, created_at=at))
    session.flush()


def board_rows(board):
    return [(entry["rank"], entry["username"], entry["score"]) for entry in board["entries"]]


def test_a_student_with_several_accounts_appears_once_with_their_best_and_portal_name(db):
    from services import arcade_service

    s = db.session
    registry(s, "23STU0001", "Asha Rao")
    registry(s, "23STU0002", "Bilal Khan")
    # Asha's scores sit under three accounts: an old lower-case Arcade account,
    # the current upper-case one and a Google account with a different name.
    run(s, arcade_account(s, "23stu0001", "Asha Rao"), 40, T0)
    run(s, arcade_account(s, "23STU0001", "Asha Rao"), 25, T0 + timedelta(days=1))
    run(s, google_account(s, "google-uid-1", "Gamer Dude", "23STU0001"), 30, T0 + timedelta(days=2))
    run(s, arcade_account(s, "23STU0002", "Bilal Khan"), 35, T0)

    board = arcade_service.get_leaderboard("flappy", s, roll_number="23stu0001")

    assert board_rows(board) == [(1, "Asha Rao", 40), (2, "Bilal Khan", 35)]
    assert board["user_entry"] == board["entries"][0]
    assert arcade_service.get_personal_best("23STU0001", "flappy", s) == {"score": 40, "rank": 1}
    assert arcade_service.get_personal_best("23STU0002", "flappy", s) == {"score": 35, "rank": 2}


def test_ties_go_to_whoever_reached_the_score_first_so_ranks_never_repeat(db):
    from services import arcade_service

    s = db.session
    for roll, name in (("R1", "Asha Rao"), ("R2", "Bilal Khan"), ("R3", "Chitra Iyer")):
        registry(s, roll, name)
    asha, bilal, chitra = (arcade_account(s, roll, None) for roll in ("R1", "R2", "R3"))
    run(s, asha, 50, T0 + timedelta(hours=1))
    run(s, asha, 50, T0 + timedelta(hours=3))
    run(s, bilal, 50, T0 + timedelta(hours=2))
    run(s, chitra, 40, T0)

    board = arcade_service.get_leaderboard("flappy", s, roll_number="R2")

    assert board_rows(board) == [(1, "Asha Rao", 50), (2, "Bilal Khan", 50), (3, "Chitra Iyer", 40)]
    # The home screen marks "YOU" by rank, so the rank must point at this student only.
    assert board["user_entry"]["rank"] == 2
    assert board["user_entry"]["user_id"] == board["entries"][1]["user_id"] != board["entries"][0]["user_id"]


def test_every_quick_run_is_saved_but_the_same_run_sent_twice_is_not(db):
    from services import arcade_service

    s = db.session
    registry(s, "23STU0009", "Dev Patel")
    first = arcade_service.submit_score("23stu0009", "Dev Patel", "flappy", 5, s)
    second = arcade_service.submit_score("23STU0009", "Dev Patel", "flappy", 8, s)
    again = arcade_service.submit_score("23STU0009", "Dev Patel", "flappy", 8, s)

    assert first == {"score": 5, "personal_best": 5, "rank": 1, "saved": True}
    assert second == {"score": 8, "personal_best": 8, "rank": 1, "saved": True}
    assert again == {"score": 8, "personal_best": 8, "rank": 1, "saved": False}
    assert sorted(row.score for row in s.query(GameScore)) == [5, 8]


def test_a_busy_player_still_gets_a_new_best_saved(db, monkeypatch):
    from services import arcade_service, score_validator

    monkeypatch.setattr(score_validator, "HOURLY_RATE_LIMIT", 3)
    s = db.session
    for value in (1, 2, 3):
        assert arcade_service.submit_score("R7", "Esha", "stack", value, s)["saved"] is True
    over_limit = arcade_service.submit_score("R7", "Esha", "stack", 2, s)
    new_best = arcade_service.submit_score("R7", "Esha", "stack", 9, s)

    assert over_limit == {"score": 2, "personal_best": 3, "rank": 1, "saved": False}
    assert new_best == {"score": 9, "personal_best": 9, "rank": 1, "saved": True}


def test_new_scores_go_to_the_current_google_link_and_no_account_is_removed(db):
    from services import arcade_service

    s = db.session
    registry(s, "23STU0005", "Farah Ali")
    old_arcade = arcade_account(s, "23STU0005", "Farah Ali")
    run(s, old_arcade, 12, T0)
    google_account(s, "uid-old", "Farah personal", "23stu0005", updated_at=T0)
    current = google_account(s, "uid-new", "Farah college", "23STU0005", updated_at=T0 + timedelta(days=5))
    users_before = s.query(User).count()

    result = arcade_service.submit_score("23STU0005", "Farah Ali", "flappy", 20, s)

    assert result["saved"] is True and result["personal_best"] == 20
    assert s.query(GameScore).filter_by(score=20).one().user_id == current.id
    assert s.query(GameScore).filter_by(user_id=old_arcade.id).count() == 1
    assert s.query(User).count() == users_before


def test_a_first_score_creates_one_arcade_account_with_the_portal_name(db):
    from services import arcade_service

    s = db.session
    arcade_service.submit_score("24abc0001", "Gita Sen", "snake", 7, s)
    arcade_service.submit_score("24ABC0001", "Gita Sen", "snake", 9, s)

    accounts = s.query(User).all()
    assert [(u.firebase_uid, u.display_name) for u in accounts] == [("portal:24ABC0001", "Gita Sen")]
    board = arcade_service.get_leaderboard("snake", s, roll_number="24ABC0001")
    assert board_rows(board) == [(1, "Gita Sen", 9)]


def test_a_roll_number_is_never_shown_as_a_name(db):
    from services import arcade_service

    s = db.session
    run(s, arcade_account(s, "23STU0042", "23STU0042"), 3, T0)

    assert board_rows(arcade_service.get_leaderboard("flappy", s)) == [(1, "Anonymous", 3)]


def test_impossible_scores_are_rejected(db):
    from services import arcade_service
    from services.score_validator import ScoreValidationError

    for game, score, status in (("helix", 5, 404), ("flappy", 0, 422), ("flappy", 1000, 422)):
        with pytest.raises(ScoreValidationError) as error:
            arcade_service.submit_score("R1", "Asha", game, score, db.session)
        assert error.value.status_code == status


def test_icfai_api_saves_and_ranks_by_the_session_roll(db, monkeypatch):
    from routers import arcade as router_module

    with db.Session() as s:
        registry(s, "23STU0001", "Asha Rao")
        s.commit()
    monkeypatch.setattr(router_module, "SessionLocal", db.Session)
    sessions = {"tok": SimpleNamespace(roll_number="23STU0001", user_name="Asha Rao", college_id="icfai")}
    monkeypatch.setattr(router_module.session_store, "get", lambda token: sessions.get(token))
    app = FastAPI()
    app.include_router(router_module.router)
    client = TestClient(app)

    posted = client.post("/api/arcade/geodash/score", json={"token": "tok", "score": 120}).json()["data"]
    board = client.get("/api/arcade/geodash/leaderboard", params={"token": "tok"}).json()["data"]
    best = client.get("/api/arcade/geodash/personal-best", params={"token": "tok"}).json()["data"]

    assert posted == {"score": 120, "personal_best": 120, "rank": 1, "saved": True}
    assert board["user_entry"]["username"] == "Asha Rao" and board["user_entry"]["rank"] == 1
    assert best == {"score": 120, "rank": 1}
    assert client.get("/api/arcade/helix/leaderboard").status_code == 404
    assert client.post("/api/arcade/geodash/score", json={"token": "gone", "score": 5}).status_code == 401


def test_cmr_uses_the_same_tie_and_double_send_rules(db):
    from colleges.cmr import arcade_service as cmr

    s = db.session
    for roll, name in (("24CMR0001", "Asha"), ("24CMR0002", "Bilal")):
        s.add(CmrStudentRegistry(roll_number=roll, display_name=name, first_seen_at=T0, last_seen_at=T0))
    s.add(CmrGameScore(roll_number="24CMR0002", game_name="stack", score=10, created_at=T0))
    s.flush()

    assert cmr.submit_score("24cmr0001", "Asha", "stack", 10, s)["rank"] == 2
    assert cmr.submit_score("24CMR0001", "Asha", "stack", 10, s)["saved"] is False
    board = cmr.get_leaderboard("stack", s, roll_number="24CMR0001")
    assert board_rows(board) == [(1, "Bilal", 10), (2, "Asha", 10)]
    assert board["user_entry"] == board["entries"][1]
