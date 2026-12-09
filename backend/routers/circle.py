"""
Attendance Circle router: paid access, opt-in sharing, and friend circles.
"""
import logging

from fastapi import APIRouter, Query
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from models.schemas import ApiResponse
from services import circle_service
from services.circle_service import CircleError
from services.session_store import session_store

router = APIRouter(prefix="/circle", tags=["circle"])
logger = logging.getLogger(__name__)


def _fail(status_code: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"status": "error", "message": message})


async def _run(token: str, fn, *args, message: str = "OK", wrap: str | None = None):
    """Resolve the session, run a service call, and map errors to responses."""
    record = session_store.get((token or "").strip())
    if record is None:
        return _fail(401, "Session expired")
    try:
        data = await run_in_threadpool(fn, record.roll_number, *args)
        if wrap:  # ApiResponse.data must be an object, so lists go under a key
            data = {wrap: data}
        return ApiResponse(status="success", message=message, data=data)
    except CircleError as exc:
        return _fail(exc.status_code, str(exc))
    except Exception:
        logger.exception("Circle request failed: %s", getattr(fn, "__name__", fn))
        return _fail(500, "Something went wrong")


@router.get("/status", response_model=ApiResponse)
async def status(token: str = Query(...)):
    return await _run(token, circle_service.get_status)


@router.post("/request-access", response_model=ApiResponse)
async def request_access(payload: dict):
    return await _run(
        payload.get("token"), circle_service.request_access,
        str(payload.get("payer_name") or ""), payload.get("utr_reference"),
        message="Request sent",
    )


@router.post("/sharing", response_model=ApiResponse)
async def sharing(payload: dict):
    return await _run(payload.get("token"), circle_service.set_sharing, bool(payload.get("enabled")))


@router.get("/discover", response_model=ApiResponse)
async def discover(token: str = Query(...), q: str = Query("", max_length=80)):
    return await _run(token, circle_service.discover, q, wrap="people")


@router.get("/friends", response_model=ApiResponse)
async def friends(token: str = Query(...)):
    return await _run(token, circle_service.circle_overview)


@router.get("/requests", response_model=ApiResponse)
async def requests(token: str = Query(...)):
    return await _run(token, circle_service.incoming_requests, wrap="requests")


@router.post("/friend-request", response_model=ApiResponse)
async def friend_request(payload: dict):
    return await _run(payload.get("token"), circle_service.send_request, str(payload.get("roll_number") or ""))


@router.post("/respond", response_model=ApiResponse)
async def respond(payload: dict):
    return await _run(
        payload.get("token"), circle_service.respond,
        str(payload.get("roll_number") or ""), bool(payload.get("accept")),
    )


@router.post("/remove", response_model=ApiResponse)
async def remove(payload: dict):
    return await _run(payload.get("token"), circle_service.remove_friend, str(payload.get("roll_number") or ""))
