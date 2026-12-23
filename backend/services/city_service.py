"""City Clash: check in at real Hyderabad spots and rule them by visiting most.

Rules
- One counted visit per spot per student per game day (5 AM to 5 AM IST).
- The student with the most counted visits rules a spot. A tie keeps the
  current ruler, so a challenger needs one visit more to take over.
- Ownership is permanent: no expiry and no seasonal resets.

Privacy
- Raw GPS coordinates are checked in memory and then discarded.
- Other students only see an explorer alias and a college, never real names,
  roll numbers or visit times.
- Other students' visits appear on the map after a short delay (default 5 minutes),
  so it can never reveal where somebody is right now. Leaderboards use live
  aggregate totals, which contain no coordinates or visit times. A student always
  sees their own visits immediately.
"""
from __future__ import annotations

import hashlib
import logging
import os
import re
import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError

from db.models.city import CityPlayer, CityQuestClaim, CityVisit
from db.session import SessionLocal
from services.city_places import CATEGORIES, PLACES, PLACES_BY_ID, Place, haversine_m

logger = logging.getLogger(__name__)

IST = ZoneInfo("Asia/Kolkata")
DAY_START_HOUR = 5          # A game day runs 5 AM to 5 AM IST.
PAUSE_START_HOUR = 1        # Check-ins pause 1 AM to 5 AM IST for safety.
PAUSE_END_HOUR = 5

MAX_ACCURACY_M = 250        # Weaker fixes than this are refused.
ACCURACY_SLACK_CAP_M = 75   # At most this much GPS error is forgiven.
COOLDOWN = timedelta(minutes=3)
HOURLY_CAP = 8
MAX_SPEED_KMH = 150
MIN_TRAVEL_CHECK_M = 3000
ATTEMPTS_PER_HOUR = 40
FIRST_VISIT_XP = 40
ALIAS_RENAME_COOLDOWN = timedelta(hours=24)
TOP_CHALLENGERS = 5
LEADERBOARD_SIZE = 25

COLLEGE_LABELS = {"icfai": "IBS / ICFAI", "cmr": "CMR"}

LEVEL_TITLES = (
    (16, "Nawab of the City"),
    (12, "Hyderabad Insider"),
    (8, "City Roamer"),
    (5, "Chai Connoisseur"),
    (3, "Street Scout"),
    (1, "Rookie Explorer"),
)


def public_delay() -> timedelta:
    """How long other students' map visits stay hidden (5 seconds by default)."""
    try:
        if "CITY_PUBLIC_DELAY_SECONDS" in os.environ:
            return timedelta(seconds=max(0, int(os.environ["CITY_PUBLIC_DELAY_SECONDS"])))
        # Older deployments may still use the minutes setting.
        if "CITY_PUBLIC_DELAY_MINUTES" in os.environ:
            return timedelta(minutes=max(0, int(os.environ["CITY_PUBLIC_DELAY_MINUTES"])))
    except ValueError:
        pass
    return timedelta(seconds=5)


def is_enabled() -> bool:
    return os.getenv("CITY_CLASH_ENABLED", "true").strip().lower() not in {"0", "false", "no", "off"}


class CityError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


# ── Time helpers (database stores naive UTC, like the rest of the app) ───────

def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _ist(now: datetime) -> datetime:
    return now.replace(tzinfo=timezone.utc).astimezone(IST)


def _to_utc_naive(moment: datetime) -> datetime:
    return moment.astimezone(timezone.utc).replace(tzinfo=None)


def _iso(moment: datetime | None) -> str | None:
    if moment is None:
        return None
    return moment.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")


def game_day(now: datetime) -> date:
    return (_ist(now) - timedelta(hours=DAY_START_HOUR)).date()


def next_day_start(now: datetime) -> datetime:
    local = _ist(now)
    start = local.replace(hour=DAY_START_HOUR, minute=0, second=0, microsecond=0)
    if local >= start:
        start += timedelta(days=1)
    return _to_utc_naive(start)


def is_paused(now: datetime) -> bool:
    return PAUSE_START_HOUR <= _ist(now).hour < PAUSE_END_HOUR


