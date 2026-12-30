"""Leaderboard ordering for the arcade.

A player is one student, identified by roll number, however many app
accounts their scores were saved under. Players are ordered by best score;
a tie goes to whoever reached that score first. Every player therefore has
exactly one rank, and the same number appears in the list, on the player's
own row and on the game-over screen.
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Iterable

# Player ids sent to the app only have to match within one response (a list
# row against the player's own row), so a key made fresh at startup is
# enough, and the ids can't be traced back to roll numbers.
_PLAYER_ID_KEY = secrets.token_bytes(32)

LEADERBOARD_SIZE = 50


@dataclass(frozen=True)
class Standing:
    player: str
    best: int
    reached_at: datetime


def utc_naive(value: datetime | None) -> datetime:
    """Compare SQLite (naive) and PostgreSQL (aware) timestamps safely."""
    if value is None:
        return datetime.max
    if value.tzinfo is not None:
        value = value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def merge_standings(rows: Iterable[tuple[str, int, datetime | None]]) -> list[Standing]:
    """Combine (player, best, first reached) rows and return players in rank order.

    One player can have several rows when their scores sit under more than
    one account; their highest best counts, reached at the earliest time.
    """
    merged: dict[str, Standing] = {}
    for player, best, reached_at in rows:
        reached = utc_naive(reached_at)
        current = merged.get(player)
        if current is None or best > current.best or (best == current.best and reached < current.reached_at):
            merged[player] = Standing(player, int(best), reached)
    return sorted(merged.values(), key=lambda s: (-s.best, s.reached_at, s.player))


@dataclass(frozen=True)
class Pass:
    """Another player who moved ahead of a student's best."""
    player: str
    top: int            # their best now
    passed_at: datetime  # when they first scored above the student's best


# Passes older than this are old news, however long the student was away.
BEATEN_LOOKBACK = timedelta(days=7)


def passes_since(
    rows: Iterable[tuple[str, int, datetime | None]],
    me: str,
    my_best_reached_at: datetime | None,
    since: datetime | None,
    now: datetime,
) -> list[Pass]:
    """Players who passed `me` after `since`, newest first.

    `rows` are (player, top score, first time above my best) for every
    account with a score above my best. A player counts only when they got
    ahead after I reached my current best (otherwise they were already ahead
    of it) and after `since` (what this device already showed), and never
    longer ago than BEATEN_LOOKBACK. Scores equal to my best don't count:
    a tie goes to whoever reached it first, which was me.
    """
    floor = max(
        utc_naive(now) - BEATEN_LOOKBACK,
        utc_naive(my_best_reached_at) if my_best_reached_at else datetime.min,
        utc_naive(since) if since else datetime.min,
    )
    merged: dict[str, Pass] = {}
    for player, top, first_above in rows:
        if player == me or first_above is None:
            continue
        at = utc_naive(first_above)
        current = merged.get(player)
        if current is None:
            merged[player] = Pass(player, int(top), at)
        else:
            merged[player] = Pass(player, max(current.top, int(top)), min(current.passed_at, at))
    passes = [p for p in merged.values() if p.passed_at > floor]
    return sorted(passes, key=lambda p: (p.passed_at, p.top), reverse=True)


def beaten_event(game_name: str, passes: list[Pass], names: dict[str, str | None], my_best: int, my_rank: int) -> dict:
    """One game's news for the app: who passed most recently, and how many did."""
    latest = passes[0]
    return {
        "game": game_name,
        "by_name": names.get(latest.player) or None,
        "by_score": latest.top,
        "others": len(passes) - 1,
        "your_best": my_best,
        "your_rank": my_rank,
        "at": latest.passed_at.replace(tzinfo=timezone.utc).isoformat(),
    }


def player_id(college_id: str, player: str) -> str:
    digest = hmac.new(_PLAYER_ID_KEY, f"{college_id}:{player}".encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{college_id}-{digest[:16]}"


def clean_name(name: str | None, roll_number: str) -> str | None:
    """A display name, or None when it is empty or just the roll number."""
    text = " ".join(str(name or "").split())
    if not text or text.upper() == roll_number.upper():
        return None
    return text


def board_entry(college_id: str, rank: int, standing: Standing, name: str | None) -> dict:
    return {
        "rank": rank,
        "username": name or "Anonymous",
        "score": standing.best,
        "user_id": player_id(college_id, standing.player),
    }
