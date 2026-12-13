"""
The admin console shows IBS (icfai) and CMR numbers separately.

Seeds students, sessions, feature usage, ratings, feedback and arcade scores
for both colleges, then checks that each college's overview and analytics see
only their own rows, that CMR never inherits IBS-only sections, and that new
rows are tagged with the college of the student who created them.
"""
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@pytest.fixture
def db(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)

    # The analytics use Postgres to_char(ts, 'HH24') for hourly charts.
    @event.listens_for(engine, "connect")
    def _sqlite_to_char(dbapi_conn, _record):
        dbapi_conn.create_function("to_char", 2, lambda ts, fmt: str(ts)[11:13] if ts else None)

    import importlib
    import pkgutil

    import db.models
    from db.base import Base
    for module in pkgutil.iter_modules(db.models.__path__):   # every shared table
        importlib.import_module(f"db.models.{module.name}")
    importlib.import_module("colleges.cmr.models")            # the CMR tables
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)

    import services.admin_service as admin_service
    import services.admin_analytics_service as analytics
    import services.feedback_service as feedback_service
    import services.feature_usage_event_service as usage
    import services.rating_service as rating_service
    import services.studyme_event_service as studyme
    for module in (admin_service, analytics, feedback_service, usage, rating_service, studyme):
        monkeypatch.setattr(module, "SessionLocal", Session)
    monkeypatch.setattr(admin_service, "get_request_metrics_snapshot", lambda: {})
    monkeypatch.setattr(admin_service, "get_scraper_metrics_snapshot", lambda: {})
    return Session


NOW = datetime.utcnow()


def _seed(Session):
    from colleges.cmr.models import CmrGameScore, CmrStudentRegistry
    from db.models.feature_usage_event import FeatureUsageEvent
    from db.models.feedback_entry import FeedbackEntry
    from db.models.student_registry import StudentRegistry
    from db.models.user_rating import UserRating

    with Session() as s:
        # IBS: 3 students, 2 seen today, 1 Google-linked. CMR: 2 students, 1 seen today.
        for roll, seen, google in (("IBS1", NOW, True), ("IBS2", NOW, False), ("IBS3", NOW - timedelta(days=10), False)):
            s.add(StudentRegistry(roll_number=roll, display_name=f"Ibs {roll}", program="BBA", current_semester="Semester - V",
                                  first_seen_at=NOW - timedelta(days=20), last_seen_at=seen, login_count=3,
                                  last_login_method="guest", created_via="guest", has_google_linked=google,
                                  last_attendance_percent=80.0, last_device="Android"))
        for roll, seen in (("248R1A05F8", NOW), ("248R1A05F9", NOW - timedelta(days=3))):
            s.add(CmrStudentRegistry(roll_number=roll, display_name=f"Cmr {roll}", program="B.Tech CSE",
                                     current_semester="Semester - III", first_seen_at=NOW - timedelta(days=2),
                                     last_seen_at=seen, login_count=1, last_attendance_percent=71.0))
        s.flush()
        # Feature usage: IBS opens history twice and marks once; CMR opens history once.
        for roll, college, feature in (("IBS1", "icfai", "attendance_history"), ("IBS2", "icfai", "attendance_history"),
                                       ("IBS1", "icfai", "consolidated_marks"), ("248R1A05F8", "cmr", "attendance_history")):
            s.add(FeatureUsageEvent(feature_name=feature, action_type="viewed", user_identifier=roll, college_id=college, created_at=NOW))
        # Ratings: IBS 5 and 4, CMR 2.
        s.add_all([UserRating(user_identifier="IBS1", rating=5, college_id="icfai"),
                   UserRating(user_identifier="IBS2", rating=4, college_id="icfai"),
                   UserRating(user_identifier="248R1A05F8", rating=2, college_id="cmr")])
        # Feedback: 2 IBS (1 unread), 1 CMR (unread).
        s.add_all([FeedbackEntry(id="f1", message="ibs a", user_name="A", status="new", timestamp=NOW, college_id="icfai"),
                   FeedbackEntry(id="f2", message="ibs b", user_name="B", status="reviewed", timestamp=NOW, college_id="icfai"),
                   FeedbackEntry(id="f3", message="cmr a", user_name="C", status="new", timestamp=NOW, college_id="cmr")])
        # Arcade: CMR scores live in their own table.
        s.add_all([CmrGameScore(roll_number="248R1A05F8", game_name="flappy", score=12, created_at=NOW),
                   CmrGameScore(roll_number="248R1A05F8", game_name="flappy", score=30, created_at=NOW)])
        s.commit()


class _Store:
    """Live sessions: two IBS students and one CMR student."""

    def stats(self, college_id=None):
        rows = [r for r in self._rows() if college_id is None or r["collegeId"] == college_id]
        return {"active_sessions": len(rows), "recently_active_sessions": len(rows)}

    def active_sessions_list(self):
        return self._rows()

    @staticmethod
    def _rows():
        return [{"rollNumber": "IBS1", "collegeId": "icfai"}, {"rollNumber": "IBS2", "collegeId": "icfai"},
                {"rollNumber": "248R1A05F8", "collegeId": "cmr"}]