def pause_ends_at(now: datetime) -> datetime:
    local = _ist(now)
    return _to_utc_naive(local.replace(hour=PAUSE_END_HOUR, minute=0, second=0, microsecond=0))


# ── Levels ───────────────────────────────────────────────────────────────────

def level_for_xp(xp: int) -> dict:
    level = 1
    while xp >= 50 * level * (level + 1):
        level += 1
    title = next(name for minimum, name in LEVEL_TITLES if level >= minimum)
    return {
        "level": level,
        "level_title": title,
        "level_floor_xp": 50 * (level - 1) * level,
        "next_level_xp": 50 * level * (level + 1),
    }


# ── Aliases ──────────────────────────────────────────────────────────────────

_ALIAS_SHAPE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._-]{1,16}[A-Za-z0-9]$")
_RESERVED = ("admin", "attend75", "official", "moderator", "support", "irfan")
_BLOCKED_PARTS = (
    "fuck", "shit", "bitch", "bastard", "pussy", "cunt", "slut", "whore", "nigg", "rape",
    "porn", "boob", "penis", "vagina", "dick", "chutiya", "chutia", "bhenchod", "behenchod",
    "madarchod", "maderchod", "gandu", "gaandu", "randi", "harami", "lanja", "dengu",
    "kojja", "modda", "pooku", "lund",
)
_BLOCKED_WORDS = {"bc", "mc", "bsdk", "sex", "puku", "kutta", "kutti", "saala", "sala"}


def alias_key(alias: str) -> str:
    return re.sub(r"[^a-z0-9]", "", alias.lower())


def clean_alias(raw: str) -> str:
    alias = re.sub(r"\s+", " ", str(raw or "")).strip()
    if not _ALIAS_SHAPE.match(alias):
        raise CityError("INVALID_ALIAS", "Use 3–18 letters or numbers. Spaces, dots, dashes and underscores are fine in the middle.")
    if not re.search(r"[A-Za-z]", alias):
        raise CityError("INVALID_ALIAS", "Add at least one letter to your explorer name.")
    if sum(ch.isdigit() for ch in alias) >= 5:
        raise CityError("INVALID_ALIAS", "Keep it a nickname. Long numbers look like roll numbers or phone numbers.")
    key = alias_key(alias)
    words = set(re.split(r"[^a-z0-9]+", alias.lower()))
    if any(word in key for word in _RESERVED) or any(part in key for part in _BLOCKED_PARTS) or words & _BLOCKED_WORDS:
        raise CityError("INVALID_ALIAS", "Pick a different explorer name.")
    return alias


# ── In-memory attempt limiter (single-process API) ───────────────────────────

_attempts: dict[int, deque] = defaultdict(deque)
_attempts_lock = threading.Lock()


def _allow_attempt(player_id: int) -> bool:
    now = time.monotonic()
    with _attempts_lock:
        bucket = _attempts[player_id]
        while bucket and now - bucket[0] > 3600:
            bucket.popleft()
        if len(bucket) >= ATTEMPTS_PER_HOUR:
            return False
        bucket.append(now)
        return True


def reset_attempts() -> None:
    with _attempts_lock:
        _attempts.clear()


# ── Standings ────────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Standing:
    player_id: int
    visits: int
    last_at: datetime


def _visible(model, viewer_id: int | None, cutoff: datetime, time_column):
    if viewer_id is None:
        return time_column <= cutoff
    return or_(time_column <= cutoff, model.player_id == viewer_id)


def _standings(db, viewer_id: int | None, cutoff: datetime, place_id: str | None = None) -> dict[str, list[Standing]]:
    query = db.query(
        CityVisit.place_id,
        CityVisit.player_id,
        func.count(CityVisit.id),
        func.max(CityVisit.visited_at),
    ).filter(_visible(CityVisit, viewer_id, cutoff, CityVisit.visited_at))
    if place_id is not None:
        query = query.filter(CityVisit.place_id == place_id)
    grouped: dict[str, list[Standing]] = defaultdict(list)
    for pid, player_id, visits, last_at in query.group_by(CityVisit.place_id, CityVisit.player_id).all():
        grouped[pid].append(Standing(int(player_id), int(visits), last_at))
    for entries in grouped.values():
        # Most visits first; on a tie, whoever reached that count first keeps it.
        entries.sort(key=lambda s: (-s.visits, s.last_at, s.player_id))
    return grouped


