"""The login job reports stage="authenticated" once the portal accepts the
credentials, so the app shows the dashboard skeleton only for correct logins."""

import asyncio
import json
import threading
from types import SimpleNamespace

from routers import auth as auth_router
from scrapers.portal_scraper import PortalAuthenticationError, PortalScraper
from services import async_login_jobs as jobs_module


def _manager(monkeypatch):
    monkeypatch.setenv("LOGIN_MAX_WORKERS", "1")
    monkeypatch.setenv("LOGIN_MAX_PENDING", "2")
    monkeypatch.setenv("LOGIN_CLIENT_RATE_LIMIT", "20")
    monkeypatch.setenv("LOGIN_ROLL_RATE_LIMIT", "20")
    return jobs_module.AsyncLoginJobManager()


def _wait_for(predicate, timeout=2.0):
    done = threading.Event()
    for _ in range(int(timeout / 0.01)):
        if predicate():
            return True
        done.wait(0.01)
    return predicate()


def test_job_reports_authenticated_stage_while_still_pending(monkeypatch):
    release = threading.Event()

    def fake_login(_roll, _password, _ua, cancel_event=None, on_authenticated=None, college_id=None,
                   keep_signed_in=False):
        on_authenticated()
        release.wait(timeout=2)
        return {"token": "t"}

    monkeypatch.setattr(jobs_module, "login_user", fake_login)
    manager = _manager(monkeypatch)
    try:
        job_id = manager.start("ROLL1", "secret", "ua", "client")
        assert _wait_for(lambda: manager.result(job_id).get("stage") == "authenticated")
        assert manager.result(job_id)["status"] == "pending"

        monkeypatch.setattr(auth_router, "async_login_jobs", manager)
        payload = json.loads(asyncio.run(auth_router.login_result(job_id)).body)
        assert payload == {"status": "pending", "stage": "authenticated"}

        release.set()
        assert _wait_for(lambda: manager.result(job_id)["status"] == "success")
    finally:
        release.set()
        manager.shutdown()


def test_rejected_credentials_never_report_authenticated(monkeypatch):
    def fake_login(_roll, _password, _ua, cancel_event=None, on_authenticated=None, college_id=None,
                   keep_signed_in=False):
        raise PortalAuthenticationError("wrong password", code="INCORRECT_PASSWORD")

    monkeypatch.setattr(jobs_module, "login_user", fake_login)
    manager = _manager(monkeypatch)
    try:
        job_id = manager.start("ROLL1", "wrong", "ua", "client")
        assert _wait_for(lambda: manager.result(job_id)["status"] == "auth_error")
        assert "stage" not in manager.result(job_id)
    finally:
        manager.shutdown()


def test_pending_without_stage_is_unchanged(monkeypatch):
    monkeypatch.setattr(
        auth_router.async_login_jobs,
        "result",
        lambda _job_id: {"status": "pending", "code": None, "data": None},
    )
    payload = json.loads(asyncio.run(auth_router.login_result("job-1")).body)
    assert payload == {"status": "pending"}


def test_scraper_notify_calls_callback_and_survives_errors():
    scraper = PortalScraper.__new__(PortalScraper)
    scraper._logger = SimpleNamespace(warning=lambda *_a, **_k: None)

    calls = []
    scraper.on_authenticated = lambda: calls.append(1)
    scraper._notify_authenticated()
    assert calls == [1]

    def broken():
        raise RuntimeError("boom")

    scraper.on_authenticated = broken
    scraper._notify_authenticated()  # must not raise

    scraper.on_authenticated = None
    scraper._notify_authenticated()