@pytest.fixture
def seeded(db, monkeypatch):
    import services.admin_service as admin_service
    _seed(db)
    monkeypatch.setattr(admin_service, "session_store", _Store())
    return db


# ── Overview ────────────────────────────────────────────────────────────────
def test_overview_counts_only_the_selected_colleges_students(seeded):
    from services.admin_service import get_admin_overview
    ibs, cmr = get_admin_overview("icfai"), get_admin_overview("cmr")

    assert (ibs["homepage"]["totalUsers"], ibs["homepage"]["activeUsersToday"]) == (3, 2)
    assert (cmr["homepage"]["totalUsers"], cmr["homepage"]["activeUsersToday"]) == (2, 1)
    assert {r["rollNumber"] for r in ibs["userAnalytics"]["usersTable"]} == {"IBS1", "IBS2", "IBS3"}
    assert {r["rollNumber"] for r in cmr["userAnalytics"]["usersTable"]} == {"248R1A05F8", "248R1A05F9"}
    assert cmr["userAnalytics"]["userGrowth"]["series"][-1]["cumulativeUsers"] == 2
    assert ibs["userAnalytics"]["userGrowth"]["series"][-1]["cumulativeUsers"] == 3


def test_overview_splits_live_sessions_feedback_and_usage(seeded):
    from services.admin_service import get_admin_overview
    ibs, cmr = get_admin_overview("icfai"), get_admin_overview("cmr")

    assert ibs["homepage"]["activeSessions"] == 2 and cmr["homepage"]["activeSessions"] == 1
    assert [s["rollNumber"] for s in cmr["activeSessions"]] == ["248R1A05F8"]
    assert ibs["sessions"]["active_sessions"] == 2 and cmr["sessions"]["active_sessions"] == 1
    assert ibs["homepage"]["feedbackCount"] == 2 and cmr["homepage"]["feedbackCount"] == 1
    assert ibs["featureUsage"]["historyOpenCount"] == 2 and cmr["featureUsage"]["historyOpenCount"] == 1
    assert ibs["featureUsage"]["marksOpenCount"] == 1 and cmr["featureUsage"]["marksOpenCount"] == 0


def test_cmr_overview_has_no_google_or_studyme_numbers(seeded):
    from services.admin_service import get_admin_overview
    ibs, cmr = get_admin_overview("icfai"), get_admin_overview("cmr")

    assert ibs["users"]["googleUsers"] == 1
    assert cmr["users"]["googleUsers"] == 0 and cmr["users"]["guestOnly"] == 2
    assert all(r["authMethod"] == "guest" and r["photoUrl"] is None for r in cmr["userAnalytics"]["usersTable"])
    assert cmr["collegeId"] == "cmr" and "studyMeAnalytics" in cmr["scope"]["notTracked"]
    assert ibs["scope"]["notTracked"] == []


# ── Analytics ───────────────────────────────────────────────────────────────
def test_analytics_engagement_ratings_and_adoption_are_per_college(seeded):
    from services.admin_analytics_service import get_full_admin_analytics
    ibs, cmr = get_full_admin_analytics("icfai"), get_full_admin_analytics("cmr")

    assert (ibs["engagement"]["totalUsers"], ibs["engagement"]["dau"], ibs["engagement"]["mau"]) == (3, 2, 3)
    assert (cmr["engagement"]["totalUsers"], cmr["engagement"]["dau"], cmr["engagement"]["wau"]) == (2, 1, 2)
    assert (ibs["ratings"]["totalRatings"], ibs["ratings"]["averageRating"]) == (2, 4.5)
    assert (cmr["ratings"]["totalRatings"], cmr["ratings"]["averageRating"]) == (1, 2.0)

    history = lambda data: next(f for f in data["featureAdoption"]["features"] if f["feature"] == "Attendance History")
    assert history(ibs)["uniqueUsers"] == 2 and history(cmr)["uniqueUsers"] == 1
    assert ibs["studentMetrics"]["totalStudents"] == 3 and cmr["studentMetrics"]["totalStudents"] == 2
    assert cmr["studentMetrics"]["programBreakdown"] == [{"program": "B.Tech CSE", "count": 2}]
    assert cmr["authBreakdown"]["firebaseLinkedUsers"] == 0 and cmr["authBreakdown"]["unlinkedUsers"] == 2


def test_arcade_and_activity_charts_use_the_colleges_own_rows(seeded):
    from services.admin_analytics_service import get_full_admin_analytics
    ibs, cmr = get_full_admin_analytics("icfai"), get_full_admin_analytics("cmr")

    assert (cmr["arcade"]["totalPlayers"], cmr["arcade"]["totalGamesPlayed"]) == (1, 2)
    assert cmr["arcade"]["perGame"] == [{"game": "flappy", "uniquePlayers": 1, "totalPlays": 2, "topScore": 30}]
    assert ibs["arcade"]["totalGamesPlayed"] == 0
    assert sum(d["events"] for d in cmr["dailyActivity"]["dailySeries"]) == 1
    assert sum(d["events"] for d in ibs["dailyActivity"]["dailySeries"]) == 3
    assert sum(h["events"] for h in cmr["peakHours"]["hourlyDistribution"]) == 1


