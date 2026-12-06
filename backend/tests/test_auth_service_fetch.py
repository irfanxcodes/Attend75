import asyncio
import threading
from types import SimpleNamespace

import pytest

from models.schemas import AttendanceHistoryRequest, AttendanceRequest
from scrapers.portal_scraper import PortalAuthenticationError, PortalNetworkError
from services import auth_service

SEMESTERS = [{"id": "8", "label": "Semester - IV"}, {"id": "10", "label": "Semester - V"}]
OLD_SUBJECTS = [{"abbr": "OLD", "section": "A"}]
OLD_ROWS = [{"course_abbr": "OLD"}]


class _InlineThread:
    """Runs the thread target immediately so the test can see what was started."""

    def __init__(self, target, args=(), kwargs=None, **_ignored):
        self._target = target
        self._args = args
        self._kwargs = kwargs or {}

    def start(self):
        self._target(*self._args, **self._kwargs)


def _record(scraper, label="Semester - V"):
    return SimpleNamespace(
        token="tok",
        roll_number="ROLL1",
        selected_semester_label=label,
        scraper=scraper,
        scraper_lock=threading.RLock(),
        cached_subjects=list(OLD_SUBJECTS),
        cached_attendance_rows=list(OLD_ROWS),
    )


def _attendance_payload(selected_semester):
    return {
        "selected_semester": selected_semester,
        "semesters": SEMESTERS,
        "attendance": [{"course_abbr": "FM", "section": "l", "attended": 9, "sessions": 10, "attendance": 90.0}],
    }


@pytest.fixture
def env(monkeypatch):
    evaluations = []
    monkeypatch.setattr(auth_service, "threading", SimpleNamespace(Thread=_InlineThread))
    monkeypatch.setattr(auth_service, "_evaluate_attendance_from_login", lambda *args: evaluations.append(args))
    monkeypatch.setattr(auth_service, "observe_scrape", lambda **_kwargs: None)
    monkeypatch.setattr(auth_service, "observe_sync_attendance", lambda **_kwargs: None)
    monkeypatch.setattr(auth_service, "observe_history_open", lambda **_kwargs: None)

    def use(record):
        monkeypatch.setattr(auth_service, "session_store", SimpleNamespace(get=lambda _token: record))
        return record

    return SimpleNamespace(evaluations=evaluations, use=use)


def test_past_semester_fetch_keeps_current_semester_cache_and_alerts(env):
    scraper = SimpleNamespace(fetch_attendance_for_semester=lambda **_kwargs: _attendance_payload("8"))
    record = env.use(_record(scraper))

    payload = auth_service.fetch_attendance_for_semester("tok", "8")

    assert payload["selected_semester"] == "8"
    assert record.cached_subjects == OLD_SUBJECTS
    assert record.cached_attendance_rows == OLD_ROWS
    assert env.evaluations == []


def test_current_semester_fetch_updates_cache_and_evaluates_alerts(env):
    scraper = SimpleNamespace(fetch_attendance_for_semester=lambda **_kwargs: _attendance_payload("10"))
    record = env.use(_record(scraper))

    auth_service.fetch_attendance_for_semester("tok", "10")

    assert record.cached_subjects == [{"abbr": "FM", "section": "L"}]
    assert [row["course_abbr"] for row in record.cached_attendance_rows] == ["FM"]
    assert env.evaluations == [("ROLL1", 90.0, record.cached_attendance_rows)]


def test_missing_login_semester_label_keeps_previous_behaviour(env):
    scraper = SimpleNamespace(fetch_attendance_for_semester=lambda **_kwargs: _attendance_payload("8"))
    record = env.use(_record(scraper, label=None))

    auth_service.fetch_attendance_for_semester("tok", "8")

    assert record.cached_subjects == [{"abbr": "FM", "section": "L"}]
    assert len(env.evaluations) == 1


