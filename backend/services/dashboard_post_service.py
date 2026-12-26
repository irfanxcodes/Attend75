"""Dashboard posts: students send club events and messages, an admin checks
them, and the approved one shows on every dashboard of that college (cards 2
and 3 of the contribution slot). See db/models/dashboard_post.py.

- One live post per kind and college. Approving a post takes down the one
  that was live, so "Remove" always brings back the invite card.
- A club event comes down by itself at its show_until time.
- Anonymous messages are saved without a name or roll number.
"""
import hashlib
import hmac
import logging
import os
import re
import secrets
from datetime import date, datetime, time as dt_time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_
from sqlalchemy.exc import SQLAlchemyError

from db.models.dashboard_post import DashboardPost
from db.session import SessionLocal
from services.arcade_ranking import clean_name
from services.college_scope import college_of, registry_model

logger = logging.getLogger(__name__)

IST = ZoneInfo("Asia/Kolkata")
KINDS = ("event", "message")
LIMITS = {"club": 60, "title": 80, "place": 60, "details": 300, "text": 280}
DAILY_LIMIT = 5  # posts a student can send in 24 hours
WAITING_LIMIT = 3  # posts a student can have waiting for the team at once
DAYS_AHEAD = 60  # how far ahead an event, and its show-until time, can be
PAST_LIMIT = 30
_TIME = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$")


class PostError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


# ── Time helpers (the database stores naive UTC, like the rest of the app) ───

def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _ist_today(now: datetime) -> date:
    return now.replace(tzinfo=timezone.utc).astimezone(IST).date()


def _iso(moment: datetime | None) -> str | None:
    if moment is None:
        return None
    return moment.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")


# ── Who sent it ──────────────────────────────────────────────────────────────

_FALLBACK_KEY = secrets.token_bytes(32)


def _author_key(college_id: str, roll: str) -> str:
    """A keyed hash of the student, used only to count their posts.

    The key comes from the server's secret, so the hash cannot be turned back
    into a roll number without it. Without a secret (local dev, tests) the key
    lasts until the process restarts.
    """
    secret = os.getenv("CREDENTIAL_ENCRYPTION_KEY", "").strip()
    key = hmac.new(secret.encode("utf-8"), b"attend75:dashboard-posts", hashlib.sha256).digest() if secret else _FALLBACK_KEY
    return hmac.new(key, f"{college_id}:{roll}".encode("utf-8"), hashlib.sha256).hexdigest()


def _identity(record) -> tuple[str, str]:
    college_id = college_of(getattr(record, "college_id", None))
    roll = str(getattr(record, "roll_number", "") or "").strip().upper()
    if not roll:
        raise PostError("SESSION_EXPIRED", "Your session has expired. Please log in again.", 401)
    return college_id, roll


def _author_name(db, college_id: str, roll: str, record) -> str:
    """The portal name saved at login, as the rest of the app shows it."""
    portal_name = None
    try:
        model = registry_model(college_id)
        row = db.query(model.display_name).filter(model.roll_number == roll).first()
        portal_name = row[0] if row else None
    except SQLAlchemyError:
        db.rollback()
        logger.warning("Dashboard post: could not read the student registry", exc_info=True)
    return clean_name(portal_name, roll) or clean_name(getattr(record, "user_name", None), roll) or "Student"


# ── Checking what the student sent ──────────────────────────────────────────

def _line(value, field: str, label: str, required: bool) -> str | None:
    text = " ".join(str(value or "").split())
    if required and not text:
        raise PostError("MISSING_FIELD", f"Add the {label}.", 422)
    if len(text) > LIMITS[field]:
        raise PostError("TOO_LONG", f"The {label} can be {LIMITS[field]} characters at most.", 422)
    return text or None


def _clock(value, label: str, required: bool) -> str | None:
    text = str(value or "").strip()
    if not text:
        if required:
            raise PostError("MISSING_FIELD", f"Add the {label}.", 422)
        return None
    if not _TIME.match(text):
        raise PostError("BAD_TIME", f"The {label} should look like 17:30.", 422)
    return text[:5]