def _xp_by_player(db, viewer_id: int | None, cutoff: datetime) -> dict[int, int]:
    totals: dict[int, int] = defaultdict(int)
    visit_rows = (
        db.query(CityVisit.player_id, func.coalesce(func.sum(CityVisit.xp), 0))
        .filter(_visible(CityVisit, viewer_id, cutoff, CityVisit.visited_at))
        .group_by(CityVisit.player_id)
        .all()
    )
    for player_id, xp in visit_rows:
        totals[int(player_id)] += int(xp or 0)
    quest_rows = (
        db.query(CityQuestClaim.player_id, func.coalesce(func.sum(CityQuestClaim.xp), 0))
        .filter(_visible(CityQuestClaim, viewer_id, cutoff, CityQuestClaim.claimed_at))
        .group_by(CityQuestClaim.player_id)
        .all()
    )
    for player_id, xp in quest_rows:
        totals[int(player_id)] += int(xp or 0)
    return totals


def _public_player(player: CityPlayer | None, viewer_id: int | None, visits: int | None = None) -> dict | None:
    if player is None:
        return None
    payload = {
        "alias": player.alias,
        "college_id": player.college_id,
        "is_me": player.id == viewer_id,
    }
    if visits is not None:
        payload["visits"] = visits
    return payload


def _place_meta(place: Place) -> dict:
    return {
        "id": place.id,
        "name": place.name,
        "area": place.area,
        "category": place.category,
        "emoji": place.emoji,
        "rarity": place.rarity,
        "xp": place.visit_xp,
        "lat": place.lat,
        "lng": place.lng,
        "radius_m": place.radius_m,
        "blurb": place.blurb,
        "includes": list(place.includes),
        "distance_from_campus_km": round(place.distance_from_campus_km, 1),
    }


# ── Daily quests ─────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Quest:
    id: str
    title: str
    detail: str
    xp: int
    goal: int = 1


QUESTS: dict[str, Quest] = {
    "anywhere": Quest("anywhere", "Check in anywhere", "Any spot on the map counts.", 20),
    "new_spot": Quest("new_spot", "New ground", "Check in somewhere you've never been.", 50),
    "cafe": Quest("cafe", "Café hop", "Check in at any café.", 30),
    "food": Quest("food", "Food trail", "Check in at any food spot.", 30),
    "double": Quest("double", "Double stop", "Check in at 2 different spots today.", 40, goal=2),
    "sights": Quest("sights", "Sightseer", "Visit a heritage site, lake or park.", 30),
    "far": Quest("far", "Go further", "Check in at a rare, epic or legendary spot.", 40),
}
_ROTATING = ("new_spot", "cafe", "food", "double", "sights", "far")


def quests_for(day: date, player_id: int | None) -> list[Quest]:
    seed = int(hashlib.sha256(f"{day.isoformat()}:{player_id or 0}".encode()).hexdigest(), 16)
    pool = list(_ROTATING)
    picks = []
    for _ in range(2):
        picks.append(pool.pop(seed % len(pool)))
        seed //= 7
    return [QUESTS["anywhere"], *(QUESTS[qid] for qid in picks)]


def _quest_progress(quest: Quest, today_visits: list[CityVisit]) -> int:
    places = [PLACES_BY_ID.get(v.place_id) for v in today_visits]
    places = [p for p in places if p is not None]
    if quest.id == "anywhere":
        return min(len(today_visits), 1)
    if quest.id == "new_spot":
        return 1 if any(v.first_visit for v in today_visits) else 0
    if quest.id == "cafe":
        return 1 if any(p.category == "cafe" for p in places) else 0
    if quest.id == "food":
        return 1 if any(p.category == "food" for p in places) else 0
    if quest.id == "double":
        return min(len({v.place_id for v in today_visits}), 2)
    if quest.id == "sights":
        return 1 if any(p.category in {"heritage", "nature"} for p in places) else 0
    if quest.id == "far":
        return 1 if any(p.rarity != "common" for p in places) else 0
    return 0


