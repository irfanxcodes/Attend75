"""The in-app "someone beat your score" banner: who passed a student's best, and when."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from db.base import Base
from db.models.game_score import GameScore
from db.models.portal_credential import PortalCredential
from db.models.student_registry import StudentRegistry
from db.models.user import User

T0 = datetime(2026, 12, 20, 9, 0)
NOW = datetime(2026, 12, 22, 9, 0, tzinfo=timezone.utc)


@pytest.fixture
def db():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine, tables=[
        User.__table__, PortalCredential.__table__, StudentRegistry.__table__, GameScore.__table__,
    ])
    Session = sessionmaker(bind=engine)
    with Session() as session:
        yield SimpleNamespace(session=session, Session=Session)


def student(session, roll, name, uid=None):
    session.add(StudentRegistry(
        roll_number=roll, display_name=name, last_login_method="guest", created_via="guest",
        first_seen_at=T0, last_seen_at=T0,
    ))
    user = User(firebase_uid=uid or f"portal:{roll}", display_name=name)
    session.add(user)
    session.flush()
    return user


def run(session, user, score, at, game="flappy"):
    session.add(GameScore(user_id=user.id, game_name=game, score=score, created_at=at))
    session.flush()


def beaten(session, roll, since=None):
    from services import arcade_service
    return arcade_service.get_beaten(roll, since, session, now=NOW)["events"]


def test_someone_passing_your_best_is_reported_with_their_score_and_your_new_rank(db):
    s = db.session
    asha, bilal, chitra = student(s, "R1", "Asha Rao"), student(s, "R2", "Bilal Khan"), student(s, "R3", "Chitra Iyer")
    run(s, asha, 42, T0)
    run(s, chitra, 30, T0)
    run(s, bilal, 40, T0 + timedelta(hours=1))   # behind Asha: no news
    assert beaten(s, "R1") == []
    run(s, bilal, 45, T0 + timedelta(hours=5))   # now ahead
    [event] = beaten(s, "R1")
    assert event == {
        "game": "flappy", "by_name": "Bilal Khan", "by_score": 45, "others": 0,
        "your_best": 42, "your_rank": 2, "at": "2026-12-20T14:00:00+00:00",
    }
    assert beaten(s, "R3")[0]["your_rank"] == 3


def test_counts_everyone_who_passed_and_names_the_latest(db):
    s = db.session
    me = student(s, "R1", "Asha Rao")
    run(s, me, 10, T0, game="stack")
    for i, (roll, name) in enumerate((("R2", "Bilal"), ("R3", "Chitra"), ("R4", "Dev")), start=1):
        run(s, student(s, roll, name), 10 + i, T0 + timedelta(hours=i), game="stack")
    [event] = beaten(s, "R1")
    assert (event["by_name"], event["by_score"], event["others"], event["your_rank"]) == ("Dev", 13, 2, 4)


def test_players_already_ahead_when_you_set_your_best_are_not_news(db):
    s = db.session
    me, bilal = student(s, "R1", "Asha"), student(s, "R2", "Bilal")
    run(s, bilal, 50, T0)
    run(s, me, 45, T0 + timedelta(hours=1))
    run(s, bilal, 60, T0 + timedelta(hours=2))   # was ahead all along
    assert beaten(s, "R1") == []


def test_beating_them_back_or_a_tie_clears_the_news(db):
    s = db.session
    me, bilal = student(s, "R1", "Asha"), student(s, "R2", "Bilal")
    run(s, me, 42, T0)
    run(s, bilal, 42, T0 + timedelta(hours=1))   # a later tie stays behind you
    assert beaten(s, "R1") == []
    run(s, bilal, 45, T0 + timedelta(hours=2))
    assert len(beaten(s, "R1")) == 1
    run(s, me, 46, T0 + timedelta(hours=3))
    assert beaten(s, "R1") == []


def test_only_passes_after_what_this_device_last_showed_and_within_a_week(db):
    s = db.session
    me, bilal, chitra = student(s, "R1", "Asha"), student(s, "R2", "Bilal"), student(s, "R3", "Chitra")
    run(s, me, 10, T0 - timedelta(days=10))
    run(s, bilal, 20, T0 - timedelta(days=9))     # more than a week ago
    assert beaten(s, "R1") == []
    run(s, chitra, 15, T0 + timedelta(hours=2))
    assert [e["by_name"] for e in beaten(s, "R1")] == ["Chitra"]
    seen = datetime(2026, 12, 20, 11, 0, tzinfo=timezone.utc)
    assert beaten(s, "R1", since=seen) == []
    assert len(beaten(s, "R1", since=seen - timedelta(hours=1))) == 1


def test_your_own_other_accounts_never_pass_you(db):
    s = db.session
    me = student(s, "R1", "Asha")
    google = User(firebase_uid="google-1", display_name="Gamer")
    s.add(google)
    s.flush()
    s.add(PortalCredential(user_id=google.id, roll_number="r1", encrypted_password="x", updated_at=T0))
    run(s, me, 10, T0)
    run(s, google, 30, T0 + timedelta(hours=1))
    assert beaten(s, "R1") == []


def test_newest_game_first_and_unregistered_games_are_skipped(db):
    s = db.session
    me, bilal = student(s, "R1", "Asha"), student(s, "R2", "Bilal")
    for game in ("flappy", "snake", "helix"):
        run(s, me, 5, T0, game=game)
    run(s, bilal, 9, T0 + timedelta(hours=1), game="flappy")
    run(s, bilal, 9, T0 + timedelta(hours=3), game="snake")
    run(s, bilal, 9, T0 + timedelta(hours=4), game="helix")
    assert [e["game"] for e in beaten(s, "R1")] == ["snake", "flappy"]


def test_api_uses_the_session_college_and_roll(db, monkeypatch):
    from routers import arcade as router_module
    with db.Session() as s:
        me, bilal = student(s, "R1", "Asha"), student(s, "R2", "Bilal")
        recent = datetime.now(timezone.utc) - timedelta(hours=2)
        run(s, me, 10, recent - timedelta(hours=1))
        run(s, bilal, 20, recent)
        s.commit()
    monkeypatch.setattr(router_module, "SessionLocal", db.Session)
    sessions = {"tok": SimpleNamespace(roll_number="R1", user_name="Asha", college_id="icfai")}
    monkeypatch.setattr(router_module.session_store, "get", lambda token: sessions.get(token))
    app = FastAPI()
    app.include_router(router_module.router)
    client = TestClient(app)
    events = client.get("/api/arcade/beaten", params={"token": "tok"}).json()["data"]["events"]
    assert [(e["game"], e["by_name"]) for e in events] == [("flappy", "Bilal")]
    later = (recent + timedelta(minutes=1)).isoformat().replace("+00:00", "Z")
    assert client.get("/api/arcade/beaten", params={"token": "tok", "since": later}).json()["data"]["events"] == []
    assert client.get("/api/arcade/beaten", params={"token": "tok", "since": "garbage"}).status_code == 200
    assert client.get("/api/arcade/beaten", params={"token": "gone"}).status_code == 401