def _event_fields(payload: dict, now: datetime) -> dict:
    club = _line(payload.get("club"), "club", "club name", True)
    title = _line(payload.get("title"), "title", "event name", True)
    try:
        event_date = date.fromisoformat(str(payload.get("date") or "").strip())
    except ValueError:
        raise PostError("BAD_DATE", "Pick the date of the event.", 422) from None
    today = _ist_today(now)
    last_day = today + timedelta(days=DAYS_AHEAD)
    if event_date < today:
        raise PostError("BAD_DATE", "The event date has already passed.", 422)
    if event_date > last_day:
        raise PostError("BAD_DATE", f"Events can be at most {DAYS_AHEAD} days away.", 422)
    start_time = _clock(payload.get("start_time"), "start time", True)
    end_time = _clock(payload.get("end_time"), "end time", False)
    if end_time and end_time <= start_time:
        raise PostError("BAD_TIME", "The end time should be after the start time.", 422)

    raw_until = str(payload.get("show_until") or "").strip()
    try:
        until = datetime.fromisoformat(raw_until.replace("Z", "+00:00"))
    except ValueError:
        raise PostError("BAD_SHOW_UNTIL", "Pick until when it should show.", 422) from None
    if until.tzinfo is None:
        until = until.replace(tzinfo=IST)
    show_until = until.astimezone(timezone.utc).replace(tzinfo=None)
    if show_until <= now + timedelta(minutes=5):
        raise PostError("BAD_SHOW_UNTIL", "The show-until time should be later than now.", 422)
    # Up to the end of the last day an event can be on, in India time.
    horizon = datetime.combine(last_day + timedelta(days=1), dt_time.min, tzinfo=IST)
    if show_until > horizon.astimezone(timezone.utc).replace(tzinfo=None):
        raise PostError("BAD_SHOW_UNTIL", f"It can show for at most {DAYS_AHEAD} days.", 422)

    return {
        "club": club,
        "title": title,
        "event_date": event_date,
        "start_time": start_time,
        "end_time": end_time,
        "place": _line(payload.get("place"), "place", "place", False),
        "details": _line(payload.get("details"), "details", "details", False),
        "show_until": show_until,
    }


def _message_fields(payload: dict) -> dict:
    return {"text": _line(payload.get("text"), "text", "message", True)}


# ── What each side sees ──────────────────────────────────────────────────────

def _shown_status(post: DashboardPost, now: datetime) -> str:
    """The saved status, except an event past its show-until time is "ended"
    (it was live) or "expired" (nobody approved it in time)."""
    over = post.show_until is not None and post.show_until <= now
    if over and post.status == "live":
        return "ended"
    if over and post.status == "pending":
        return "expired"
    return post.status


def _public(post: DashboardPost) -> dict:
    """What every student sees. Never the roll number; no name when anonymous."""
    if post.kind == "event":
        return {
            "id": post.id,
            "kind": "event",
            "club": post.club,
            "title": post.title,
            "date": post.event_date.isoformat() if post.event_date else None,
            "start_time": post.start_time,
            "end_time": post.end_time,
            "place": post.place,
            "details": post.details,
            "show_until": _iso(post.show_until),
        }
    return {
        "id": post.id,
        "kind": "message",
        "text": post.text,
        "anonymous": bool(post.anonymous),
        "name": None if post.anonymous else post.author_name,
        "posted_at": _iso(post.decided_at),
    }


def _admin(post: DashboardPost, now: datetime) -> dict:
    return {
        **_public(post),
        "status": _shown_status(post, now),
        "author_name": None if post.anonymous else post.author_name,
        "author_roll": None if post.anonymous else post.author_roll,
        "created_at": _iso(post.created_at),
        "decided_at": _iso(post.decided_at),
        "removed_at": _iso(post.removed_at),
    }


def _when_closed(item: dict) -> str:
    """When a past post came down, for sorting newest first."""
    if item["status"] == "removed":
        return item.get("removed_at") or ""
    if item["status"] == "rejected":
        return item.get("decided_at") or ""
    # An event that ended, or expired before anyone approved it. Messages have
    # no show_until, so they are never here.
    return item.get("show_until") or ""


def _is_showing(now: datetime):
    return or_(DashboardPost.show_until.is_(None), DashboardPost.show_until > now)


# ── Students ─────────────────────────────────────────────────────────────────

def create_post(record, payload: dict, now: datetime | None = None) -> dict:
    """Save a club event or a message. It waits for an admin before it shows."""
    now = now or utc_now()
    college_id, roll = _identity(record)
    kind = str(payload.get("kind") or "").strip().lower()
    if kind not in KINDS:
        raise PostError("BAD_KIND", "Choose a club event or a message.", 422)
    fields = _event_fields(payload, now) if kind == "event" else _message_fields(payload)
    anonymous = kind == "message" and bool(payload.get("anonymous"))
    author_key = _author_key(college_id, roll)

    with SessionLocal() as db:
        mine = db.query(func.count(DashboardPost.id)).filter(DashboardPost.author_key == author_key)
        if mine.filter(DashboardPost.created_at > now - timedelta(hours=24)).scalar() >= DAILY_LIMIT:
            raise PostError("DAILY_LIMIT", f"You have sent {DAILY_LIMIT} posts today. Try again tomorrow.", 429)
        # An event that expired before anyone checked it no longer counts as waiting.
        if mine.filter(DashboardPost.status == "pending").filter(_is_showing(now)).scalar() >= WAITING_LIMIT:
            raise PostError(
                "TOO_MANY_WAITING",
                f"You have {WAITING_LIMIT} posts waiting for the team. Send more once they are checked.",
                429,
            )
        post = DashboardPost(
            college_id=college_id,
            kind=kind,
            status="pending",
            anonymous=anonymous,
            author_name=None if anonymous else _author_name(db, college_id, roll, record),
            author_roll=None if anonymous else roll,
            author_key=author_key,
            created_at=now,
            **fields,
        )
        db.add(post)
        db.commit()
        return {"id": post.id, "status": post.status}