# ── Player helpers ───────────────────────────────────────────────────────────

def _identity(record) -> tuple[str, str]:
    college_id = str(getattr(record, "college_id", "icfai") or "icfai").strip().lower()
    roll = str(getattr(record, "roll_number", "") or "").strip().upper()
    if not roll:
        raise CityError("SESSION_EXPIRED", "Your session has expired. Please log in again.", 401)
    return college_id, roll


def _find_player(db, college_id: str, roll: str) -> CityPlayer | None:
    return (
        db.query(CityPlayer)
        .filter(CityPlayer.college_id == college_id, CityPlayer.roll_number == roll)
        .first()
    )


# ── Public API ───────────────────────────────────────────────────────────────

def set_alias(record, raw_alias: str, now: datetime | None = None) -> dict:
    now = now or utc_now()
    alias = clean_alias(raw_alias)
    key = alias_key(alias)
    college_id, roll = _identity(record)
    with SessionLocal() as db:
        player = _find_player(db, college_id, roll)
        taken = db.query(CityPlayer.id).filter(CityPlayer.alias_key == key).first()
        if taken and (player is None or taken[0] != player.id):
            raise CityError("ALIAS_TAKEN", "Another explorer already uses that name.", 409)
        if player is None:
            player = CityPlayer(
                college_id=college_id,
                roll_number=roll,
                alias=alias,
                alias_key=key,
                seen_ruled=[],
                created_at=now,
            )
            db.add(player)
        elif player.alias != alias:
            if player.alias_changed_at and now - player.alias_changed_at < ALIAS_RENAME_COOLDOWN:
                ready_at = player.alias_changed_at + ALIAS_RENAME_COOLDOWN
                raise CityError("ALIAS_LOCKED", f"You can rename again after {_ist(ready_at).strftime('%-d %b, %-I:%M %p')}.", 429)
            player.alias = alias
            player.alias_key = key
            player.alias_changed_at = now
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise CityError("ALIAS_TAKEN", "Another explorer already uses that name.", 409) from None
        return {"alias": player.alias}