def test_cmr_never_shows_ibs_only_sections(seeded):
    from db.models.premium_waitlist import PremiumWaitlist
    with seeded() as s:
        s.add(PremiumWaitlist(roll_number="IBS1"))
        s.commit()
    from services.admin_analytics_service import get_full_admin_analytics
    ibs, cmr = get_full_admin_analytics("icfai"), get_full_admin_analytics("cmr")

    assert ibs["waitlist"]["total"] == 1
    assert cmr["waitlist"]["total"] == 0 and cmr["waitlist"]["recent"] == []
    assert set(cmr["scope"]["notTracked"]) == {"subjectRequests", "retention", "guestEngagement", "notices", "waitlist"}
    assert cmr["scope"]["shared"] == ["collegeInterests", "pwaInstalls"]


# ── New rows are tagged with the student's college ──────────────────────────
def test_new_usage_rating_and_feedback_rows_carry_the_college(seeded):
    from db.models.feature_usage_event import FeatureUsageEvent
    from db.models.feedback_entry import FeedbackEntry
    from services.feature_usage_event_service import record_feature_usage_event
    from services.feedback_service import submit_feedback
    from services.rating_service import get_user_rating, submit_rating

    record_feature_usage_event(feature_name="mail_faculty", action_type="compose_opened", user_identifier="248R1A05F8", college_id="cmr")
    record_feature_usage_event(feature_name="mail_faculty", action_type="compose_opened", user_identifier="IBS1")   # legacy caller
    record_feature_usage_event(feature_name="mail_faculty", action_type="compose_opened", college_id="nonsense")  # never crashes
    with seeded() as s:
        tagged = [r.college_id for r in s.query(FeatureUsageEvent).filter(FeatureUsageEvent.feature_name == "mail_faculty").order_by(FeatureUsageEvent.id)]
    assert tagged == ["cmr", "icfai", "icfai"]

    # The same roll number rated in each college keeps two separate ratings.
    submit_rating("SAME1", 1, "cmr")
    submit_rating("SAME1", 5, "icfai")
    assert (get_user_rating("SAME1", "cmr"), get_user_rating("SAME1", "icfai")) == (1, 5)

    entry = submit_feedback("from cmr", "Cmr", "cmr")
    with seeded() as s:
        assert s.get(FeedbackEntry, entry["id"]).college_id == "cmr"
    assert entry["college_id"] == "cmr"


def test_feedback_college_comes_from_the_session_not_the_body(seeded, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    import routers.feedback as feedback_router
    import services.session_store as store_module

    sessions = {"cmr-token": SimpleNamespace(college_id="cmr"), "ibs-token": SimpleNamespace(college_id="icfai")}
    monkeypatch.setattr(store_module.session_store, "get", lambda token: sessions.get(token))
    app = FastAPI()
    app.include_router(feedback_router.router)
    client = TestClient(app)

    assert client.post("/feedback", json={"message": "a", "token": "cmr-token"}).status_code == 200
    assert client.post("/feedback", json={"message": "b", "token": "ibs-token"}).status_code == 200
    assert client.post("/feedback", json={"message": "c"}).status_code == 200                      # no session → IBS
    assert client.post("/feedback", json={"message": "d", "college_id": "cmr"}).status_code == 200  # body is ignored

    from services.feedback_service import feedback_count
    assert feedback_count("cmr") == 1 + 1          # seeded f3 + "a"
    assert feedback_count("icfai") == 2 + 3        # seeded f1, f2 + "b", "c", "d"


# ── Admin HTTP ──────────────────────────────────────────────────────────────
def test_admin_endpoints_take_a_college_and_reject_unknown_ones(seeded):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers.admin import router
    from services.admin_service import require_admin_user

    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[require_admin_user] = lambda: {"username": "admin", "session_token": "t"}
    client = TestClient(app)

    default = client.get("/admin/overview").json()["data"]
    cmr = client.get("/admin/overview", params={"college_id": "cmr"}).json()["data"]
    assert (default["collegeId"], default["homepage"]["totalUsers"]) == ("icfai", 3)
    assert (cmr["collegeId"], cmr["homepage"]["totalUsers"]) == ("cmr", 2)
    assert client.get("/admin/analytics", params={"college_id": "cmr"}).json()["data"]["engagement"]["totalUsers"] == 2

    feedback = client.get("/admin/feedback", params={"college_id": "cmr"}).json()["data"]
    assert (feedback["totalCount"], feedback["unreadCount"]) == (1, 1)
    assert [item["message"] for item in feedback["items"]] == ["cmr a"]

    for path in ("/admin/overview", "/admin/analytics", "/admin/feedback"):
        assert client.get(path, params={"college_id": "ibs"}).status_code == 422
