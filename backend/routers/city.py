"""City Clash router.

POST /city/state     map, standings, quests and leaderboards for the student
POST /city/check-in  verify the student is at a spot and count today's visit
POST /city/alias     choose or change the public explorer name

Tokens travel in JSON bodies, never in URLs, so they stay out of access logs.
"""
import logging

from fastapi import APIRouter
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator

from services import city_service
from services.session_store import session_store

router = APIRouter(prefix="/city", tags=["city-clash"])
logger = logging.getLogger(__name__)


class CityTokenRequest(BaseModel):
    token: str = Field(..., max_length=200)

    @field_validator("token")
    @classmethod
    def validate_token(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("token must not be empty")
        return cleaned


class CityCheckInRequest(CityTokenRequest):
    place_id: str = Field(..., min_length=1, max_length=48)
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    accuracy: float = Field(..., ge=0, le=100_000)


class CityAliasRequest(CityTokenRequest):
    alias: str = Field(..., max_length=40)


def _error(status_code: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"status": "error", "error_code": code, "message": message},
    )


async def _run(token: str, fn, *args):
    if not city_service.is_enabled():
        return _error(503, "FEATURE_DISABLED", "City Clash is taking a short break. Please try again later.")
    record = session_store.get(token)
    if record is None:
        return _error(401, "SESSION_EXPIRED", "Your session has expired. Please log in again.")
    try:
        data = await run_in_threadpool(fn, record, *args)
    except city_service.CityError as exc:
        return _error(exc.status_code, exc.code, exc.message)
    except Exception:
        logger.exception("City Clash request failed")
        return _error(500, "INTERNAL_ERROR", "City Clash hit a snag. Please try again.")
    return {"status": "success", "message": "ok", "data": data}


@router.post("/state")
async def city_state(payload: CityTokenRequest):
    return await _run(payload.token, city_service.get_state)


@router.post("/check-in")
async def city_check_in(payload: CityCheckInRequest):
    return await _run(
        payload.token,
        city_service.check_in,
        payload.place_id,
        payload.latitude,
        payload.longitude,
        payload.accuracy,
    )


@router.post("/alias")
async def city_alias(payload: CityAliasRequest):
    return await _run(payload.token, city_service.set_alias, payload.alias)
