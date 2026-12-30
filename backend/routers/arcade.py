"""Arcade Router — Score submission, leaderboard, and personal-best endpoints.

Players are identified by the roll number of the logged-in session. Each
college keeps its own scores, stored in ``game_scores``
(see services/arcade_service.py).
"""

import logging

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Query
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from db.session import SessionLocal
from models.schemas import ScoreSubmitRequest
from services import arcade_service as icfai_arcade_service
from services.session_store import session_store
from services.score_validator import REGISTERED_GAMES, ScoreValidationError

router = APIRouter(prefix="/api/arcade", tags=["arcade"])
logger = logging.getLogger(__name__)


def _service(college_id: str):
    return icfai_arcade_service


def _session_expired() -> JSONResponse:
    return JSONResponse(
        status_code=401,
        content={
            "status": "error",
            "error_code": "SESSION_EXPIRED",
            "message": "Your session has expired. Please log in again.",
        },
    )


def _game_not_found(game: str) -> JSONResponse:
    return JSONResponse(
        status_code=404,
        content={
            "status": "error",
            "error_code": "GAME_NOT_FOUND",
            "message": f"Game '{game}' is not registered.",
        },
    )


def _submit_score_sync(
    college_id: str,
    roll_number: str,
    display_name: str | None,
    game_name: str,
    score: int,
) -> dict:
    """Submit into the college-specific score table."""
    db = SessionLocal()
    try:
        result = _service(college_id).submit_score(roll_number, display_name, game_name, score, db)
        db.commit()
        return result
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def _get_leaderboard_sync(college_id: str, game_name: str, roll_number: str | None) -> dict:
    """Fetch the leaderboard from the selected college's isolated table."""
    db = SessionLocal()
    try:
        return _service(college_id).get_leaderboard(game_name, db, roll_number=roll_number)
    finally:
        db.close()


def _get_personal_best_sync(college_id: str, roll_number: str, game_name: str) -> dict | None:
    """Fetch a personal best from the selected college's isolated table."""
    db = SessionLocal()
    try:
        return _service(college_id).get_personal_best(roll_number, game_name, db)
    finally:
        db.close()


def _get_beaten_sync(college_id: str, roll_number: str, since: datetime | None) -> dict:
    db = SessionLocal()
    try:
        return _service(college_id).get_beaten(roll_number, since, db)
    finally:
        db.close()


def _parse_since(value: str | None) -> datetime | None:
    """An ISO time from the app, as UTC; anything unreadable means 'no limit'."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


@router.get("/beaten")
async def get_beaten_scores(token: str = Query(...), since: Optional[str] = Query(None)):
    """Games where someone at the student's college passed their best after
    `since` (what this device last showed), for the in-app banner."""
    record = session_store.get(token)
    if record is None:
        return _session_expired()
    try:
        result = await run_in_threadpool(
            _get_beaten_sync,
            getattr(record, "college_id", "icfai"),
            record.roll_number,
            _parse_since(since),
        )
        return {"status": "success", "data": result}
    except Exception:
        logger.exception("Unexpected error checking beaten scores")
        return JSONResponse(
            status_code=500,
            content={"status": "error", "error_code": "INTERNAL_ERROR", "message": "Unable to check scores right now."},
        )


@router.post("/{game}/score")
async def post_score(game: str, payload: ScoreSubmitRequest):
    """Submit a game score. Validates session, score rules, then persists."""
    record = session_store.get(payload.token)
    if record is None:
        return _session_expired()

    try:
        result = await run_in_threadpool(
            _submit_score_sync,
            getattr(record, "college_id", "icfai"),
            record.roll_number,
            record.user_name,
            game,
            payload.score,
        )
        return {"status": "success", "data": result}
    except ScoreValidationError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "status": "error",
                "error_code": exc.error_code,
                "message": exc.message,
            },
        )
    except Exception:
        logger.exception("Unexpected error submitting score for game=%s", game)
        return JSONResponse(
            status_code=500,
            content={
                "status": "error",
                "error_code": "INTERNAL_ERROR",
                "message": "Unable to submit score. Please try again.",
            },
        )


@router.get("/{game}/leaderboard")
async def get_game_leaderboard(game: str, token: Optional[str] = Query(None)):
    """Get the leaderboard for a game. Optionally include user's entry if token provided."""
    if game not in REGISTERED_GAMES:
        return _game_not_found(game)

    college_id = "icfai"
    roll_number = None
    if token is not None:
        record = session_store.get(token)
        if record is None:
            return _session_expired()
        college_id = getattr(record, "college_id", "icfai")
        roll_number = record.roll_number

    try:
        result = await run_in_threadpool(_get_leaderboard_sync, college_id, game, roll_number)
        return {"status": "success", "data": result}
    except Exception:
        logger.exception("Unexpected error fetching leaderboard for game=%s", game)
        return JSONResponse(
            status_code=500,
            content={
                "status": "error",
                "error_code": "INTERNAL_ERROR",
                "message": "Unable to load leaderboard. Please try again.",
            },
        )


@router.get("/{game}/personal-best")
async def get_game_personal_best(game: str, token: str = Query(...)):
    """Get the user's personal best for a game. Requires valid session token."""
    record = session_store.get(token)
    if record is None:
        return _session_expired()
    if game not in REGISTERED_GAMES:
        return _game_not_found(game)

    try:
        result = await run_in_threadpool(
            _get_personal_best_sync,
            getattr(record, "college_id", "icfai"),
            record.roll_number,
            game,
        )
        return {"status": "success", "data": result}
    except Exception:
        logger.exception("Unexpected error fetching personal best for game=%s", game)
        return JSONResponse(
            status_code=500,
            content={
                "status": "error",
                "error_code": "INTERNAL_ERROR",
                "message": "Unable to load personal best. Please try again.",
            },
        )
