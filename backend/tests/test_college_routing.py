import asyncio
import json
import time
from types import SimpleNamespace


from colleges import factory as factory_module
from colleges.contracts import PortalFeatureNotSupportedError
from models.schemas import LoginRequest
from routers import auth as auth_router
from services import async_login_jobs as jobs_module
from services import auth_service


def _wait_for(predicate, timeout=2.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if predicate():
            return True
        time.sleep(0.01)
    return predicate()


def test_factory_builds_the_icfai_adapter(monkeypatch):
    created = []

    class FakeIcfai:
        def __init__(self, **kwargs):
            created.append(("icfai", kwargs))

    monkeypatch.setattr(factory_module, "IcfaiPortalScraper", FakeIcfai)

    factory_module.create_portal_scraper(None, session="legacy-session")
    factory_module.create_portal_scraper("icfai", session="explicit-session")

    assert created == [
        ("icfai", {"session": "legacy-session", "base_url": None, "db_session": None}),
        ("icfai", {"session": "explicit-session", "base_url": None, "db_session": None}),
    ]


def test_legacy_login_route_defaults_to_icfai_without_frontend_changes(monkeypatch):
    captured = {}

    class FakeJobs:
        def start(self, *args, **kwargs):
            captured["args"] = args
            captured["kwargs"] = kwargs
            return "job-1"

    monkeypatch.setattr(auth_router, "async_login_jobs", FakeJobs())
    payload = LoginRequest.model_validate(
        {"roll_number": "ROLL1", "password": "secret"}
    )
    request = SimpleNamespace(headers={}, client=SimpleNamespace(host="127.0.0.1"))

    response = asyncio.run(auth_router.login_start(payload, request))

    assert response.status_code == 202
    assert json.loads(response.body) == {"status": "pending", "job_id": "job-1"}
    assert captured["args"] == ("ROLL1", "secret", "", "127.0.0.1")
    assert captured["kwargs"] == {"college_id": "icfai", "keep_signed_in": False}


def test_async_login_job_propagates_college_id(monkeypatch):
    monkeypatch.setenv("LOGIN_MAX_WORKERS", "1")
    monkeypatch.setenv("LOGIN_MAX_PENDING", "2")
    monkeypatch.setenv("LOGIN_CLIENT_RATE_LIMIT", "20")
    monkeypatch.setenv("LOGIN_ROLL_RATE_LIMIT", "20")
    captured = []

    def fake_login(_roll, _password, _ua, **kwargs):
        captured.append(kwargs.get("college_id"))
        return {"token": "token"}

    monkeypatch.setattr(jobs_module, "login_user", fake_login)
    manager = jobs_module.AsyncLoginJobManager()
    try:
        job_id = manager.start(
            "9000000000",
            "secret",
            "ua",
            "client",
            college_id="icfai",
        )
        assert _wait_for(lambda: manager.result(job_id)["status"] == "success")
        assert captured == ["icfai"]
    finally:
        manager.shutdown()


def test_unsupported_college_feature_is_a_controlled_non_retriable_error():
    error = PortalFeatureNotSupportedError("attendance_history")

    assert error.code == "FEATURE_NOT_SUPPORTED"
    assert error.http_status == 400
    assert error.retriable is False
