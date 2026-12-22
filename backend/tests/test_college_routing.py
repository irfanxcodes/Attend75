import asyncio
import json
import time
from types import SimpleNamespace
from unittest.mock import ANY

import pytest

from colleges import factory as factory_module
from colleges.contracts import CollegeUnavailableError, PortalFeatureNotSupportedError
from models.schemas import LoginRequest
from routers import auth as auth_router
from services import async_login_jobs as jobs_module
from services import auth_service
from services.session_store import SessionStore


def _wait_for(predicate, timeout=2.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if predicate():
            return True
        time.sleep(0.01)
    return predicate()


def test_factory_requires_flag_and_selects_only_the_requested_adapter(monkeypatch):
    created = []

    class FakeIcfai:
        def __init__(self, **kwargs):
            created.append(("icfai", kwargs))

    class FakeCmr:
        def __init__(self, **kwargs):
            created.append(("cmr", kwargs))

    monkeypatch.setattr(factory_module, "IcfaiPortalScraper", FakeIcfai)
    monkeypatch.setattr(factory_module, "CmrPortalScraper", FakeCmr)
    monkeypatch.delenv("CMR_ENABLED", raising=False)

    factory_module.create_portal_scraper(None, session="legacy-session")
    with pytest.raises(CollegeUnavailableError):
        factory_module.create_portal_scraper("cmr")

    monkeypatch.setenv("CMR_ENABLED", "true")
    factory_module.create_portal_scraper("cmr", session="cmr-session")

    assert created == [
        (
            "icfai",
            {"session": "legacy-session", "base_url": None, "db_session": None},
        ),
        (
            "cmr",
            {"session": "cmr-session", "base_url": None, "db_session": None},
        ),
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


def test_auth_service_routes_cmr_without_touching_icfai_tiers_or_registry(monkeypatch):
    monkeypatch.setenv("CMR_ENABLED", "true")
    factory_calls = []
    registry_calls = []
    cmr_registry_calls = []
    authenticated = []

    class FakeSession:
        def close(self):
            pass

    class FakeCmrScraper:
        def __init__(self):
            self.session = FakeSession()
            self.on_authenticated = None

        def login(self, roll_number, password):
            assert roll_number == "9000000000"
            assert password == "secret"
            if self.on_authenticated:
                self.on_authenticated()
            return {
                "college_id": "cmr",
                "student_name": "CMR Student",
                "student_roll_number": "24CMR0001",
                "attendance": [
                    {
                        "course_abbr": "DS",
                        "section": "Theory",
                        "attended": "8",
                        "sessions": "10",
                    }
                ],
                "semesters": [{"id": "semester-1", "label": "I Year I Semester"}],
                "selected_semester": "semester-1",
                "program_sn": "CSE-A",
                "program_full": "B.Tech CSE R22 [2024-2028]",
                "current_term": "III Year II Semester",
                "section": "CSE-A",
            }

    def fake_factory(college_id, **kwargs):
        factory_calls.append((college_id, kwargs))
        return FakeCmrScraper()

    class FakeDb:
        def close(self):
            pass

    class FakeSessionStore:
        def __init__(self):
            self.created_with = None

        def create(self, **kwargs):
            self.created_with = kwargs
            return SimpleNamespace(
                token="cmr-token",
                cached_subjects=[],
                cached_attendance_rows=[],
            )

        @staticmethod
        def expiry_payload(_record):
            return {
                "session_expires_at": "2030-01-01T00:00:00Z",
                "session_expires_in_seconds": 60,
            }

    import db.session as db_module
    import services.tier_selector as tier_module
    from colleges.cmr import student_service as cmr_student_service

    fake_store = FakeSessionStore()
    monkeypatch.setattr(auth_service, "create_portal_scraper", fake_factory)
    monkeypatch.setattr(auth_service, "session_store", fake_store)
    monkeypatch.setattr(db_module, "SessionLocal", lambda: FakeDb())
    monkeypatch.setattr(
        tier_module,
        "get_scraper_config",
        lambda: (_ for _ in ()).throw(AssertionError("ICFAI tier routing was called")),
    )
    monkeypatch.setattr(auth_service, "_prefetch_marks_after_login_enabled", lambda: False)
    monkeypatch.setattr(auth_service.credential_crypto_service, "encrypt", lambda value: f"encrypted:{value}")
    monkeypatch.setattr(auth_service, "register_student_login", lambda *args, **kwargs: registry_calls.append((args, kwargs)))
    monkeypatch.setattr(
        cmr_student_service,
        "register_student_login",
        lambda *args, **kwargs: cmr_registry_calls.append((args, kwargs)),
    )
    monkeypatch.setattr(auth_service, "observe_scrape", lambda **_kwargs: None)

    result = auth_service.login_user(
        "9000000000",
        "secret",
        on_authenticated=lambda: authenticated.append(True),
        college_id="cmr",
    )

    assert authenticated == [True]
    assert factory_calls == [
        (
            "cmr",
            {"session": None, "base_url": None, "db_session": ANY},
        )
    ]
    assert registry_calls == []
    assert cmr_registry_calls == [
        (
            ("24CMR0001",),
            {
                "display_name": "CMR Student",
                "program": "B.Tech CSE R22 [2024-2028]",
                "current_semester": "III Year II Semester",
                "section": "CSE-A",
                "attendance_percent": 80.0,
            },
        )
    ]
    assert fake_store.created_with["roll_number"] == "24CMR0001"
    assert fake_store.created_with["portal_login_id"] == "9000000000"
    assert fake_store.created_with["college_id"] == "cmr"
    assert fake_store.created_with["portal_login_id"] == "9000000000"
    assert fake_store.created_with["encrypted_portal_password"] == "encrypted:secret"
    assert result["token"] == "cmr-token"
    assert result["roll_number"] == "24CMR0001"
    assert result["college_id"] == "cmr"


def test_cmr_expired_portal_cookie_reauthenticates_with_process_local_encrypted_credential(monkeypatch):
    login_calls = []
    callback = object()

    class FakeScraper:
        on_authenticated = callback

        def login(self, roll_number, password):
            login_calls.append((roll_number, password, self.on_authenticated))
            return {"attendance": []}

    record = SimpleNamespace(
        college_id="cmr",
        roll_number="24CMR0001",
        portal_login_id="9000000000",
        encrypted_portal_password="ciphertext",
        scraper=FakeScraper(),
    )
    monkeypatch.setattr(
        auth_service.credential_crypto_service,
        "decrypt",
        lambda value: "secret" if value == "ciphertext" else None,
    )

    assert auth_service._try_refresh_portal_session(record) is True
    assert login_calls == [("9000000000", "secret", None)]
    assert record.scraper.on_authenticated is callback


def test_cmr_refresh_fails_closed_without_a_session_credential(monkeypatch):
    monkeypatch.setattr(
        auth_service,
        "SessionLocal",
        lambda: (_ for _ in ()).throw(AssertionError("CMR must not query ICFAI credentials")),
    )
    record = SimpleNamespace(
        college_id="cmr",
        roll_number="24CMR0001",
        portal_login_id="9000000000",
        encrypted_portal_password=None,
        scraper=SimpleNamespace(),
    )

    assert auth_service._try_refresh_portal_session(record) is False


def test_async_login_job_propagates_college_id(monkeypatch):
    monkeypatch.setenv("CMR_ENABLED", "true")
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
            college_id="cmr",
        )
        assert _wait_for(lambda: manager.result(job_id)["status"] == "success")
        assert captured == ["cmr"]
    finally:
        manager.shutdown()


def test_sessions_with_same_roll_are_isolated_by_college(monkeypatch):
    monkeypatch.setenv("SESSION_ACTIVE_DISPLAY_HOURS", "10")

    class FakeCookies:
        def clear(self):
            pass

    class FakePortalSession:
        def __init__(self):
            self.cookies = FakeCookies()

        def close(self):
            pass

    class FakeScraper:
        def __init__(self):
            self.session = FakePortalSession()

    store = SessionStore()
    first = store.create("SAME1", FakeScraper(), college_id="icfai")
    second = store.create("SAME1", FakeScraper(), college_id="cmr")

    sessions = store.active_sessions_list()

    assert {item["collegeId"] for item in sessions} == {"icfai", "cmr"}
    assert len(sessions) == 2
    assert store.get(first.token).college_id == "icfai"
    assert store.get(second.token).college_id == "cmr"


def test_unsupported_college_feature_is_a_controlled_non_retriable_error():
    error = PortalFeatureNotSupportedError("attendance_history")

    assert error.code == "FEATURE_NOT_SUPPORTED"
    assert error.http_status == 400
    assert error.retriable is False
