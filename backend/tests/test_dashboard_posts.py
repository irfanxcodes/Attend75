"""Dashboard posts: a post waits for the admin, one approved post per card shows
to its college, "Remove" brings back the invite, and an event ends by itself."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

IST = ZoneInfo("Asia/Kolkata")


def at(day: int, hour: int, minute: int = 0) -> datetime:
    """A naive UTC timestamp for an IST wall-clock time in December 2026."""
    return datetime(2026, 12, day, hour, minute, tzinfo=IST).astimezone(timezone.utc).replace(tzinfo=None)


def ist_iso(day: int, hour: int, minute: int = 0) -> str:
    return datetime(2026, 12, day, hour, minute, tzinfo=IST).isoformat()


@pytest.fixture
def svc(monkeypatch):
    from db.base import Base
    from db.models.dashboard_post import DashboardPost
    from db.models.student_registry import StudentRegistry
    from colleges.cmr.models import CmrStudentRegistry
    import services.dashboard_post_service as service

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine, tables=[DashboardPost.__table__, StudentRegistry.__table__, CmrStudentRegistry.__table__])
    factory = sessionmaker(bind=engine)
    monkeypatch.setattr(service, "SessionLocal", factory)
    with factory() as db:
        for roll, name in (("24FMUCHH014040", "SHAIK SAMEER"), ("ROLLONLY1", "ROLLONLY1")):
            db.add(StudentRegistry(roll_number=roll, display_name=name, last_login_method="portal", created_via="portal"))
        db.commit()
    return service


def student(roll="24FMUCHH014040", college="icfai", name="Google Name"):
    return SimpleNamespace(roll_number=roll, college_id=college, user_name=name)


def event(**overrides):
    body = {
        "kind": "event",
        "club": "  Music   Club ",
        "title": "Open Mic Night",
        "date": "2026-12-27",
        "start_time": "17:00",
        "end_time": "19:30",
        "place": "Seminar Hall",
        "details": "Bring your guitar.",
        "show_until": ist_iso(27, 19, 30),
    }
    body.update(overrides)
    return body


def message(text="Thank you to whoever fixed the library AC", anonymous=False):
    return {"kind": "message", "text": text, "anonymous": anonymous}


message_body = message


def rows(svc):
    from db.models.dashboard_post import DashboardPost
    with svc.SessionLocal() as db:
        return db.query(DashboardPost).order_by(DashboardPost.id).all()


def test_an_event_waits_then_shows_once_approved_and_remove_brings_back_the_invite(svc):
    now = at(25, 10)
    sent = svc.create_post(student(), event(), now=now)
    assert sent["status"] == "pending"
    assert svc.live_posts("icfai", now=now) == {"event": None, "message": None}

    waiting = svc.admin_posts("icfai", now=now)["pending"]
    assert [p["title"] for p in waiting] == ["Open Mic Night"]
    first = waiting[0]
    assert first["club"] == "Music Club"
    assert (first["date"], first["start_time"], first["end_time"]) == ("2026-12-27", "17:00", "19:30")
    assert first["show_until"] == "2026-12-27T14:00:00Z"
    # The admin sees the portal name and roll number; never the Google name.
    assert (first["author_name"], first["author_roll"]) == ("SHAIK SAMEER", "24FMUCHH014040")

    svc.decide(first["id"], "icfai", "approve", now=at(25, 11))
    live = svc.live_posts("icfai", now=at(25, 12))["event"]
    assert live["title"] == "Open Mic Night" and live["place"] == "Seminar Hall"
    assert "author_roll" not in live and "24FMUCHH014040" not in str(live)

    svc.decide(first["id"], "icfai", "remove", now=at(25, 13))
    assert svc.live_posts("icfai", now=at(25, 13))["event"] is None
    assert svc.admin_posts("icfai", now=at(25, 13))["past"][0]["status"] == "removed"


def test_one_live_post_per_card_approving_a_new_one_takes_down_the_old_one(svc):
    a = svc.create_post(student(), event(title="First"), now=at(25, 9))
    b = svc.create_post(student(), event(title="Second"), now=at(25, 9, 5))
    svc.decide(a["id"], "icfai", "approve", now=at(25, 10))
    svc.decide(b["id"], "icfai", "approve", now=at(25, 11))
    assert svc.live_posts("icfai", now=at(25, 12))["event"]["title"] == "Second"
    board = svc.admin_posts("icfai", now=at(25, 12))
    assert [p["title"] for p in board["live"]] == ["Second"]
    assert [(p["title"], p["status"]) for p in board["past"]] == [("First", "removed")]
    # Removing the new one shows the invite again, not the old post.
    svc.decide(b["id"], "icfai", "remove", now=at(25, 13))
    assert svc.live_posts("icfai", now=at(25, 13))["event"] is None


def test_an_event_comes_down_by_itself_at_its_show_until_time(svc):
    post = svc.create_post(student(), event(show_until=ist_iso(26, 18)), now=at(25, 9))
    svc.decide(post["id"], "icfai", "approve", now=at(25, 10))
    assert svc.live_posts("icfai", now=at(26, 17, 59))["event"] is not None
    assert svc.live_posts("icfai", now=at(26, 18))["event"] is None
    board = svc.admin_posts("icfai", now=at(26, 19))
    assert board["live"] == [] and board["past"][0]["status"] == "ended"
    with pytest.raises(svc.PostError):
        svc.decide(post["id"], "icfai", "approve", now=at(26, 19))


def test_an_event_that_ends_before_it_is_approved_cannot_go_live(svc):
    post = svc.create_post(student(), event(show_until=ist_iso(25, 12)), now=at(25, 10))
    with pytest.raises(svc.PostError) as err:
        svc.decide(post["id"], "icfai", "approve", now=at(25, 12, 1))
    assert err.value.code == "ALREADY_OVER"


def test_messages_signed_and_anonymous(svc):
    signed = svc.create_post(student(), message("Hello campus"), now=at(25, 9))
    anon = svc.create_post(student(), message("A secret thank you", anonymous=True), now=at(25, 9, 1))
    saved = {row.id: row for row in rows(svc)}
    assert (saved[anon["id"]].author_name, saved[anon["id"]].author_roll) == (None, None)
    assert saved[signed["id"]].author_name == "SHAIK SAMEER"

    svc.decide(anon["id"], "icfai", "approve", now=at(25, 10))
    shown = svc.live_posts("icfai", now=at(25, 11))["message"]
    assert shown == {"id": anon["id"], "kind": "message", "text": "A secret thank you", "anonymous": True, "name": None, "posted_at": "2026-12-25T04:30:00Z"}
    waiting = svc.admin_posts("icfai", now=at(25, 11))["pending"]
    assert [(p["text"], p["author_name"]) for p in waiting] == [("Hello campus", "SHAIK SAMEER")]

    svc.decide(signed["id"], "icfai", "approve", now=at(25, 12))
    assert svc.live_posts("icfai", now=at(25, 12))["message"]["name"] == "SHAIK SAMEER"
    # Messages have no end time: they stay until removed or replaced.
    assert svc.live_posts("icfai", now=at(31, 23))["message"]["text"] == "Hello campus"


def test_a_roll_number_is_never_used_as_a_name(svc):
    post = svc.create_post(student(roll="ROLLONLY1", name="ROLLONLY1"), message("hi"), now=at(25, 9))
    svc.decide(post["id"], "icfai", "approve", now=at(25, 10))
    assert svc.live_posts("icfai", now=at(25, 10))["message"]["name"] == "Student"


@pytest.mark.parametrize("change, code", [
    ({"club": "  "}, "MISSING_FIELD"),
    ({"title": ""}, "MISSING_FIELD"),
    ({"date": ""}, "BAD_DATE"),
    ({"date": "2026-12-24"}, "BAD_DATE"),
    ({"date": "2027-06-01"}, "BAD_DATE"),
    ({"start_time": ""}, "MISSING_FIELD"),
    ({"start_time": "25:00"}, "BAD_TIME"),
    ({"end_time": "16:00"}, "BAD_TIME"),
    ({"show_until": ist_iso(25, 10, 1)}, "BAD_SHOW_UNTIL"),
    ({"show_until": "2027-03-01T10:00:00+05:30"}, "BAD_SHOW_UNTIL"),
    ({"show_until": "soon"}, "BAD_SHOW_UNTIL"),
    ({"club": "x" * 61}, "TOO_LONG"),
    ({"details": "x" * 301}, "TOO_LONG"),
    ({"kind": "poll"}, "BAD_KIND"),
])
def test_event_checks(svc, change, code):
    with pytest.raises(svc.PostError) as err:
        svc.create_post(student(), event(**change), now=at(25, 10))
    assert err.value.code == code


def test_an_event_without_an_end_time_and_a_message_limit(svc):
    assert svc.create_post(student(), event(end_time=""), now=at(25, 10))["status"] == "pending"
    with pytest.raises(svc.PostError) as err:
        svc.create_post(student(), message("x" * 281), now=at(25, 10))
    assert err.value.code == "TOO_LONG"


def test_limits_per_student(svc):
    for i in range(3):
        svc.create_post(student(), message(f"m{i}"), now=at(25, 9, i))
    with pytest.raises(svc.PostError) as err:
        svc.create_post(student(), message("one too many"), now=at(25, 9, 5))
    assert err.value.code == "TOO_MANY_WAITING" and err.value.status_code == 429
    # Another student is not affected, and anonymous posts count for their sender too.
    svc.create_post(student(roll="OTHER1"), message("me too", anonymous=True), now=at(25, 9, 6))

    for post in svc.admin_posts("icfai", now=at(25, 10))["pending"]:
        svc.decide(post["id"], "icfai", "reject", now=at(25, 10))
    svc.create_post(student(), message("m3"), now=at(25, 11))
    svc.create_post(student(), message("m4"), now=at(25, 11, 1))
    with pytest.raises(svc.PostError) as err:
        svc.create_post(student(), message("m5"), now=at(25, 11, 2))
    assert err.value.code == "DAILY_LIMIT"
    assert svc.create_post(student(), message("next day"), now=at(26, 9, 1))["status"] == "pending"


def test_colleges_are_kept_apart(svc):
    cmr = svc.create_post(student(roll="CMR1", college="cmr"), message("CMR only"), now=at(25, 9))
    with pytest.raises(svc.PostError) as err:
        svc.decide(cmr["id"], "icfai", "approve", now=at(25, 10))
    assert err.value.code == "NOT_FOUND"
    svc.decide(cmr["id"], "cmr", "approve", now=at(25, 10))
    assert svc.live_posts("cmr", now=at(25, 11))["message"]["text"] == "CMR only"
    assert svc.live_posts("icfai", now=at(25, 11))["message"] is None
    assert svc.admin_posts("icfai", now=at(25, 11))["counts"] == {"pending": 0, "live": 0}


def test_past_posts_list_rejected_and_removed_posts_of_both_kinds_newest_first(svc):
    message = svc.create_post(student(), message_body("no thanks"), now=at(25, 9))
    shown = svc.create_post(student(), event(title="Shown"), now=at(25, 9, 1))
    dropped = svc.create_post(student(), event(title="Dropped"), now=at(25, 9, 2))
    svc.decide(message["id"], "icfai", "reject", now=at(25, 10))
    svc.decide(dropped["id"], "icfai", "reject", now=at(25, 11))
    svc.decide(shown["id"], "icfai", "approve", now=at(25, 11, 30))
    svc.decide(shown["id"], "icfai", "remove", now=at(25, 12))
    past = svc.admin_posts("icfai", now=at(25, 13))["past"]
    assert [(p["kind"], p["status"]) for p in past] == [("event", "removed"), ("event", "rejected"), ("message", "rejected")]


def test_events_past_their_show_until_time_move_to_past(svc):
    ended = svc.create_post(student(), event(title="Ended", show_until=ist_iso(25, 15)), now=at(25, 9))
    expired = svc.create_post(student(), event(title="Never checked", show_until=ist_iso(25, 14)), now=at(25, 9, 1))
    anon = svc.create_post(student(), message("removed note", anonymous=True), now=at(25, 9, 2))
    svc.decide(ended["id"], "icfai", "approve", now=at(25, 10))
    svc.decide(anon["id"], "icfai", "approve", now=at(25, 10))
    svc.decide(anon["id"], "icfai", "remove", now=at(25, 11))
    board = svc.admin_posts("icfai", now=at(25, 16))
    # An event nobody checked in time is no longer waiting for a decision.
    assert board["pending"] == [] and board["live"] == []
    assert board["counts"] == {"pending": 0, "live": 0}
    assert [(p["title"] if p["kind"] == "event" else p["text"], p["status"]) for p in board["past"]] == [
        ("Ended", "ended"),
        ("Never checked", "expired"),
        ("removed note", "removed"),
    ]
    assert (board["past"][2]["author_name"], board["past"][2]["author_roll"]) == (None, None)
    with pytest.raises(svc.PostError) as err:
        svc.decide(expired["id"], "icfai", "approve", now=at(25, 16))
    assert err.value.code == "ALREADY_OVER"
    # An expired event no longer counts towards the student's posts waiting.
    other = student(roll="WAITER1")
    for i in range(2):
        svc.create_post(other, message(f"waiting {i}"), now=at(25, 9, i))
    svc.create_post(other, event(title="Too late", show_until=ist_iso(25, 12)), now=at(25, 9, 5))
    with pytest.raises(svc.PostError) as err:
        svc.create_post(other, message("blocked"), now=at(25, 11))
    assert err.value.code == "TOO_MANY_WAITING"
    assert svc.create_post(other, message("allowed"), now=at(25, 13))["status"] == "pending"


def test_how_far_ahead_an_event_can_be(svc):
    now = at(25, 10)
    # 60 days ahead, shown until late that day: accepted.
    assert svc.create_post(student(), event(date="2027-02-23", show_until="2027-02-23T23:59:00+05:30"), now=now)["status"] == "pending"
    with pytest.raises(svc.PostError) as err:
        svc.create_post(student(), event(date="2027-02-24", show_until="2027-02-24T20:00:00+05:30"), now=now)
    assert err.value.code == "BAD_DATE"
    with pytest.raises(svc.PostError) as err:
        svc.create_post(student(), event(date="2027-02-23", show_until="2027-02-24T00:01:00+05:30"), now=now)
    assert err.value.code == "BAD_SHOW_UNTIL"


def test_only_waiting_posts_can_be_approved_or_rejected_and_only_live_ones_removed(svc):
    post = svc.create_post(student(), message("hi"), now=at(25, 9))
    with pytest.raises(svc.PostError):
        svc.decide(post["id"], "icfai", "remove", now=at(25, 9))
    svc.decide(post["id"], "icfai", "reject", now=at(25, 10))
    for action in ("approve", "reject", "remove"):
        with pytest.raises(svc.PostError):
            svc.decide(post["id"], "icfai", action, now=at(25, 11))


@pytest.fixture
def api(svc, monkeypatch):
    import routers.dashboard_posts as router_module
    from services.admin_service import require_admin_user

    sessions = {"tok-a": student(), "tok-cmr": student(roll="CMR1", college="cmr")}
    monkeypatch.setattr(router_module, "session_store", SimpleNamespace(get=sessions.get))
    monkeypatch.setattr(svc, "utc_now", lambda: at(25, 10))
    app = FastAPI()
    app.include_router(router_module.router)
    client = TestClient(app)
    admin = TestClient(app)
    app.dependency_overrides[require_admin_user] = lambda: {"username": "admin", "session_token": "t"}
    return client, admin, app


def test_api_flow(api):
    client, admin, app = api
    assert client.post("/dashboard-posts", json={"token": "nope", **event()}).status_code == 401
    bad = client.post("/dashboard-posts", json={"token": "tok-a", **event(club="")})
    assert bad.status_code == 422 and bad.json()["error_code"] == "MISSING_FIELD"
    sent = client.post("/dashboard-posts", json={"token": "tok-a", **event()})
    assert sent.status_code == 200 and sent.json()["data"]["status"] == "pending"

    listing = admin.get("/admin/dashboard-posts?college_id=icfai").json()["data"]
    post_id = listing["pending"][0]["id"]
    assert listing["counts"]["pending"] == 1
    assert admin.post(f"/admin/dashboard-posts/{post_id}/publish?college_id=icfai").status_code == 422
    assert admin.post(f"/admin/dashboard-posts/{post_id}/approve?college_id=cmr").status_code == 404
    approved = admin.post(f"/admin/dashboard-posts/{post_id}/approve?college_id=icfai").json()["data"]
    assert approved["status"] == "live"

    live = client.post("/dashboard-posts/live", json={"token": "tok-a"}).json()["data"]
    assert live["event"]["title"] == "Open Mic Night" and live["message"] is None
    # Guests (no session) pass their college; a CMR session sees only CMR posts.
    assert client.post("/dashboard-posts/live", json={"college_id": "icfai"}).json()["data"]["event"]["id"] == post_id
    assert client.post("/dashboard-posts/live", json={"token": "tok-cmr", "college_id": "icfai"}).json()["data"]["event"] is None

    assert admin.post(f"/admin/dashboard-posts/{post_id}/remove?college_id=icfai").json()["data"]["status"] == "removed"
    assert client.post("/dashboard-posts/live", json={"token": "tok-a"}).json()["data"]["event"] is None


def test_admin_routes_need_an_admin_session(api):
    client, admin, app = api
    app.dependency_overrides.clear()
    assert client.get("/admin/dashboard-posts").status_code == 401
    assert client.post("/admin/dashboard-posts/1/approve").status_code == 401
