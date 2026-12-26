"""When the college portal can't be reached at all, students hear so quickly
instead of waiting out a minute of retries."""

import json
import threading
from datetime import timedelta
from types import SimpleNamespace

import pytest
import requests

from colleges.contracts import PortalNetworkError
from services import portal_health


@pytest.fixture(autouse=True)
def clean_health(monkeypatch):
    monkeypatch.setenv("PORTAL_DOWN_HOLD_SECONDS", "45")
    portal_health.reset()
    yield
    portal_health.reset()


def _proxy_reply(status=500, seconds=10.1, body=None):
    response = requests.Response()
    response.status_code = status
    response.elapsed = timedelta(seconds=seconds)
    payload = body if body is not None else {"success": False, "code": "INTERNAL_ERROR", "message": "The request could not be completed", "contract_version": 1}
    response._content = (payload if isinstance(payload, bytes) else json.dumps(payload).encode())
    response.headers["Content-Type"] = "application/json"
    return requests.HTTPError(response=response)


def _classify(exc):
    from colleges.icfai.scraper import PortalScraper

    scraper = PortalScraper.__new__(PortalScraper)
    return scraper._portal_network_error(exc, stage="attendance_fetch", message_prefix="Attendance fetch failed")


# ── What counts as "can't be reached" ─────────────────────────────────────


def test_proxy_giving_up_after_the_connect_wait_means_the_portal_is_down():
    error = _classify(_proxy_reply())
    assert error.code == "ATTENDANCE_FETCH_PORTAL_DOWN"
    assert portal_health.is_unreachable_error(error)


def test_a_quick_proxy_error_or_a_portal_error_page_is_not_down():
    quick = _classify(_proxy_reply(seconds=0.4))
    assert quick.code == "ATTENDANCE_FETCH_HTTP_500"
    page = _classify(_proxy_reply(body=b"<html>Server Error in '/' Application.</html>"))
    assert page.code == "ATTENDANCE_FETCH_HTTP_500"
    assert not portal_health.is_unreachable_error(quick)
    assert not portal_health.is_unreachable_error(page)


def test_a_direct_connection_timeout_is_down_but_a_slow_read_is_not():
    timed_out = _classify(requests.ConnectionError("Connection to 111.93.16.209 timed out"))
    assert portal_health.is_unreachable_error(timed_out)
    assert not portal_health.is_unreachable_error(PortalNetworkError("slow", code="ATTENDANCE_FETCH_TIMEOUT"))
    assert not portal_health.is_unreachable_error(PortalNetworkError("dhondi", code="CMR_PORTAL_UNREACHABLE"))


# ── Health state ──────────────────────────────────────────────────────────


def test_down_holds_for_a_while_and_a_success_clears_it():
    assert portal_health.status("icfai", now=1000)["portal_status"] == "unknown"
    portal_health.record_unreachable("icfai", now=1000)
    assert portal_health.is_down("icfai", now=1030)
    assert portal_health.status("icfai", now=1030)["portal_status"] == "down"
    assert not portal_health.is_down("icfai", now=1046)
    assert not portal_health.is_down("cmr", now=1030)
    portal_health.record_unreachable("icfai", now=2000)
    portal_health.record_ok("icfai", now=2001)
    assert not portal_health.is_down("icfai", now=2002)
    assert portal_health.status("icfai", now=2002)["portal_status"] == "up"
    assert portal_health.status("icfai", now=2400)["portal_status"] == "unknown"


# ── Retries ───────────────────────────────────────────────────────────────


def test_an_unreachable_portal_gets_one_retry_not_five(monkeypatch):
    from services import auth_service

    monkeypatch.setenv("PORTAL_OPERATION_RETRY_ATTEMPTS", "5")
    monkeypatch.setenv("PORTAL_OPERATION_RETRY_BACKOFF_SECONDS", "0")
    calls = []
    marks = []

    def down():
        calls.append(1)
        raise PortalNetworkError("down", code="ATTENDANCE_FETCH_PORTAL_DOWN", retriable=True)

    with pytest.raises(PortalNetworkError):
        auth_service._run_with_network_retry(down, on_unreachable=lambda: marks.append(1))
    assert len(calls) == 2
    assert len(marks) == 2

    calls.clear()

    def busy():
        calls.append(1)
        raise PortalNetworkError("busy", code="ATTENDANCE_FETCH_HTTP_500", retriable=True)

    with pytest.raises(PortalNetworkError):
        auth_service._run_with_network_retry(busy, on_unreachable=lambda: marks.append(1))
    assert len(calls) == 5
    assert len(marks) == 2


# ── Session check at app start ────────────────────────────────────────────


@pytest.fixture
def session(monkeypatch):
    from services import auth_service

    monkeypatch.setenv("PORTAL_OPERATION_RETRY_ATTEMPTS", "5")
    monkeypatch.setenv("PORTAL_OPERATION_RETRY_BACKOFF_SECONDS", "0")
    scraper = SimpleNamespace(calls=0, error=None)

    def fetch_attendance_for_semester(force_refresh=False):
        scraper.calls += 1
        if scraper.error:
            raise scraper.error
        return {"attendance": []}

    scraper.fetch_attendance_for_semester = fetch_attendance_for_semester
    record = SimpleNamespace(college_id="icfai", roll_number="25FMUCHH000001", scraper=scraper, scraper_lock=threading.Lock())
    monkeypatch.setattr(auth_service.session_store, "get", lambda token: record if token == "tok" else None)
    monkeypatch.setattr(auth_service.session_store, "expiry_payload", lambda rec: {})
    monkeypatch.setattr(auth_service, "_name_payload", lambda rec: {})
    return scraper


def test_session_check_reports_the_portal_down_and_the_next_one_answers_at_once(session):
    from services.auth_service import get_session_status

    session.error = PortalNetworkError("down", code="ATTENDANCE_FETCH_PORTAL_DOWN", retriable=True)
    first = get_session_status("tok")
    assert first["session_status"] == "unknown"
    assert first["portal_status"] == "down"
    assert session.calls == 2

    second = get_session_status("tok")
    assert second["portal_status"] == "down"
    assert session.calls == 2  # no portal contact while it is known to be down


def test_session_check_marks_the_portal_up_when_it_answers(session):
    from services.auth_service import get_session_status

    result = get_session_status("tok")
    assert result["session_status"] == "linked"
    assert result["portal_status"] == "up"
    assert portal_health.status("icfai")["portal_status"] == "up"


def test_a_slow_portal_is_not_reported_as_down(session):
    from services.auth_service import get_session_status

    session.error = PortalNetworkError("slow", code="ATTENDANCE_FETCH_TIMEOUT", retriable=True)
    result = get_session_status("tok")
    assert result["session_status"] == "unknown"
    assert result["portal_status"] == "unknown"
    assert not portal_health.is_down("icfai")


def test_portal_health_endpoint_answers_without_contacting_the_portal():
    from fastapi.testclient import TestClient
    from fastapi import FastAPI
    from routers.auth import router

    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    portal_health.record_unreachable("icfai")
    body = client.get("/portal/health", params={"college": "icfai"}).json()
    assert body["data"]["portal_status"] == "down"
    assert client.get("/portal/health", params={"college": "cmr"}).json()["data"]["portal_status"] == "unknown"
    assert client.get("/portal/health", params={"college": "nope"}).status_code == 400