def live_posts(college_id, now: datetime | None = None) -> dict:
    """The approved club event and message for one college, or None for each."""
    now = now or utc_now()
    college_id = college_of(college_id)
    result = {"event": None, "message": None}
    with SessionLocal() as db:
        for kind in KINDS:
            post = (
                db.query(DashboardPost)
                .filter(DashboardPost.college_id == college_id, DashboardPost.kind == kind, DashboardPost.status == "live")
                .filter(_is_showing(now))
                .order_by(DashboardPost.decided_at.desc(), DashboardPost.id.desc())
                .first()
            )
            result[kind] = _public(post) if post else None
    return result


# ── Admin ────────────────────────────────────────────────────────────────────

def admin_posts(college_id, now: datetime | None = None) -> dict:
    """Posts waiting for a decision (oldest first), live now, and recent past."""
    now = now or utc_now()
    college_id = college_of(college_id)
    with SessionLocal() as db:
        board = db.query(DashboardPost).filter(DashboardPost.college_id == college_id)
        showing = board.filter(_is_showing(now))
        pending = showing.filter(DashboardPost.status == "pending").order_by(DashboardPost.created_at.asc(), DashboardPost.id.asc()).all()
        live = showing.filter(DashboardPost.status == "live").order_by(DashboardPost.decided_at.desc(), DashboardPost.id.desc()).all()
        # Events past their show-until time: ended (were live) or expired (never checked).
        over = (
            board.filter(DashboardPost.status.in_(("pending", "live")), DashboardPost.show_until.isnot(None), DashboardPost.show_until <= now)
            .order_by(DashboardPost.show_until.desc())
            .limit(PAST_LIMIT)
            .all()
        )
        closed = (
            board.filter(DashboardPost.status.in_(("rejected", "removed")))
            .order_by(func.coalesce(DashboardPost.removed_at, DashboardPost.decided_at, DashboardPost.created_at).desc())
            .limit(PAST_LIMIT)
            .all()
        )
        result = {
            "pending": [_admin(post, now) for post in pending],
            "live": [_admin(post, now) for post in live],
            "past": sorted((_admin(post, now) for post in over + closed), key=_when_closed, reverse=True)[:PAST_LIMIT],
        }
    result["counts"] = {"pending": len(result["pending"]), "live": len(result["live"])}
    return result


def decide(post_id: int, college_id, action: str, now: datetime | None = None) -> dict:
    """approve: show it (and take down the one shown now); reject; remove: take it down."""
    now = now or utc_now()
    college_id = college_of(college_id)
    with SessionLocal() as db:
        post = db.get(DashboardPost, post_id)
        if post is None or post.college_id != college_id:
            raise PostError("NOT_FOUND", "That post was not found.", 404)
        status = _shown_status(post, now)
        if action == "approve":
            if status == "expired":
                raise PostError("ALREADY_OVER", "Its show-until time has already passed.", 409)
            if status != "pending":
                raise PostError("NOT_WAITING", "Only a post that is waiting can be approved.", 409)
            shown_now = (
                db.query(DashboardPost)
                .filter(
                    DashboardPost.college_id == college_id,
                    DashboardPost.kind == post.kind,
                    DashboardPost.status == "live",
                    DashboardPost.id != post.id,
                )
                .filter(_is_showing(now))
                .all()
            )
            for other in shown_now:
                other.status = "removed"
                other.removed_at = now
            post.status = "live"
            post.decided_at = now
        elif action == "reject":
            if post.status != "pending":
                raise PostError("NOT_WAITING", "Only a post that is waiting can be rejected.", 409)
            post.status = "rejected"
            post.decided_at = now
        elif action == "remove":
            if post.status != "live":
                raise PostError("NOT_LIVE", "Only a live post can be removed.", 409)
            post.status = "removed"
            post.removed_at = now
        else:
            raise PostError("BAD_ACTION", "Unknown action.", 422)
        db.commit()
        return _admin(post, now)
