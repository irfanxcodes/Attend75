"""Bounded, process-local async login job manager.

The production deployment intentionally uses one Uvicorn worker. Jobs and live
portal sessions cannot be shared across workers because they own requests.Session
objects. This manager bounds that process-local work and expires abandoned jobs.
"""

from __future__ import annotations

import os
import threading
import time
import uuid
from collections import defaultdict, deque
from concurrent.futures import CancelledError, Future, ThreadPoolExecutor
from dataclasses import dataclass, field

from colleges.contracts import PortalAuthenticationError, PortalNetworkError
from colleges.registry import resolve_login_college_id
from services.auth_service import login_user
from services.session_store import session_store


@dataclass
class LoginJob:
    job_id: str
    created_at: float
    updated_at: float
    cancel_event: threading.Event = field(default_factory=threading.Event)
    status: str = "pending"
    # "authenticated" once the portal accepted the credentials (attendance still loading)
    stage: str | None = None
    code: str | None = None
    data: dict | None = None
    future: Future | None = None
    delivered_at: float | None = None


class LoginAdmissionError(Exception):
    def __init__(self, code: str, status_code: int, retry_after: int):
        super().__init__(code)
        self.code = code
        self.status_code = status_code
        self.retry_after = retry_after


class AsyncLoginJobManager:
    def __init__(self) -> None:
        self.max_workers = max(1, int(os.getenv("LOGIN_MAX_WORKERS", "4")))
        self.max_pending = max(self.max_workers, int(os.getenv("LOGIN_MAX_PENDING", "16")))
        self.pending_ttl = max(60, int(os.getenv("LOGIN_PENDING_TTL_SECONDS", "300")))
        self.result_ttl = max(10, int(os.getenv("LOGIN_RESULT_TTL_SECONDS", "60")))
        self.client_limit = max(1, int(os.getenv("LOGIN_CLIENT_RATE_LIMIT", "20")))
        self.roll_limit = max(1, int(os.getenv("LOGIN_ROLL_RATE_LIMIT", "5")))
        self.rate_window = max(10, int(os.getenv("LOGIN_RATE_WINDOW_SECONDS", "60")))

        self._lock = threading.RLock()
        self._capacity = threading.BoundedSemaphore(self.max_pending)
        self._executor = ThreadPoolExecutor(max_workers=self.max_workers, thread_name_prefix="portal-login")
        self._jobs: dict[str, LoginJob] = {}
        self._client_starts: dict[str, deque[float]] = defaultdict(deque)
        self._roll_starts: dict[str, deque[float]] = defaultdict(deque)
        self._shutdown = False

    def _prune_rate_bucket(self, bucket: deque[float], now: float) -> None:
        cutoff = now - self.rate_window
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def _enforce_rate_limits(self, client_key: str, roll_number: str, now: float) -> None:
        client_bucket = self._client_starts[client_key]
        roll_bucket = self._roll_starts[roll_number]
        self._prune_rate_bucket(client_bucket, now)
        self._prune_rate_bucket(roll_bucket, now)
        if len(client_bucket) >= self.client_limit or len(roll_bucket) >= self.roll_limit:
            raise LoginAdmissionError("RATE_LIMITED", 429, self.rate_window)
        client_bucket.append(now)
        roll_bucket.append(now)

    def start(
        self,
        roll_number: str,
        password: str,
        user_agent: str,
        client_key: str,
        college_id: str | None = None,
        keep_signed_in: bool = False,
    ) -> str:
        now = time.time()
        normalized_roll = (roll_number or "").strip().upper()
        normalized_college = resolve_login_college_id(college_id)
        rate_limit_identity = f"{normalized_college}:{normalized_roll}"
        with self._lock:
            if self._shutdown:
                raise LoginAdmissionError("LOGIN_UNAVAILABLE", 503, 5)
            self._cleanup_locked(now)
            if not self._capacity.acquire(blocking=False):
                raise LoginAdmissionError("LOGIN_QUEUE_FULL", 503, 5)
            try:
                self._enforce_rate_limits(client_key or "unknown", rate_limit_identity, now)
            except Exception:
                self._capacity.release()
                raise
            job_id = str(uuid.uuid4())
            job = LoginJob(job_id=job_id, created_at=now, updated_at=now)
            self._jobs[job_id] = job
            try:
                job.future = self._executor.submit(
                    self._run_job,
                    job,
                    normalized_roll,
                    password,
                    user_agent,
                    normalized_college,
                    bool(keep_signed_in),
                )
                job.future.add_done_callback(self._release_cancelled_slot)
            except Exception:
                self._jobs.pop(job_id, None)
                self._capacity.release()
                raise
            return job_id

    def _release_cancelled_slot(self, future: Future) -> None:
        # A queued future that is cancelled never enters _run_job's finally block.
        if future.cancelled():
            self._capacity.release()

    def _run_job(
        self,
        job: LoginJob,
        roll_number: str,
        password: str,
        user_agent: str,
        college_id: str,
        keep_signed_in: bool = False,
    ) -> None:
        try:
            if job.cancel_event.is_set():
                raise CancelledError()
            data = login_user(
                roll_number,
                password,
                user_agent,
                college_id=college_id,
                keep_signed_in=keep_signed_in,
                cancel_event=job.cancel_event,
                on_authenticated=lambda: self._set_stage(job, "authenticated"),
            )
            if job.cancel_event.is_set():
                token = str((data or {}).get("token") or "")
                if token:
                    session_store.revoke(token)
                raise CancelledError()
            self._complete(job, "success", data=data)
        except CancelledError:
            self._complete(job, "cancelled", code="LOGIN_CANCELLED")
        except PortalAuthenticationError as exc:
            self._complete(job, "auth_error", code=getattr(exc, "code", "LOGIN_FAILED"))
        except PortalNetworkError as exc:
            self._complete(job, "network_error", code=getattr(exc, "code", "PORTAL_UNREACHABLE"))
        except Exception:
            self._complete(job, "internal_error", code="INTERNAL_ERROR")
        finally:
            self._capacity.release()

    def _set_stage(self, job: LoginJob, stage: str) -> None:
        with self._lock:
            if self._jobs.get(job.job_id) is job and job.status == "pending":
                job.stage = stage
                job.updated_at = time.time()

    def _complete(self, job: LoginJob, status: str, *, code: str | None = None, data: dict | None = None) -> None:
        with self._lock:
            current = self._jobs.get(job.job_id)
            if current is not job:
                token = str((data or {}).get("token") or "")
                if token:
                    session_store.revoke(token)
                return
            job.status = status
            job.code = code
            job.data = data
            job.updated_at = time.time()

    def result(self, job_id: str) -> dict | None:
        """Return a replayable job result until its terminal-result TTL expires."""
        with self._lock:
            self._cleanup_locked(time.time())
            job = self._jobs.get(job_id)
            if job is None:
                return None
            if job.status != "pending" and job.delivered_at is None:
                job.delivered_at = time.time()
            result = {"status": job.status, "code": job.code, "data": job.data}
            if job.stage is not None:
                result["stage"] = job.stage
            return result

    def cancel(self, job_id: str) -> bool:
        with self._lock:
            job = self._jobs.pop(job_id, None)
            if job is None:
                return False
            job.cancel_event.set()
            if job.future is not None:
                job.future.cancel()
            token = str((job.data or {}).get("token") or "")
        if token:
            session_store.revoke(token)
        return True

    def cleanup(self) -> None:
        with self._lock:
            self._cleanup_locked(time.time())

    def _cleanup_locked(self, now: float) -> None:
        for buckets in (self._client_starts, self._roll_starts):
            for key, bucket in list(buckets.items()):
                self._prune_rate_bucket(bucket, now)
                if not bucket:
                    buckets.pop(key, None)

        stale: list[LoginJob] = []
        for job in list(self._jobs.values()):
            age = now - (job.created_at if job.status == "pending" else job.updated_at)
            ttl = self.pending_ttl if job.status == "pending" else self.result_ttl
            if age > ttl:
                self._jobs.pop(job.job_id, None)
                job.cancel_event.set()
                if job.future is not None:
                    job.future.cancel()
                stale.append(job)
        for job in stale:
            token = str((job.data or {}).get("token") or "")
            if token and job.status == "success" and job.delivered_at is None:
                session_store.revoke(token)

    def shutdown(self) -> None:
        with self._lock:
            self._shutdown = True
            jobs = list(self._jobs.values())
            self._jobs.clear()
            for job in jobs:
                job.cancel_event.set()
                if job.future is not None:
                    job.future.cancel()
                token = str((job.data or {}).get("token") or "")
                # Only sessions the app never received. A delivered login is
                # the student's live session (saved, so it survives the restart).
                if token and job.delivered_at is None:
                    session_store.revoke(token)
        self._executor.shutdown(wait=False, cancel_futures=True)


async_login_jobs = AsyncLoginJobManager()