def get_state(record, now: datetime | None = None) -> dict:
    now = now or utc_now()
    cutoff = now - public_delay()
    college_id, roll = _identity(record)
    today = game_day(now)
    with SessionLocal() as db:
        me = _find_player(db, college_id, roll)
        viewer_id = me.id if me else None
        standings = _standings(db, viewer_id, cutoff)
        # The leaderboard is aggregate, so it can be live without revealing where
        # anybody is right now. Map pins and lost-spot alerts keep the delay.
        live_standings = _standings(db, None, now)
        live_xp_totals = _xp_by_player(db, None, now)
        player_ids = (
            {s.player_id for entries in live_standings.values() for s in entries}
            | set(live_xp_totals)
        )
        if viewer_id:
            player_ids.add(viewer_id)
        players = {
            p.id: p
            for p in (db.query(CityPlayer).filter(CityPlayer.id.in_(player_ids)).all() if player_ids else [])
        }

        my_visits: list[CityVisit] = []
        today_claims: set[str] = set()
        if me:
            my_visits = db.query(CityVisit).filter(CityVisit.player_id == me.id).all()
            today_claims = {
                row[0]
                for row in db.query(CityQuestClaim.quest_id)
                .filter(CityQuestClaim.player_id == me.id, CityQuestClaim.game_day == today)
                .all()
            }

        mine_by_place: dict[str, list[CityVisit]] = defaultdict(list)
        for visit in my_visits:
            mine_by_place[visit.place_id].append(visit)

        ruled_by: dict[int, int] = defaultdict(int)
        college_ruled: dict[str, int] = defaultdict(int)
        places_payload = []
        my_ruled: list[str] = []
        for place in PLACES:
            entries = standings.get(place.id, [])
            ruler = entries[0] if entries else None
            if ruler and ruler.player_id == viewer_id:
                my_ruled.append(place.id)
            visits_here = mine_by_place.get(place.id, [])
            my_rank = next((index + 1 for index, s in enumerate(entries) if s.player_id == viewer_id), None)
            challengers = []
            for index, standing in enumerate(entries[:TOP_CHALLENGERS]):
                public = _public_player(players.get(standing.player_id), viewer_id, standing.visits)
                if public:
                    challengers.append({**public, "rank": index + 1})
            places_payload.append({
                **_place_meta(place),
                "ruler": _public_player(players.get(ruler.player_id), viewer_id, ruler.visits) if ruler else None,
                "my_visits": len(visits_here),
                "visited_today": any(v.game_day == today for v in visits_here),
                "first_visit_day": min(v.game_day for v in visits_here).isoformat() if visits_here else None,
                "my_rank": my_rank,
                "contenders": len(entries),
                "challengers": challengers,
            })

        # Live, aggregate standings for the leaderboard. These are counts only,
        # never coordinates, so they don't reveal where anybody is right now.
        for place in PLACES:
            entries = live_standings.get(place.id, [])
            if not entries:
                continue
            ruler = entries[0]
            ruled_by[ruler.player_id] += 1
            ruler_player = players.get(ruler.player_id)
            if ruler_player:
                college_ruled[ruler_player.college_id] += 1

        ranking = sorted(
            (pid for pid in players if live_xp_totals.get(pid, 0) > 0 or ruled_by.get(pid, 0) > 0),
            key=lambda pid: (-ruled_by.get(pid, 0), -live_xp_totals.get(pid, 0), players[pid].alias_key),
        )
        rank_of = {pid: index + 1 for index, pid in enumerate(ranking)}

        def leaderboard_row(pid: int) -> dict:
            xp = live_xp_totals.get(pid, 0)
            return {
                **_public_player(players[pid], viewer_id),
                "rank": rank_of[pid],
                "ruled": ruled_by.get(pid, 0),
                "xp": xp,
                "level": level_for_xp(xp)["level"],
            }

        lost = []
        player_payload = None
        quests_payload = []
        seen_changed = False
        if me:
            seen = [pid for pid in (me.seen_ruled or []) if pid in PLACES_BY_ID]
            for place_id in seen:
                if place_id in my_ruled:
                    continue
                entries = standings.get(place_id, [])
                new_ruler = players.get(entries[0].player_id) if entries else None
                if new_ruler is None:
                    continue
                place = PLACES_BY_ID[place_id]
                lost.append({
                    "place_id": place_id,
                    "name": place.name,
                    "emoji": place.emoji,
                    "new_ruler": _public_player(new_ruler, viewer_id, entries[0].visits),
                })
            seen_changed = sorted(seen) != sorted(my_ruled)

            xp = live_xp_totals.get(me.id, 0)
            alias_ready = (me.alias_changed_at + ALIAS_RENAME_COOLDOWN) if me.alias_changed_at else None
            player_payload = {
                "alias": me.alias,
                "college_id": me.college_id,
                "xp": xp,
                **level_for_xp(xp),
                "ruled": ruled_by.get(me.id, 0),
                "discovered": len(mine_by_place),
                "total_visits": len(my_visits),
                "rank": rank_of.get(me.id),
                "alias_changeable_at": _iso(alias_ready) if alias_ready and alias_ready > now else None,
            }
            today_visits = [v for v in my_visits if v.game_day == today]
            for quest in quests_for(today, me.id):
                progress = _quest_progress(quest, today_visits)
                quests_payload.append({
                    "id": quest.id,
                    "title": quest.title,
                    "detail": quest.detail,
                    "xp": quest.xp,
                    "goal": quest.goal,
                    "progress": min(progress, quest.goal),
                    "done": quest.id in today_claims or progress >= quest.goal,
                })

        colleges = [
            {"college_id": cid, "label": label, "ruled": college_ruled.get(cid, 0)}
            for cid, label in COLLEGE_LABELS.items()
        ]

        # Each college also gets its own ranking, numbered from 1 within that college.
        by_college = {}
        for cid, label in COLLEGE_LABELS.items():
            members = [pid for pid in ranking if players[pid].college_id == cid]
            college_rank = {pid: index + 1 for index, pid in enumerate(members)}

            def college_row(pid: int, ranks: dict = college_rank) -> dict:
                return {**leaderboard_row(pid), "rank": ranks[pid]}

            by_college[cid] = {
                "label": label,
                "players": [college_row(pid) for pid in members[:LEADERBOARD_SIZE]],
                "me": college_row(me.id) if me and me.id in college_rank else None,
                "total_explorers": len(members),
                "ruled": college_ruled.get(cid, 0),
            }

        leaderboard = {
            "players": [leaderboard_row(pid) for pid in ranking[:LEADERBOARD_SIZE]],
            "me": leaderboard_row(me.id) if me and me.id in rank_of else None,
            "colleges": colleges,
            "by_college": by_college,
            "total_explorers": len(ranking),
        }

        # Commit last: committing expires loaded rows, and rebuilding the
        # payload afterwards would reload every player one by one.
        if me and seen_changed:
            me.seen_ruled = sorted(my_ruled)
            db.commit()

        return {
            "player": player_payload,
            "places": places_payload,
            "categories": [{"id": cid, "label": label} for cid, label in CATEGORIES.items()],
            "leaderboard": leaderboard,
            "quests": quests_payload,
            "lost": lost,
            "rules": {
                "public_delay_seconds": int(public_delay().total_seconds()),
                "public_delay_minutes": int(public_delay().total_seconds() // 60),
                "visits_per_day": 1,
                "day_starts_at": _iso(next_day_start(now)),
                "pause": {
                    "start": f"{PAUSE_START_HOUR:02d}:00",
                    "end": f"{PAUSE_END_HOUR:02d}:00",
                    "active": is_paused(now),
                    "ends_at": _iso(pause_ends_at(now)) if is_paused(now) else None,
                },
            },
            "server_time": _iso(now),
        }


def _outcome(outcome: str, **extra) -> dict:
    return {"outcome": outcome, **extra}


def check_in(record, place_id: str, latitude: float, longitude: float, accuracy: float, now: datetime | None = None) -> dict:
    now = now or utc_now()
    place = PLACES_BY_ID.get(str(place_id or "").strip())
    if place is None:
        raise CityError("PLACE_NOT_FOUND", "That spot is not on the map.", 404)
    college_id, roll = _identity(record)
    cutoff = now - public_delay()

    with SessionLocal() as db:
        me = _find_player(db, college_id, roll)
        if me is None:
            raise CityError("ALIAS_REQUIRED", "Pick an explorer name first.", 409)
        if not _allow_attempt(me.id):
            return _outcome("slow_down")
        if is_paused(now):
            return _outcome("paused", resumes_at=_iso(pause_ends_at(now)))

        accuracy_m = max(0.0, float(accuracy))
        if accuracy_m > MAX_ACCURACY_M:
            return _outcome("weak_signal", accuracy_m=round(accuracy_m))
        distance = haversine_m(latitude, longitude, place.lat, place.lng)
        effective = max(0.0, distance - min(accuracy_m, ACCURACY_SLACK_CAP_M))
        if effective > place.radius_m:
            return _outcome("too_far", distance_m=round(distance), radius_m=place.radius_m)

        today = game_day(now)
        already = (
            db.query(CityVisit.id)
            .filter(CityVisit.player_id == me.id, CityVisit.place_id == place.id, CityVisit.game_day == today)
            .first()
        )
        if already:
            return _outcome("already_today", next_visit_at=_iso(next_day_start(now)))

        last = (
            db.query(CityVisit)
            .filter(CityVisit.player_id == me.id)
            .order_by(CityVisit.visited_at.desc())
            .first()
        )
        if last is not None:
            elapsed = now - last.visited_at
            if elapsed < COOLDOWN:
                return _outcome("cooldown", retry_at=_iso(last.visited_at + COOLDOWN))
            previous = PLACES_BY_ID.get(last.place_id)
            if previous is not None:
                hop_m = haversine_m(previous.lat, previous.lng, place.lat, place.lng)
                hours = max(elapsed.total_seconds() / 3600, 1 / 3600)
                if hop_m >= MIN_TRAVEL_CHECK_M and (hop_m / 1000) / hours > MAX_SPEED_KMH:
                    return _outcome("too_fast")
        recent = (
            db.query(func.count(CityVisit.id))
            .filter(CityVisit.player_id == me.id, CityVisit.visited_at > now - timedelta(hours=1))
            .scalar()
        ) or 0
        if recent >= HOURLY_CAP:
            oldest = (
                db.query(func.min(CityVisit.visited_at))
                .filter(CityVisit.player_id == me.id, CityVisit.visited_at > now - timedelta(hours=1))
                .scalar()
            )
            return _outcome("hourly_limit", retry_at=_iso((oldest or now) + timedelta(hours=1)))

        before = _standings(db, me.id, cutoff, place.id).get(place.id, [])
        ruler_before = before[0] if before else None
        first_visit = not any(s.player_id == me.id for s in before)
        visit_xp = place.visit_xp + (FIRST_VISIT_XP if first_visit else 0)

        db.add(CityVisit(
            player_id=me.id,
            place_id=place.id,
            game_day=today,
            visited_at=now,
            distance_m=round(distance),
            accuracy_m=round(accuracy_m),
            xp=visit_xp,
            first_visit=first_visit,
        ))
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            return _outcome("already_today", next_visit_at=_iso(next_day_start(now)))

        after = _standings(db, me.id, cutoff, place.id).get(place.id, [])
        ruler_after = after[0]
        my_standing = next(s for s in after if s.player_id == me.id)

        today_visits = db.query(CityVisit).filter(CityVisit.player_id == me.id, CityVisit.game_day == today).all()
        claimed = {
            row[0]
            for row in db.query(CityQuestClaim.quest_id)
            .filter(CityQuestClaim.player_id == me.id, CityQuestClaim.game_day == today)
            .all()
        }
        completed = []
        for quest in quests_for(today, me.id):
            if quest.id in claimed or _quest_progress(quest, today_visits) < quest.goal:
                continue
            db.add(CityQuestClaim(player_id=me.id, game_day=today, quest_id=quest.id, xp=quest.xp, claimed_at=now))
            completed.append({"id": quest.id, "title": quest.title, "xp": quest.xp})

        ids = {s.player_id for s in (ruler_before, ruler_after) if s is not None}
        players = {p.id: p for p in db.query(CityPlayer).filter(CityPlayer.id.in_(ids)).all()}
        took_over = ruler_after.player_id == me.id and (ruler_before is None or ruler_before.player_id != me.id)
        visits_to_take_over = None
        if ruler_after.player_id != me.id:
            visits_to_take_over = ruler_after.visits - my_standing.visits + 1
        result = _outcome(
            "counted",
            place_id=place.id,
            distance_m=round(distance),
            my_visits=my_standing.visits,
            first_visit=first_visit,
            took_over=took_over,
            ruler_before=_public_player(players.get(ruler_before.player_id), me.id, ruler_before.visits) if ruler_before else None,
            ruler_after=_public_player(players.get(ruler_after.player_id), me.id, ruler_after.visits),
            visits_to_take_over=visits_to_take_over,
            visit_xp=visit_xp,
            xp_gained=visit_xp + sum(q["xp"] for q in completed),
            quests_completed=completed,
            next_visit_at=_iso(next_day_start(now)),
        )
        if took_over:
            seen = set(me.seen_ruled or [])
            seen.add(place.id)
            me.seen_ruled = sorted(seen)
        player_id = me.id

        db.commit()

        logger.info(
            "City Clash check-in: place=%s player=%s visits=%s took_over=%s",
            place.id, player_id, result["my_visits"], took_over,
        )
        return result


def delete_player_data(college_id: str, roll_number: str) -> int:
    """Remove a student's City Clash profile, visits and quest claims."""
    roll = (roll_number or "").strip().upper()
    if not roll:
        return 0
    with SessionLocal() as db:
        ids = [
            row[0]
            for row in db.query(CityPlayer.id)
            .filter(CityPlayer.college_id == college_id, func.upper(CityPlayer.roll_number) == roll)
            .all()
        ]
        if not ids:
            return 0
        db.query(CityQuestClaim).filter(CityQuestClaim.player_id.in_(ids)).delete(synchronize_session=False)
        db.query(CityVisit).filter(CityVisit.player_id.in_(ids)).delete(synchronize_session=False)
        deleted = db.query(CityPlayer).filter(CityPlayer.id.in_(ids)).delete(synchronize_session=False)
        db.commit()
        return deleted
