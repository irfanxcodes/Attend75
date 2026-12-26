"""Whether each college portal can be reached, learned from real portal traffic.

When a request to the portal fails because the portal can't be reached at all
(the connection times out or is refused, the same thing a browser shows as
"This site can't be reached"), the portal is marked down for a short hold.
During the hold, the startup session check answers at once instead of
spending most of a minute on retries, and the app tells the student the
portal is down. Any successful portal request marks it up again.

A slow portal is not "down": read timeouts and HTTP errors keep the normal
retry path. Only the ICFAI scraper produces the codes below today, so CMR
behaviour is unchanged.
"""

from __future__ import annotations

import os
import threading
import time
from datetime import datetime, timezone

# Suffixes of PortalNetworkError codes that mean "could not connect at all".
_UNREACHABLE_SUFFIXES = ("_PORTAL_DOWN", "_PORTAL_OFFLINE")

_lock = threading.Lock()
_state: dict[str, dict[str, float]] = {}


def _hold_seconds() -> float:
    try:
        return max(float(os.getenv("PORTAL_DOWN_HOLD_SECONDS", "45")), 0.0)
    except ValueError:
        return 45.0


def is_unreachable_error(exc: BaseException | None) -> bool:
    code = str(getattr(exc, "code", "") or "").strip().upper()
    return code.endswith(_UNREACHABLE_SUFFIXES)


def record_unreachable(college_id: str | None, now: float | None = None) -> None:
    if not college_id:
        return
    with _lock:
        entry = _state.setdefault(college_id, {})
        entry["down_at"] = time.time() if now is None else now


def record_ok(college_id: str | None, now: float | None = None) -> None:
    if not college_id:
        return
    with _lock:
        entry = _state.setdefault(college_id, {})
        entry.pop("down_at", None)
        entry["ok_at"] = time.time() if now is None else now


def is_down(college_id: str | None, now: float | None = None) -> bool:
    if not college_id:
        return False
    current = time.time() if now is None else now
    with _lock:
        down_at = _state.get(college_id, {}).get("down_at")
    return down_at is not None and current - down_at < _hold_seconds()


def status(college_id: str | None, now: float | None = None) -> dict:
    """{"portal_status": "down" | "up" | "unknown", "checked_at": ISO time or None}."""
    current = time.time() if now is None else now
    with _lock:
        entry = dict(_state.get(college_id or "", {}))
    if is_down(college_id, current):
        return {"portal_status": "down", "checked_at": _iso(entry["down_at"])}
    ok_at = entry.get("ok_at")
    # A success counts as "up" for a few minutes; after that nobody knows.
    if ok_at is not None and current - ok_at < 300:
        return {"portal_status": "up", "checked_at": _iso(ok_at)}
    return {"portal_status": "unknown", "checked_at": None}


def reset() -> None:
    """Forget everything (tests)."""
    with _lock:
        _state.clear()


def _iso(value: float) -> str:
    return datetime.fromtimestamp(value, tz=timezone.utc).isoformat()
