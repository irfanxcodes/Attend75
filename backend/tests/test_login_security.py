from __future__ import annotations

import threading
import time
from types import SimpleNamespace

import pytest
import requests

from scrapers.portal_scraper import PortalNetworkError, PortalScraper
from services import auth_service
from services.lambda_rotator import LambdaRotator
from services.session_store import SessionStore
from services import async_login_jobs as async_jobs_module


class FakeCookieJar:
    def __init__(self):
        self.values = {}
        self.cleared = False

    def set(self, name, value, **_kwargs):
        self.values[name] = value

    def clear(self):
        self.cleared = True


class FakeHttpSession:
    def __init__(self):
        self.cookies = FakeCookieJar()
        self.closed = False

    def close(self):
        self.closed = True


class FakeScraper:
    def __init__(self):
        self.session = FakeHttpSession()


def test_session_expiry_is_server_issued_and_revoke_closes_session(monkeypatch):
    monkeypatch.setenv("SESSION_STORE_TTL_SECONDS", "60")
    store = SessionStore()
    scraper = FakeScraper()

    record = store.create("ROLL1", scraper)
    payload = store.expiry_payload(record)

    assert payload["session_expires_at"].endswith("Z")
    assert 0 <= payload["session_expires_in_seconds"] <= 60
    assert store.get(record.token) is record
    assert store.revoke(record.token) is True
    assert store.revoke(record.token) is False
    assert store.get(record.token) is None
    assert scraper.session.cookies.cleared is True
    assert scraper.session.closed is True


def test_lambda_rotator_counts_requests_not_endpoint_selection(monkeypatch):
    monkeypatch.setenv("AWS_LAMBDA_ENDPOINTS", "https://one.example/proxy,https://two.example/proxy")
    monkeypatch.setenv("AWS_LAMBDA_MONTHLY_CAP", "2")
    rotator = LambdaRotator()

    first = rotator.get_lambda_url()
    assert first == "https://one.example/proxy"
    assert rotator.get_usage_stats()["local_attempted_invocations"] == 0
    assert rotator.reserve_invocation(first + "/health") is True
    assert rotator.reserve_invocation(first + "/sz/login.aspx") is True
    assert rotator.reserve_invocation(first + "/other") is False
    stats = rotator.get_usage_stats()
    assert stats["local_attempted_invocations"] == 2
    assert stats["accounting_scope"] == "process_local"
    assert stats["resets_on_restart"] is True


def test_lambda_rotator_blocks_the_failed_url_not_current_index(monkeypatch):
    monkeypatch.setenv("AWS_LAMBDA_ENDPOINTS", "https://one.example/proxy,https://two.example/proxy")
    rotator = LambdaRotator()
    rotator.force_rotate("https://one.example/proxy")
    rotator.mark_blocked("https://one.example/proxy", is_session_issue=False)

    snapshot = rotator.endpoint_snapshot()
    assert 0 in snapshot["blocked_until"]
    assert 1 not in snapshot["blocked_until"]


def test_backend_lambda_contract_uses_versioned_json_and_loads_cookies(monkeypatch):
    class FakeRotator:
        def endpoint_snapshot(self):
            return {"endpoints": ["https://lambda.example/proxy"]}

    class FakeResponse:
        status_code = 200

        @staticmethod
        def json():
            return {
                "contract_version": 1,
                "success": True,
                "code": "LOGIN_SUCCESS",
                "cookies": {"ASP.NET_SessionId": "cookie-value"},
            }

    class FakeSession:
        def __init__(self):
            self.cookies = FakeCookieJar()
            self.calls = []

        def post(self, url, **kwargs):
            self.calls.append((url, kwargs))
            return FakeResponse()

    import services.lambda_rotator as rotator_module

    monkeypatch.setattr(rotator_module, "lambda_rotator", FakeRotator())
    monkeypatch.setenv("LAMBDA_INTERCEPT_SECRET", "shared-secret")
    scraper = PortalScraper.__new__(PortalScraper)
    scraper.base_url = "https://lambda.example/proxy/sz"
    scraper.session = FakeSession()
    scraper.request_timeout = 10
    scraper._logger = SimpleNamespace(info=lambda *_args, **_kwargs: None)

    assert scraper._try_lambda_intercept_login("roll1", "pass word") is True
    url, kwargs = scraper.session.calls[0]
    assert url == "https://lambda.example/proxy/intercept/v1/login"
    assert kwargs["json"] == {"roll_number": "ROLL1", "password": "pass word"}
    assert kwargs["headers"] == {"X-Intercept-Key": "shared-secret"}
    assert scraper.session.cookies.values["ASP.NET_SessionId"] == "cookie-value"


