from __future__ import annotations

import asyncio
import json
import time

from fastapi import Request

from routers import auth as auth_router
from services import async_login_jobs as jobs_module


def _manager(monkeypatch):
    monkeypatch.setenv("LOGIN_MAX_WORKERS", "1")
    monkeypatch.setenv("LOGIN_MAX_PENDING", "1")
    return jobs_module.AsyncLoginJobManager()


def test_terminal_result_can_be_replayed(monkeypatch):
    manager = _manager(monkeypatch)
    try:
        now = time.time()
        job = jobs_module.LoginJob(
            job_id="job-1",
            created_at=now,
            updated_at=now,
            status="network_error",
            code="PORTAL_BLOCKED",
        )
        manager._jobs[job.job_id] = job

        assert manager.result(job.job_id) == {
            "status": "network_error",
            "code": "PORTAL_BLOCKED",
            "data": None,
        }
        assert manager.result(job.job_id)["code"] == "PORTAL_BLOCKED"
        assert job.job_id in manager._jobs
        assert job.delivered_at is not None
    finally:
        manager.shutdown()


def test_delivered_success_expiry_does_not_revoke_session(monkeypatch):
    manager = _manager(monkeypatch)
    revoked = []
    monkeypatch.setattr(jobs_module.session_store, "revoke", revoked.append)
    now = time.time()
    job = jobs_module.LoginJob(
        job_id="job-success",
        created_at=now,
        updated_at=now,
        status="success",
        data={"token": "session-token"},
    )
    manager._jobs[job.job_id] = job

    try:
        assert manager.result(job.job_id)["status"] == "success"
        with manager._lock:
            manager._cleanup_locked(now + manager.result_ttl + 1)
        assert revoked == []
        assert job.job_id not in manager._jobs
    finally:
        manager.shutdown()


def test_undelivered_success_expiry_revokes_session(monkeypatch):
    manager = _manager(monkeypatch)
    revoked = []
    monkeypatch.setattr(jobs_module.session_store, "revoke", revoked.append)
    now = time.time()
    job = jobs_module.LoginJob(
        job_id="job-abandoned",
        created_at=now,
        updated_at=now,
        status="success",
        data={"token": "abandoned-token"},
    )
    manager._jobs[job.job_id] = job

    try:
        with manager._lock:
            manager._cleanup_locked(now + manager.result_ttl + 1)
        assert revoked == ["abandoned-token"]
    finally:
        manager.shutdown()


def test_rate_limit_uses_cloudflare_visitor_ip():
    request = Request({
        "type": "http",
        "headers": [(b"cf-connecting-ip", b"203.0.113.25")],
        "client": ("172.68.0.1", 0),
    })
    assert auth_router._client_rate_key(request) == "203.0.113.25"


def test_rate_limit_rejects_invalid_forwarded_ip():
    request = Request({
        "type": "http",
        "headers": [(b"cf-connecting-ip", b"not-an-ip")],
        "client": ("172.68.0.1", 0),
    })
    assert auth_router._client_rate_key(request) == "172.68.0.1"


def test_polling_network_error_uses_http_200_envelope(monkeypatch):
    monkeypatch.setattr(
        auth_router.async_login_jobs,
        "result",
        lambda _job_id: {"status": "network_error", "code": "PORTAL_BLOCKED", "data": None},
    )

    response = asyncio.run(auth_router.login_result("job-1"))
    payload = json.loads(response.body)

    assert response.status_code == 200
    assert payload["status"] == "error"
    assert payload["error_code"] == "PORTAL_BLOCKED"
