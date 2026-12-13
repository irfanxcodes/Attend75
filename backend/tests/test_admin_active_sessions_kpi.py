"""The "Active Sessions" KPI must match what the live feed below it lists.

session_store.stats()["active_sessions"] counts every authenticated session,
including ones idle past the 10h display threshold and duplicate logins from
the same student (multiple tabs/devices). active_sessions_list() filters and
dedupes those down to one row per recently-active student. The KPI used the
first number while the feed showed the second, so an admin could see "13
active" above a feed with only 7 rows.
"""
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


def _db(monkeypatch):
    import services.admin_service as admin_service
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    from db.base import Base
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    monkeypatch.setattr(admin_service, "SessionLocal", Session)
    return Session


def _stub_everything_else(monkeypatch, *, raw_count, deduped_list):
    import services.admin_service as admin_service

    class _StubStore:
        def stats(self, college_id=None):
            return {"active_sessions": raw_count}

        def active_sessions_list(self):
            return deduped_list

    monkeypatch.setattr(admin_service, "session_store", _StubStore())
    monkeypatch.setattr(admin_service, "list_feedback", lambda limit=100, college_id=None: [])
    monkeypatch.setattr(admin_service, "feedback_count", lambda college_id=None: 0)
    monkeypatch.setattr(admin_service, "get_request_metrics_snapshot", lambda: {})
    monkeypatch.setattr(admin_service, "get_scraper_metrics_snapshot", lambda: {})
    monkeypatch.setattr(admin_service, "get_feature_usage_snapshot", lambda college_id=None: {})
    monkeypatch.setattr(admin_service, "get_mail_faculty_usage_summary", lambda limit_subjects=5, college_id=None: {})
    monkeypatch.setattr(admin_service, "get_studyme_analytics", lambda: {})


def test_active_sessions_kpi_matches_the_live_feed_row_count(monkeypatch):
    """13 raw sessions, but only 7 are recently-active and deduplicated: the
    KPI must report 7, the same number the feed actually lists."""
    _db(monkeypatch)
    deduped = [{"rollNumber": f"ROLL{i}"} for i in range(7)]
    _stub_everything_else(monkeypatch, raw_count=13, deduped_list=deduped)

    from services.admin_service import get_admin_overview
    result = get_admin_overview()

    assert result["homepage"]["activeSessions"] == 7
    assert result["userAnalytics"]["activeSessions"] == 7
    assert len(result["activeSessions"]) == 7


def test_active_sessions_kpi_is_zero_with_no_recently_active_students(monkeypatch):
    _db(monkeypatch)
    _stub_everything_else(monkeypatch, raw_count=5, deduped_list=[])

    from services.admin_service import get_admin_overview
    result = get_admin_overview()

    assert result["homepage"]["activeSessions"] == 0
    assert result["userAnalytics"]["activeSessions"] == 0


def test_raw_session_store_count_is_still_exposed_for_debugging(monkeypatch):
    """The discrepancy itself (stale/duplicate sessions) stays visible under
    `sessions`, even though the KPI no longer uses it."""
    _db(monkeypatch)
    deduped = [{"rollNumber": "ROLL0"}]
    _stub_everything_else(monkeypatch, raw_count=13, deduped_list=deduped)

    from services.admin_service import get_admin_overview
    result = get_admin_overview()

    assert result["sessions"]["active_sessions"] == 13
    assert result["homepage"]["activeSessions"] == 1
