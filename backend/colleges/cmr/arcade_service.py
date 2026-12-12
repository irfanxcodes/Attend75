"""CMR-only Arcade scores and leaderboards."""

from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone

from sqlalchemy import func
from sqlalchemy.orm import Session

from colleges.cmr.models import CmrGameScore, CmrStudentRegistry
from services.score_validator import (
    DUPLICATE_WINDOW_SECONDS,
    GAME_MAX_SCORES,
    HOURLY_RATE_LIMIT,
    REGISTERED_GAMES,
    ScoreValidationError,
)


def _player_id(roll_number: str) -> str:
    return "cmr-" + hashlib.sha256(roll_number.encode("utf-8")).hexdigest()[:16]


def _validate_score(roll_number: str, game_name: str, score: int, session: Session) -> None:
    if game_name not in REGISTERED_GAMES:
        raise ScoreValidationError(404, "GAME_NOT_FOUND", f"Game '{game_name}' is not registered.")
    if score <= 0:
        raise ScoreValidationError(422, "INVALID_SCORE", "Score must be a positive integer.")
    maximum = GAME_MAX_SCORES.get(game_name)
    if maximum is not None and score > maximum:
        raise ScoreValidationError(
            422,
            "SCORE_TOO_HIGH",
            f"Score {score} exceeds the maximum allowed ({maximum}) for '{game_name}'.",
        )

    duplicate_cutoff = datetime.utcnow() - timedelta(seconds=DUPLICATE_WINDOW_SECONDS)
    duplicate = session.query(func.count(CmrGameScore.id)).filter(
        CmrGameScore.roll_number == roll_number,
        CmrGameScore.game_name == game_name,
        CmrGameScore.created_at >= duplicate_cutoff,
    ).scalar()
    if duplicate:
        raise ScoreValidationError(
            429,
            "DUPLICATE_SUBMISSION",
            "A score was already submitted within the last 5 seconds. Please wait.",
        )

    hourly_cutoff = datetime.utcnow() - timedelta(hours=1)
    hourly = session.query(func.count(CmrGameScore.id)).filter(
        CmrGameScore.roll_number == roll_number,
        CmrGameScore.game_name == game_name,
        CmrGameScore.created_at >= hourly_cutoff,
    ).scalar()
    if hourly and hourly >= HOURLY_RATE_LIMIT:
        raise ScoreValidationError(
            429,
            "RATE_LIMIT_EXCEEDED",
            f"Rate limit exceeded. Maximum {HOURLY_RATE_LIMIT} submissions per hour.",
        )


def _rank(roll_number: str, game_name: str, best_score: int, session: Session) -> int:
    bests = session.query(
        CmrGameScore.roll_number,
        func.max(CmrGameScore.score).label("best_score"),
    ).filter(CmrGameScore.game_name == game_name).group_by(CmrGameScore.roll_number).subquery()
    higher = session.query(func.count(bests.c.roll_number)).filter(
        bests.c.best_score > best_score,
        bests.c.roll_number != roll_number,
    ).scalar()
    return int(higher or 0) + 1


def submit_score(
    roll_number: str,
    display_name: str | None,
    game_name: str,
    score: int,
    session: Session,
) -> dict:
    roll = roll_number.strip().upper()
    student = session.get(CmrStudentRegistry, roll)
    if student is None:
        student = CmrStudentRegistry(
            roll_number=roll,
            display_name=(display_name or roll).strip(),
            first_seen_at=datetime.utcnow(),
            last_seen_at=datetime.utcnow(),
        )
        session.add(student)
        session.flush()
    _validate_score(roll, game_name, score, session)
    session.add(CmrGameScore(
        roll_number=roll,
        game_name=game_name,
        score=score,
        created_at=datetime.now(timezone.utc),
    ))
    session.flush()
    personal_best = session.query(func.max(CmrGameScore.score)).filter(
        CmrGameScore.roll_number == roll,
        CmrGameScore.game_name == game_name,
    ).scalar()
    return {
        "score": score,
        "personal_best": personal_best,
        "rank": _rank(roll, game_name, personal_best, session),
    }


def get_leaderboard(game_name: str, session: Session, roll_number: str | None = None) -> dict:
    bests = session.query(
        CmrGameScore.roll_number,
        func.max(CmrGameScore.score).label("best_score"),
    ).filter(CmrGameScore.game_name == game_name).group_by(CmrGameScore.roll_number).subquery()
    rows = session.query(
        bests.c.roll_number,
        bests.c.best_score,
        CmrStudentRegistry.display_name,
    ).join(
        CmrStudentRegistry,
        CmrStudentRegistry.roll_number == bests.c.roll_number,
    ).order_by(bests.c.best_score.desc()).limit(50).all()

    entries = [
        {
            "rank": index,
            "username": row.display_name or "Anonymous",
            "score": row.best_score,
            "user_id": _player_id(row.roll_number),
        }
        for index, row in enumerate(rows, start=1)
    ]

    user_entry = None
    roll = str(roll_number or "").strip().upper()
    if roll:
        best = session.query(func.max(CmrGameScore.score)).filter(
            CmrGameScore.roll_number == roll,
            CmrGameScore.game_name == game_name,
        ).scalar()
        if best is not None:
            student = session.get(CmrStudentRegistry, roll)
            user_entry = {
                "rank": _rank(roll, game_name, best, session),
                "username": (student.display_name if student else None) or "Anonymous",
                "score": best,
                "user_id": _player_id(roll),
            }

    return {
        "entries": entries,
        "user_entry": user_entry,
        "metadata": {"college_id": "cmr"},
    }


def get_personal_best(roll_number: str, game_name: str, session: Session) -> dict | None:
    roll = roll_number.strip().upper()
    best = session.query(func.max(CmrGameScore.score)).filter(
        CmrGameScore.roll_number == roll,
        CmrGameScore.game_name == game_name,
    ).scalar()
    if best is None:
        return None
    return {"score": best, "rank": _rank(roll, game_name, best, session)}