@pytest.mark.parametrize(
    "service_call,scraper_method,result,expected_kwargs",
    [
        (
            lambda: auth_service.calculate_attendance_streak("tok", "10", "P2"),
            "fetch_subject_attendance_history",
            {"history_by_date": {"2026-07-02": [{"attended": True}], "2026-07-01": [{"attended": False}]}, "selected_semester": "10"},
            {"semester_id": "10", "date": None, "program_id": "P2"},
        ),
        (
            lambda: auth_service.fetch_faculty_contacts("tok", "10", False, "P2"),
            "fetch_faculty_contacts",
            {"faculty_contacts": [], "semesters": [], "selected_semester": "10"},
            {"semester_id": "10", "force_refresh": False, "program_id": "P2"},
        ),
    ],
    ids=["streak", "faculty"],
)
def test_expired_portal_session_is_refreshed_and_retried(env, monkeypatch, service_call, scraper_method, result, expected_kwargs):
    calls = []

    def scraper_fetch(**kwargs):
        calls.append(kwargs)
        if len(calls) == 1:
            raise PortalAuthenticationError("Portal returned login page", code="SESSION_EXPIRED")
        return result

    record = env.use(_record(SimpleNamespace(**{scraper_method: scraper_fetch})))
    refreshed = []
    monkeypatch.setattr(auth_service, "_try_refresh_portal_session", lambda rec: refreshed.append(rec) or True)

    payload = service_call()

    assert refreshed == [record]
    assert calls == [expected_kwargs, expected_kwargs]
    if scraper_method == "fetch_subject_attendance_history":
        assert payload == {"streak": 1, "selected_semester": "10"}


def test_history_and_marks_pass_program_id_to_scraper(env, monkeypatch):
    import services.marks_notification_service as marks_notifications

    monkeypatch.setattr(marks_notifications, "check_and_notify_marks_update", lambda *_args: False)
    monkeypatch.setattr(auth_service, "observe_marks_open", lambda **_kwargs: None)
    calls = {}

    def history(**kwargs):
        calls["history"] = kwargs
        return {"selected_semester": "10"}

    def marks(**kwargs):
        calls["marks"] = kwargs
        return {"selected_semester": "10"}

    env.use(_record(SimpleNamespace(fetch_subject_attendance_history=history, fetch_consolidated_marks=marks)))

    auth_service.fetch_subject_history("tok", "10", "2026-07-01", "P2")
    auth_service.fetch_consolidated_marks("tok", "10", True, "P2")

    assert calls["history"] == {"semester_id": "10", "date": "2026-07-01", "program_id": "P2"}
    assert calls["marks"] == {"semester_id": "10", "force_refresh": True, "program_id": "P2"}


def test_history_network_failure_reports_stage_not_code(env, monkeypatch):
    observed = []
    monkeypatch.setattr(auth_service, "observe_scrape", lambda **kwargs: observed.append(kwargs))
    monkeypatch.setattr(auth_service, "_portal_operation_retry_attempts", lambda: 1)

    def fail(**_kwargs):
        raise PortalNetworkError("timed out", code="HISTORY_FETCH_TIMEOUT", stage="HISTORY_FETCH")

    env.use(_record(SimpleNamespace(fetch_subject_attendance_history=fail)))

    with pytest.raises(PortalNetworkError):
        auth_service.fetch_subject_history("tok", "10", None)

    assert observed[-1]["failure_code"] == "HISTORY_FETCH_TIMEOUT"
    assert observed[-1]["failure_stage"] == "HISTORY_FETCH"


@pytest.mark.parametrize(
    "route_name,service_name,payload",
    [
        ("attendance_history", "fetch_subject_history", AttendanceHistoryRequest(token="tok", semester_id="10", program_id="P2", date="2026-07-01")),
        ("marks_consolidated", "fetch_consolidated_marks", AttendanceRequest(token="tok", semester_id="10", program_id="P2")),
        ("faculty_contacts", "fetch_faculty_contacts", AttendanceRequest(token="tok", semester_id="10", program_id="P2")),
        ("attendance_streak", "calculate_attendance_streak", AttendanceRequest(token="tok", semester_id="10", program_id="P2")),
    ],
)
def test_routes_pass_program_id_to_services(monkeypatch, route_name, service_name, payload):
    from routers import auth as auth_router

    captured = []
    monkeypatch.setattr(auth_router, service_name, lambda *args: captured.append(args) or {})

    response = asyncio.run(getattr(auth_router, route_name)(payload))

    assert response.status == "success"
    assert captured[0][0] == "tok"
    assert captured[0][-1] == "P2"
