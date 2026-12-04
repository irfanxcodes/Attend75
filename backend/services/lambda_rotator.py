"""Thread-safe AWS Lambda endpoint selection and local invocation admission."""

from __future__ import annotations

import logging
import os
import threading
from datetime import datetime, timedelta, timezone
from typing import Optional

logger = logging.getLogger(__name__)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class LambdaRotator:
    """Rotate Lambda endpoints without claiming local counters are AWS billing data."""

    def __init__(self):
        endpoints_str = os.getenv("AWS_LAMBDA_ENDPOINTS", "")
        self._endpoints = [e.strip().rstrip("/") for e in endpoints_str.split(",") if e.strip()]
        self._rotate_every = max(int(os.getenv("AWS_LAMBDA_ROTATE_EVERY", "10")), 1)
        self._cooldown_seconds = max(int(os.getenv("AWS_LAMBDA_COOLDOWN_SECONDS", "3600")), 60)
        self._session_cooldown_seconds = max(int(os.getenv("AWS_LAMBDA_SESSION_COOLDOWN_SECONDS", "300")), 60)
        self._monthly_cap = max(int(os.getenv("AWS_LAMBDA_MONTHLY_CAP", "900000")), 1)

        now = _utcnow()
        self._lock = threading.RLock()
        self._current_index = 0
        self._usage_count = 0
        self._monthly_usage = 0
        self._current_period = (now.year, now.month)
        self._current_month = now.month  # compatibility for the existing admin response
        self._blocked_until: dict[int, datetime] = {}

        if self._endpoints:
            logger.info("[LambdaRotator] Initialized with %d endpoints", len(self._endpoints))
        else:
            logger.warning("[LambdaRotator] No Lambda endpoints configured")

    def _check_monthly_reset_locked(self) -> None:
        now = _utcnow()
        period = (now.year, now.month)
        if period != self._current_period:
            previous = self._monthly_usage
            self._monthly_usage = 0
            self._current_period = period
            self._current_month = now.month
            logger.info("[LambdaRotator] Local monthly counter reset from %d", previous)

    def _clear_expired_blocks_locked(self, now: datetime) -> None:
        for index, blocked_until in list(self._blocked_until.items()):
            if now >= blocked_until:
                self._blocked_until.pop(index, None)

    def _index_for_url_locked(self, url: str) -> int | None:
        normalized = (url or "").rstrip("/")
        for index, endpoint in enumerate(self._endpoints):
            if normalized == endpoint or normalized.startswith(endpoint + "/"):
                return index
        return None

    def matches(self, url: str) -> bool:
        with self._lock:
            return self._index_for_url_locked(url) is not None

    def get_lambda_url(self) -> Optional[str]:
        """Select an endpoint. Selection does not count as an invocation."""
        with self._lock:
            if not self._endpoints:
                return None
            self._check_monthly_reset_locked()
            if self._monthly_usage >= self._monthly_cap:
                return None
            now = _utcnow()
            self._clear_expired_blocks_locked(now)
            if self._usage_count >= self._rotate_every:
                self._usage_count = 0
                self._current_index = (self._current_index + 1) % len(self._endpoints)
            for _ in range(len(self._endpoints)):
                if self._current_index not in self._blocked_until:
                    self._usage_count += 1
                    return self._endpoints[self._current_index]
                self._current_index = (self._current_index + 1) % len(self._endpoints)
            return None

    def reserve_invocation(self, url: str) -> bool:
        """Record one local Lambda HTTP attempt if the process-local cap allows it."""
        with self._lock:
            if self._index_for_url_locked(url) is None:
                return True
            self._check_monthly_reset_locked()
            if self._monthly_usage >= self._monthly_cap:
                return False
            self._monthly_usage += 1
            return True

    def force_rotate(self, failed_url: str) -> None:
        with self._lock:
            index = self._index_for_url_locked(failed_url)
            if index is None or not self._endpoints:
                return
            self._usage_count = 0
            self._current_index = (index + 1) % len(self._endpoints)

    def mark_blocked(self, failed_url: str, *, is_session_issue: bool = False) -> None:
        """Block the endpoint identified by URL, never a mutable shared index."""
        with self._lock:
            index = self._index_for_url_locked(failed_url)
            if index is None:
                return
            cooldown = self._session_cooldown_seconds if is_session_issue else self._cooldown_seconds
            self._blocked_until[index] = _utcnow() + timedelta(seconds=cooldown)
            self._usage_count = 0
            self._current_index = (index + 1) % len(self._endpoints)

    def mark_current_blocked(self, is_session_issue: bool = False) -> None:
        """Compatibility wrapper for callers that do not yet retain the URL."""
        with self._lock:
            if not self._endpoints:
                return
            endpoint = self._endpoints[self._current_index]
        self.mark_blocked(endpoint, is_session_issue=is_session_issue)

    def clear_blocks(self) -> int:
        with self._lock:
            count = len(self._blocked_until)
            self._blocked_until.clear()
            self._current_index = 0
            self._usage_count = 0
            return count

    def block_all(self, seconds: int) -> int:
        with self._lock:
            until = _utcnow() + timedelta(seconds=max(1, seconds))
            for index in range(len(self._endpoints)):
                self._blocked_until[index] = until
            self._usage_count = 0
            return len(self._endpoints)

    def get_available_count(self) -> int:
        with self._lock:
            now = _utcnow()
            self._clear_expired_blocks_locked(now)
            return sum(1 for index in range(len(self._endpoints)) if index not in self._blocked_until)

    def get_usage_stats(self) -> dict:
        with self._lock:
            self._check_monthly_reset_locked()
            available = self.get_available_count()
            usage = self._monthly_usage
            return {
                # Compatibility keys used by the current admin UI.
                "monthly_usage": usage,
                "monthly_cap": self._monthly_cap,
                "current_month": self._current_month,
                "usage_percent": round((usage / self._monthly_cap) * 100, 2),
                "remaining": max(0, self._monthly_cap - usage),
                "available_endpoints": available,
                "total_endpoints": len(self._endpoints),
                # Honest accounting metadata.
                "local_attempted_invocations": usage,
                "local_monthly_cap": self._monthly_cap,
                "accounting_scope": "process_local",
                "resets_on_restart": True,
                "accounting_period": f"{self._current_period[0]:04d}-{self._current_period[1]:02d}",
            }

    def endpoint_snapshot(self) -> dict:
        with self._lock:
            self._clear_expired_blocks_locked(_utcnow())
            return {
                "endpoints": list(self._endpoints),
                "current_index": self._current_index,
                "blocked_until": dict(self._blocked_until),
            }

    def is_available(self) -> bool:
        with self._lock:
            if not self._endpoints:
                return False
            self._check_monthly_reset_locked()
            if self._monthly_usage >= self._monthly_cap:
                return False
        return self.get_available_count() > 0

    def any_available(self) -> bool:
        return self.is_available()


lambda_rotator = LambdaRotator()
