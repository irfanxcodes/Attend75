"""ICFAI Arcade scores and leaderboards.

Scores are stored per app account (``game_scores.user_id``), but one student
can have several accounts: a ``portal:ROLL`` account created by the Arcade,
an older one whose roll was saved in lower case, and one or more Google
accounts linked to the same roll. Leaderboards therefore group scores by
roll number, so each student appears once, with their real best, under the
portal name the app shows for them.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, func
from sqlalchemy.orm import Session

from db.models.game_score import GameScore
from db.models.portal_credential import PortalCredential
from db.models.student_registry import StudentRegistry
from db.models.user import User
from services.arcade_ranking import (
    LEADERBOARD_SIZE,
    Standing,
    beaten_event,
    board_entry,
    clean_name,
    merge_standings,
    passes_since,
)
from services.score_validator import DUPLICATE_WINDOW_SECONDS, REGISTERED_GAMES, check_score_value, should_save

COLLEGE_ID = "icfai"
FALLBACK_PREFIX = "portal:"


def _roll(roll_number: str) -> str:
    return (roll_number or "").strip().upper()


def _player_key(user_id: int, firebase_uid: str | None, credential_roll: str | None) -> str:
    if credential_roll and credential_roll.strip():
        return credential_roll.strip().upper()
    if firebase_uid and firebase_uid.startswith(FALLBACK_PREFIX):
        return firebase_uid[len(FALLBACK_PREFIX):].strip().upper()
    return f"user:{user_id}"


def _account_ids(roll: str, session: Session) -> list[int]:
    """Every app account that belongs to this student."""
    linked = session.query(PortalCredential.user_id).filter(
        func.upper(func.trim(PortalCredential.roll_number)) == roll,
    )
    arcade = session.query(User.id).filter(
        func.upper(User.firebase_uid) == (FALLBACK_PREFIX + roll).upper(),
    )
    return sorted({row[0] for row in linked} | {row[0] for row in arcade})


def _storage_account(roll: str, display_name: str | None, session: Session) -> int:
    """The account a new score is saved under. Nothing is merged or deleted."""
    linked = (
        session.query(PortalCredential.user_id)
        .filter(func.upper(func.trim(PortalCredential.roll_number)) == roll)
        .order_by(PortalCredential.updated_at.desc(), PortalCredential.id.desc())
        .first()
    )
    if linked is not None:
        return linked.user_id

    uid = FALLBACK_PREFIX + roll
    account = session.query(User).filter(User.firebase_uid == uid).one_or_none()
    if account is None:
        account = (
            session.query(User)
            .filter(func.upper(User.firebase_uid) == uid.upper())
            .order_by(User.id)
            .first()
        )
    if account is not None:
        if clean_name(display_name, roll) and not clean_name(account.display_name, roll):
            account.display_name = clean_name(display_name, roll)
        return account.id

    account = User(firebase_uid=uid, display_name=clean_name(display_name, roll) or roll)
    session.add(account)
    session.flush()
    return account.id


def _standings(game_name: str, session: Session) -> tuple[list[Standing], dict[str, list[tuple[str | None, bool]]]]:
    """Players in rank order, plus each player's account names (Arcade account first)."""
    bests = (
        session.query(GameScore.user_id.label("user_id"), func.max(GameScore.score).label("best"))
        .filter(GameScore.game_name == game_name)
        .group_by(GameScore.user_id)
        .subquery()
    )
    reached = (
        session.query(bests.c.user_id, bests.c.best, func.min(GameScore.created_at))
        .join(GameScore, and_(
            GameScore.user_id == bests.c.user_id,
            GameScore.score == bests.c.best,
            GameScore.game_name == game_name,
        ))
        .group_by(bests.c.user_id, bests.c.best)
        .all()
    )
    if not reached:
        return [], {}

    accounts = (
        session.query(User.id, User.firebase_uid, User.display_name, PortalCredential.roll_number)
        .outerjoin(PortalCredential, PortalCredential.user_id == User.id)
        .filter(User.id.in_([row[0] for row in reached]))
        .all()
    )
    player_of: dict[int, str] = {}
    names: dict[str, list[tuple[str | None, bool]]] = {}
    for user_id, firebase_uid, display_name, credential_roll in accounts:
        player = _player_key(user_id, firebase_uid, credential_roll)
        player_of[user_id] = player
        is_arcade_account = bool(firebase_uid and firebase_uid.startswith(FALLBACK_PREFIX))
        names.setdefault(player, []).append((display_name, is_arcade_account))

    rows = [(player_of[user_id], best, at) for user_id, best, at in reached if user_id in player_of]
    return merge_standings(rows), names


def _display_names(players: list[str], account_names: dict, session: Session) -> dict[str, str | None]:
    """Each student's name as the app shows it: the portal name saved at login.

    A Google account's name is used only when no portal name is known, and a
    roll number is never shown as a name.
    """
    rolls = [p for p in players if not p.startswith("user:")]
    registry = dict(
        session.query(StudentRegistry.roll_number, StudentRegistry.display_name)
        .filter(StudentRegistry.roll_number.in_(rolls))
        .all()
    ) if rolls else {}
    result: dict[str, str | None] = {}
    for player in players:
        name = clean_name(registry.get(player), player)
        if name is None:
            # Arcade accounts hold the portal name; Google accounts come last.
            for candidate, _ in sorted(account_names.get(player, []), key=lambda item: not item[1]):
                name = clean_name(candidate, player)
                if name:
                    break
        result[player] = name
    return result