def test_login_retries_network_failure_before_creating_one_session(monkeypatch):
    attempts = []
    sessions = []

    class FakeStageSession(FakeHttpSession):
        def __init__(self, stage_prefix=None):
            super().__init__()
            self.stage_prefix = stage_prefix
            self.proxies = {}
            sessions.append(self)

    class CandidateScraper:
        def __init__(self, session, base_url, db_session):
            self.session = session
            self.base_url = base_url

        def login(self, roll_number, password):
            attempts.append((roll_number, password, self.base_url))
            if len(attempts) == 1:
                raise PortalNetworkError("temporary", code="LOGIN_REQUEST_FAILED")
            return {"student_name": "Student", "attendance": []}

    class FakeDb:
        def close(self):
            pass

    class FakeSessionStore:
        def __init__(self):
            self.created = 0

        def create(self, **kwargs):
            self.created += 1
            return SimpleNamespace(token="token", cached_subjects=[], cached_attendance_rows=[])

        @staticmethod
        def expiry_payload(_record):
            return {"session_expires_at": "2030-01-01T00:00:00Z", "session_expires_in_seconds": 60}

    import services.stage_preserving_session as stage_module
    import services.tier_selector as tier_module
    import db.session as db_module

    fake_store = FakeSessionStore()
    monkeypatch.setattr(stage_module, "StagePreservingSession", FakeStageSession)
    monkeypatch.setattr(tier_module, "get_scraper_config", lambda: (f"https://tier-{len(attempts)}", None))
    marked = []
    monkeypatch.setattr(tier_module, "mark_current_tier_failed", lambda **kwargs: marked.append(kwargs))
    monkeypatch.setattr(db_module, "SessionLocal", lambda: FakeDb())
    monkeypatch.setattr(
        auth_service,
        "create_portal_scraper",
        lambda _college_id, **kwargs: CandidateScraper(**kwargs),
    )
    monkeypatch.setattr(auth_service, "session_store", fake_store)
    monkeypatch.setattr(auth_service, "_portal_operation_retry_attempts", lambda: 2)
    monkeypatch.setattr(auth_service, "_portal_operation_retry_backoff_seconds", lambda: 0)
    monkeypatch.setattr(auth_service, "_prefetch_marks_after_login_enabled", lambda: False)
    monkeypatch.setattr(auth_service, "register_student_login", lambda *_args, **_kwargs: None)
    monkeypatch.setattr(auth_service, "observe_scrape", lambda **_kwargs: None)

    result = auth_service.login_user("roll1", "password")

    assert result["token"] == "token"
    assert result["session_expires_at"] == "2030-01-01T00:00:00Z"
    assert len(attempts) == 2
    assert sessions[0].closed is True
    assert fake_store.created == 1
    assert len(marked) == 1


def test_async_login_manager_bounds_work_and_supports_cancellation(monkeypatch):
    monkeypatch.setenv("LOGIN_MAX_WORKERS", "1")
    monkeypatch.setenv("LOGIN_MAX_PENDING", "1")
    monkeypatch.setenv("LOGIN_CLIENT_RATE_LIMIT", "20")
    monkeypatch.setenv("LOGIN_ROLL_RATE_LIMIT", "20")
    entered = threading.Event()

    def blocking_login(_roll, _password, _ua, cancel_event=None, **_kwargs):
        entered.set()
        while not cancel_event.is_set():
            time.sleep(0.005)
        from concurrent.futures import CancelledError
        raise CancelledError()

    monkeypatch.setattr(async_jobs_module, "login_user", blocking_login)
    manager = async_jobs_module.AsyncLoginJobManager()
    try:
        job_id = manager.start("ROLL1", "secret", "ua", "client-1")
        assert entered.wait(timeout=1)
        with pytest.raises(async_jobs_module.LoginAdmissionError) as error:
            manager.start("ROLL2", "secret", "ua", "client-2")
        assert error.value.code == "LOGIN_QUEUE_FULL"
        assert manager.cancel(job_id) is True
        assert manager.result(job_id) is None
    finally:
        manager.shutdown()


def test_legacy_synchronous_login_is_retired():
    import asyncio
    from routers.auth import retired_synchronous_login

    response = asyncio.run(retired_synchronous_login())
    assert response.status_code == 410


def test_parse_login_route_is_not_registered():
    from pathlib import Path

    app_source = Path(__file__).parents[1].joinpath("app.py").read_text()
    assert "include_router(parse_router)" not in app_source
    assert "routers.parse import" not in app_source
