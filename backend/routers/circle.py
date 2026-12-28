"""
Friend Circle router: student search, friend requests, paid circles.

Search results name people by an opaque id (person_id), never a roll number.
Sending or answering a request takes that id, or a roll number from the
friends and requests lists.
"""
import logging

from fastapi import APIRouter, Query
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from colleges.cmr import circle_service as cmr_circle_service
from colleges.cmr.circle_service import CmrCircleError
from models.schemas import ApiResponse
from services import circle_service
from services.circle_service import CircleError
from services.session_store import session_store

router = APIRouter(prefix="/circle", tags=["circle"])
logger = logging.getLogger(__name__)


def _person(payload: dict) -> str:
    return str(payload.get("person_id") or payload.get("roll_number") or "")


def _fail(status_code: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"status": "error", "message": message})


def _service_for(record):
    return cmr_circle_service if getattr(record, "college_id", "icfai") == "cmr" else circle_service


async def _run(token: str, operation: str, *args, message: str = "OK", wrap: str | None = None):
    """Resolve the session and dispatch to the college-isolated service."""
    record = session_store.get((token or "").strip())
    if record is None:
        return _fail(401, "Session expired")
    service = _service_for(record)
    fn = getattr(service, operation)
    try:
        data = await run_in_threadpool(fn, record.roll_number, *args)
        if wrap:
            data = {wrap: data}
        return ApiResponse(status="success", message=message, data=data)
    except (CircleError, CmrCircleError) as exc:
        return _fail(exc.status_code, str(exc))
    except Exception:
        logger.exception(
            "Circle request failed: college=%s operation=%s",
            getattr(record, "college_id", "icfai"),
            operation,
        )
        return _fail(500, "Something went wrong")


@router.get("/status", response_model=ApiResponse)
async def status(token: str = Query(...)):
    return await _run(token, "get_status")


@router.post("/access-seen", response_model=ApiResponse)
async def access_seen(payload: dict):
    """The app showed the "Friend Circle unlocked" notice."""
    return await _run(payload.get("token"), "mark_access_seen")


@router.post("/request-access", response_model=ApiResponse)
async def request_access(payload: dict):
    return await _run(
        payload.get("token"), "request_access",
        str(payload.get("payer_name") or ""), payload.get("utr_reference"),
        message="Request sent",
    )


@router.get("/discover", response_model=ApiResponse)
async def discover(token: str = Query(...), q: str = Query("", max_length=80)):
    return await _run(token, "discover", q, wrap="people")


@router.get("/friends", response_model=ApiResponse)
async def friends(token: str = Query(...)):
    return await _run(token, "circle_overview")


@router.get("/requests", response_model=ApiResponse)
async def requests(token: str = Query(...)):
    return await _run(token, "incoming_requests", wrap="requests")


@router.post("/friend-request", response_model=ApiResponse)
async def friend_request(payload: dict):
    return await _run(payload.get("token"), "send_request", _person(payload))


@router.post("/respond", response_model=ApiResponse)
async def respond(payload: dict):
    return await _run(
        payload.get("token"), "respond",
        _person(payload), bool(payload.get("accept")),
    )


@router.post("/remove", response_model=ApiResponse)
async def remove(payload: dict):
    return await _run(payload.get("token"), "remove_friend", _person(payload))