def _my_result(roll: str, game_name: str, session: Session) -> tuple[int, Standing] | None:
    ordered, _ = _standings(game_name, session)
    for index, standing in enumerate(ordered, start=1):
        if standing.player == roll:
            return index, standing
    return None


def submit_score(roll_number: str, display_name: str | None, game_name: str, score: int, db_session: Session) -> dict:
    """Save a run and return the score, the student's best and their rank."""
    check_score_value(game_name, score)
    roll = _roll(roll_number)
    now = datetime.now(timezone.utc)
    accounts = _account_ids(roll, db_session)

    best = None
    sent_just_now = False
    runs_last_hour = 0
    if accounts:
        mine = db_session.query(GameScore).filter(GameScore.user_id.in_(accounts), GameScore.game_name == game_name)
        best = mine.with_entities(func.max(GameScore.score)).scalar()
        sent_just_now = mine.filter(
            GameScore.score == score,
            GameScore.created_at >= now - timedelta(seconds=DUPLICATE_WINDOW_SECONDS),
        ).first() is not None
        runs_last_hour = mine.filter(GameScore.created_at >= now - timedelta(hours=1)).count()

    saved = should_save(score, best, sent_just_now, runs_last_hour)
    if saved:
        db_session.add(GameScore(
            user_id=_storage_account(roll, display_name, db_session),
            game_name=game_name,
            score=score,
            created_at=now,
        ))
        db_session.flush()

    rank, standing = _my_result(roll, game_name, db_session)
    return {"score": score, "personal_best": standing.best, "rank": rank, "saved": saved}


def get_leaderboard(game_name: str, db_session: Session, roll_number: str | None = None) -> dict:
    """The top players, plus the requesting student's own row when they have a score."""
    ordered, account_names = _standings(game_name, db_session)
    roll = _roll(roll_number or "")
    top = ordered[:LEADERBOARD_SIZE]
    mine = next(((i, s) for i, s in enumerate(ordered, start=1) if s.player == roll), None) if roll else None

    shown = [s.player for s in top] + ([mine[1].player] if mine else [])
    names = _display_names(shown, account_names, db_session)
    entries = [board_entry(COLLEGE_ID, rank, s, names.get(s.player)) for rank, s in enumerate(top, start=1)]
    user_entry = board_entry(COLLEGE_ID, mine[0], mine[1], names.get(mine[1].player)) if mine else None
    return {"entries": entries, "user_entry": user_entry, "metadata": {}}


def get_personal_best(roll_number: str, game_name: str, db_session: Session) -> dict | None:
    """The student's best and rank, or None before their first score."""
    result = _my_result(_roll(roll_number), game_name, db_session)
    if result is None:
        return None
    rank, standing = result
    return {"score": standing.best, "rank": rank}


def get_beaten(roll_number: str, since: datetime | None, db_session: Session, now: datetime | None = None) -> dict:
    """Games where someone has passed this student's best since `since`.

    One entry per game, newest first. Only the student's own college is
    looked at (this table is ICFAI's), the same players their leaderboard shows.
    """
    roll = _roll(roll_number)
    now = now or datetime.now(timezone.utc)
    accounts = _account_ids(roll, db_session)
    if not accounts:
        return {"events": []}
    mine = db_session.query(GameScore).filter(GameScore.user_id.in_(accounts), GameScore.game_name.in_(REGISTERED_GAMES))
    bests = mine.with_entities(GameScore.game_name, func.max(GameScore.score)).group_by(GameScore.game_name).all()

    events = []
    for game_name, my_best in bests:
        reached_at = mine.filter(GameScore.game_name == game_name, GameScore.score == my_best).with_entities(
            func.min(GameScore.created_at),
        ).scalar()
        above = (
            db_session.query(GameScore.user_id, func.max(GameScore.score), func.min(GameScore.created_at))
            .filter(GameScore.game_name == game_name, GameScore.score > my_best, GameScore.user_id.notin_(accounts))
            .group_by(GameScore.user_id)
            .all()
        )
        if not above:
            continue
        players = _players_of([user_id for user_id, _, _ in above], db_session)
        rows = [(players[user_id], top, at) for user_id, top, at in above if user_id in players]
        passes = passes_since(rows, roll, reached_at, since, now)
        if not passes:
            continue
        ordered, account_names = _standings(game_name, db_session)
        rank = next((i for i, standing in enumerate(ordered, start=1) if standing.player == roll), None)
        if rank is None:
            continue
        names = _display_names([passes[0].player], account_names, db_session)
        events.append(beaten_event(game_name, passes, names, ordered[rank - 1].best, rank))
    events.sort(key=lambda event: event["at"], reverse=True)
    return {"events": events}


def _players_of(user_ids: list[int], session: Session) -> dict[int, str]:
    """The student (roll number) behind each account."""
    rows = (
        session.query(User.id, User.firebase_uid, PortalCredential.roll_number)
        .outerjoin(PortalCredential, PortalCredential.user_id == User.id)
        .filter(User.id.in_(user_ids))
        .all()
    )
    # Same mapping as the leaderboard (_standings), so a player is the same student in both.
    return {user_id: _player_key(user_id, firebase_uid, credential_roll) for user_id, firebase_uid, credential_roll in rows}
