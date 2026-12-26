import ipaddress
import logging

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from models.schemas import ApiResponse, AttendanceHistoryRequest, AttendanceRequest, FeatureUsageEventRequest, LoginRequest, MidExamRequest, RatingRequest, SessionStatusRequest
from scrapers.portal_scraper import PortalAuthenticationError, PortalNetworkError
from colleges.registry import normalize_college_id
from services import portal_health
from services.auth_service import (
    calculate_attendance_streak,
    fetch_attendance_for_semester,
    fetch_consolidated_marks,
    fetch_faculty_contacts,
    fetch_grade_list,
    fetch_mid_examinations,
    fetch_subject_history,
    get_mails_sent,
    get_session_status,
    logout_user,
    track_feature_usage_event,
)

router = APIRouter(tags=["auth"])
logger = logging.getLogger(__name__)


@router.get("/portal/health")
async def portal_health_status(college: str | None = None):
    """What our server last saw of the college portal, from real student
    traffic. Answers at once and never contacts the portal, so the app can ask
    while a slow session check is still running."""
    try:
        college_id = normalize_college_id(college)
    except ValueError:
        return JSONResponse(
            status_code=400,
            content={"status": "error", "error_code": "INVALID_COLLEGE", "message": "The selected college is not recognized."},
        )
    return JSONResponse(
        content={"status": "success", "message": "Portal health", "data": {"college_id": college_id, **portal_health.status(college_id)}},
        headers={"Cache-Control": "no-store"},
    )



@router.get("/portal-status")
async def check_portal_status():
    """
    Quick health check of college portal (doesn't require login).
    Returns portal status: online, degraded, or offline.
    Frontend can use this to show a status banner before login.
    """
    import requests as http_requests
    
    portal_url = "http://111.93.16.209/sz/login.aspx"
    
    try:
        resp = http_requests.get(
            portal_url,
            timeout=10,  # 10 second timeout for quick check
            allow_redirects=False
        )
        
        if resp.status_code == 200:
            # Portal is responding normally
            return JSONResponse(
                status_code=200,
                content={
                    "status": "success",
                    "portal_status": "online",
                    "message": "College portal is reachable and responding normally.",
                }
            )
        else:
            # Portal returned non-200 status (degraded)
            return JSONResponse(
                status_code=200,
                content={
                    "status": "success",
                    "portal_status": "degraded",
                    "message": f"College portal is reachable but returned status {resp.status_code}.",
                    "http_status": resp.status_code,
                }
            )
    except http_requests.Timeout:
        # Portal is not responding within timeout
        return JSONResponse(
            status_code=200,
            content={
                "status": "success",
                "portal_status": "offline",
                "message": "College portal is not responding (connection timeout).",
                "error_type": "timeout",
            }
        )
    except http_requests.ConnectionError as exc:
        # Portal connection failed
        error_msg = str(exc).lower()
        
        if "refused" in error_msg:
            error_type = "connection_refused"
            message = "College portal refused connection (server offline)."
        elif "timed out" in error_msg or "timeout" in error_msg:
            error_type = "timeout"
            message = "College portal is not responding (connection timeout)."
        else:
            error_type = "connection_error"
            message = "Unable to connect to college portal."
        
        return JSONResponse(
            status_code=200,
            content={
                "status": "success",
                "portal_status": "offline",
                "message": message,
                "error_type": error_type,
            }
        )
    except Exception as exc:
        # Unexpected error during health check
        logger.warning("Portal status check failed unexpectedly: %s", exc)
        return JSONResponse(
            status_code=200,
            content={
                "status": "success",
                "portal_status": "unknown",
                "message": "Unable to determine portal status.",
                "error_type": "unknown",
            }
        )


def _map_network_error_code(error_code: str) -> str:
    """Map detailed network error codes to user-friendly error codes."""
    if "PORTAL_DOWN" in error_code:
        return "PORTAL_DOWN"
    elif "PORTAL_OFFLINE" in error_code:
        return "PORTAL_OFFLINE"
    elif "PORTAL_BLOCKED" in error_code:
        return "PORTAL_BLOCKED"
    elif "PORTAL_UNREACHABLE" in error_code or "CONNECTION_FAILED" in error_code:
        return "PORTAL_UNREACHABLE"
    elif "TIMEOUT" in error_code:
        return "PORTAL_TIMEOUT"
    else:
        # Keep specific codes like MARKS_TABLE_NOT_FOUND, SESSION_EXPIRED, etc.
        return error_code


def _login_error_response(error_code: str) -> JSONResponse:
    message_map = {
        "INVALID_USERNAME": "Invalid username or roll number. Please check and try again.",
        "INCORRECT_PASSWORD": "Incorrect password. Please try again.",
        "LOGIN_FAILED": "Login failed. Please verify your credentials and try again.",
        "CAPTCHA_FAILED": "Could not verify the captcha image. Please try logging in again.",
        "PORTAL_DOWN": "The college portal is currently offline. Please try again later.",
        "PORTAL_OFFLINE": "The college portal server is not responding. It might be under maintenance.",
        "PORTAL_BLOCKED": "Access to the college portal was blocked. Please try again later.",
        "PORTAL_UNREACHABLE": "Unable to connect to the college portal. Please check your internet connection.",
        "PORTAL_TIMEOUT": "The college portal is taking too long to respond. It might be under heavy load. Please try again in a few minutes.",
        "LOGIN_QUEUE_FULL": "Too many login attempts are in progress. Please wait and try again.",
        "COLLEGE_NOT_ENABLED": "This college is not available yet.",
        "INVALID_COLLEGE": "The selected college is not recognized.",
    }
    network_error_codes = (
        "PORTAL_DOWN", "PORTAL_OFFLINE", "PORTAL_BLOCKED",
        "PORTAL_UNREACHABLE", "PORTAL_TIMEOUT", "LOGIN_QUEUE_FULL",
    )
    if error_code in {"LOGIN_QUEUE_FULL", "COLLEGE_NOT_ENABLED"}:
        status_code = 503
    elif error_code == "INVALID_COLLEGE":
        status_code = 400
    else:
        status_code = 502 if error_code in network_error_codes else 401
    return JSONResponse(
        status_code=status_code,
        content={
            "status": "error",
            "error_code": error_code,
            "message": message_map.get(error_code, "Login failed. Please verify your credentials and try again."),
        },
    )


def _login_poll_error_response(error_code: str) -> JSONResponse:
    """Return a transport-success envelope so CDN 502 pages cannot hide CORS."""
    import json

    response = _login_error_response(error_code)
    return JSONResponse(status_code=200, content=json.loads(response.body))


def _data_error_response(error_code: str, status_code: int = 502) -> JSONResponse:
    message_map = {
        "SESSION_EXPIRED": "Your session has expired. Please log in again.",
        "DATA_FETCH_FAILED": "Unable to load your data. Please try again later.",
        "PORTAL_DOWN": "The college portal is currently offline. Please try again later.",
        "PORTAL_OFFLINE": "The college portal server is not responding. It might be under maintenance.",
        "PORTAL_BLOCKED": "Access to the college portal was blocked. Please try again later.",
        "PORTAL_UNREACHABLE": "Unable to connect to the college portal. Please check your internet connection.",
        "PORTAL_TIMEOUT": "The college portal is taking too long to respond. It might be under heavy load. Please try again in a few minutes.",
        "MARKS_TABLE_NOT_FOUND": "Marks are not available right now for this semester.",
        "MARKS_ROWS_NOT_FOUND": "Marks are not available right now for this semester.",
        "MARKS_EMPTY_RESPONSE": "Portal returned an empty marks response. Please try again.",
        "MARKS_PAGE_PATHS_NOT_FOUND": "Marks page is currently unavailable on portal. Please try again later.",
        "MARKS_HTML_STRUCTURE_CHANGED": "Portal marks format changed. Please try again later.",
        "MARKS_PARSER_FAILURE": "Unable to parse marks data from portal right now.",
        "FACULTY_FETCH_TIMEOUT": "Faculty details are taking too long to load. Please try again.",
        "FACULTY_TABLE_NOT_FOUND": "Faculty details are not available right now.",
        "FEATURE_USAGE_TRACK_FAILED": "Unable to track feature usage right now.",
        "SEMESTER_SWITCH_MISMATCH": "Unable to switch semester on portal. Please retry.",
        "FEATURE_NOT_SUPPORTED": "This feature is not available for your college.",
        "EXAM_NOT_FOUND": "That examination is no longer available on the portal.",
    }
    return JSONResponse(
        status_code=status_code,
        content={
            "status": "error",
            "error_code": error_code,
            "message": message_map.get(error_code, "Unable to load your data. Please try again later."),
        },
    )


@router.post("/login", include_in_schema=False)
async def retired_synchronous_login():
    """Prevent callers from bypassing bounded async-login admission controls."""
    return JSONResponse(
        status_code=410,
        content={
            "status": "error",
            "error_code": "LOGIN_ENDPOINT_RETIRED",
            "message": "Use POST /login/start and poll GET /login/result.",
        },
    )


# ── Async login (bounded, process-local) ─────────────────────────────────────
# POST /login/start  → returns job_id immediately
# GET  /login/result?job_id=xxx → poll for result
# DELETE /login/jobs/{job_id} → cooperatively cancel abandoned work

from services.async_login_jobs import LoginAdmissionError, async_login_jobs


def _client_rate_key(request: Request) -> str:
    """Use Cloudflare's visitor IP instead of grouping users by edge POP."""
    connecting_ip = request.headers.get("cf-connecting-ip", "").strip()
    if connecting_ip:
        try:
            return ipaddress.ip_address(connecting_ip).compressed
        except ValueError:
            pass
    return request.client.host if request.client else "unknown"


@router.post("/login/start", status_code=202)
async def login_start(payload: LoginRequest, request: Request):
    """Admit a bounded async login job and return its polling ID."""
    ua = request.headers.get("user-agent", "")
    client_key = _client_rate_key(request)
    try:
        job_id = async_login_jobs.start(
            payload.roll_number,
            payload.password,
            ua,
            client_key,
            college_id=payload.college_id,
            keep_signed_in=payload.keep_signed_in,
        )
    except LoginAdmissionError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            headers={"Retry-After": str(exc.retry_after)},
            content={
                "status": "error",
                "error_code": exc.code,
                "message": "Too many login attempts are in progress. Please wait and try again.",
            },
        )
    return JSONResponse({"status": "pending", "job_id": job_id}, status_code=202)


@router.get("/login/result")
async def login_result(job_id: str):
    """Poll for a replayable result; terminal envelopes remain available briefly."""
    job = async_login_jobs.result(job_id)
    if job is None:
        return JSONResponse({"status": "not_found"}, status_code=404)
    if job["status"] == "pending":
        # "stage": "authenticated" tells the app the credentials were accepted,
        # so it can show the dashboard skeleton while attendance loads.
        pending = {"status": "pending"}
        if job.get("stage"):
            pending["stage"] = job["stage"]
        return JSONResponse(pending)
    if job["status"] == "success":
        return JSONResponse({
            "status": "success",
            "message": "Login successful",
            "data": job["data"],
        })
    if job["status"] == "cancelled":
        return JSONResponse(
            {"status": "error", "error_code": "LOGIN_CANCELLED", "message": "Login was cancelled."},
            status_code=200,
        )
    code = job.get("code") or "PORTAL_UNREACHABLE"
    if job["status"] == "network_error":
        code = _map_network_error_code(code)
    if job["status"] == "internal_error":
        return JSONResponse(
            {"status": "error", "error_code": "INTERNAL_ERROR", "message": "An unexpected error occurred."},
            status_code=200,
        )
    return _login_poll_error_response(code)


@router.delete("/login/jobs/{job_id}")
async def cancel_login(job_id: str):
    return JSONResponse({"status": "success", "cancelled": async_login_jobs.cancel(job_id)})


@router.post("/attendance", response_model=ApiResponse)
async def attendance(payload: AttendanceRequest):
    try:
        data = await run_in_threadpool(
            fetch_attendance_for_semester,
            payload.token,
            payload.semester_id,
            payload.program_id,
            payload.force_refresh,
        )
        return ApiResponse(status="success", message="Attendance fetched", data=data)
    except PortalAuthenticationError as exc:
        error_code = getattr(exc, "code", "SESSION_EXPIRED")
        logger.warning("Attendance auth failure [code=%s, detail=%s]", error_code, str(exc))
        if str(error_code).strip().upper().startswith("SESSION_EXPIRED"):
            return _data_error_response(error_code, status_code=401)
        return _data_error_response(error_code, status_code=502)
    except PortalNetworkError as exc:
        error_code = getattr(exc, "code", "DATA_FETCH_FAILED")
        mapped_code = _map_network_error_code(error_code)
        
        logger.exception("Attendance portal/network failure [code=%s, mapped=%s]", error_code, mapped_code)
        status_code = int(getattr(exc, "http_status", 502) or 502)
        if status_code < 400:
            status_code = 502
        return _data_error_response(mapped_code, status_code=status_code)
    except Exception:
        logger.exception("Unexpected attendance fetch error")
        return _data_error_response("DATA_FETCH_FAILED", status_code=500)


@router.post("/attendance/history", response_model=ApiResponse)
async def attendance_history(payload: AttendanceHistoryRequest):
    try:
        data = await run_in_threadpool(
            fetch_subject_history,
            payload.token,
            payload.semester_id,
            payload.date,
            payload.program_id,
        )
        return ApiResponse(status="success", message="Attendance history fetched", data=data)
    except PortalAuthenticationError as exc:
        error_code = getattr(exc, "code", "SESSION_EXPIRED")
        logger.warning("Attendance history auth failure [code=%s, detail=%s]", error_code, str(exc))
        if str(error_code).strip().upper().startswith("SESSION_EXPIRED"):
            return _data_error_response(error_code, status_code=401)
        return _data_error_response(error_code, status_code=502)
    except PortalNetworkError as exc:
        error_code = getattr(exc, "code", "DATA_FETCH_FAILED")
        mapped_code = _map_network_error_code(error_code)
        logger.exception("Attendance history portal/network failure [code=%s, mapped=%s]", error_code, mapped_code)
        status_code = int(getattr(exc, "http_status", 502) or 502)
        if status_code < 400:
            status_code = 502
        return _data_error_response(mapped_code, status_code=status_code)
    except Exception:
        logger.exception("Unexpected attendance history fetch error")
        return _data_error_response("DATA_FETCH_FAILED", status_code=500)


@router.post("/session/status", response_model=ApiResponse)
async def session_status(payload: SessionStatusRequest):
    try:
        data = await run_in_threadpool(
            get_session_status,
            payload.token,
        )
        return ApiResponse(status="success", message="Session status fetched", data=data)
    except Exception:
        logger.exception("Unexpected session status error")
        return JSONResponse(
            status_code=500,
            content={"status": "error", "error_code": "UNKNOWN_ERROR", "message": "Unable to load your data. Please try again later."},
        )


@router.post("/session/logout", response_model=ApiResponse)
async def session_logout(payload: SessionStatusRequest):
    data = await run_in_threadpool(logout_user, payload.token)
    return ApiResponse(status="success", message="Session revoked", data=data)


@router.post("/marks/consolidated", response_model=ApiResponse)
async def marks_consolidated(payload: AttendanceRequest):
    try:
        data = await run_in_threadpool(
            fetch_consolidated_marks,
            payload.token,
            payload.semester_id,
            payload.force_refresh,
            payload.program_id,
        )
        return ApiResponse(status="success", message="Consolidated marks fetched", data=data)
    except PortalAuthenticationError as exc:
        error_code = getattr(exc, "code", "SESSION_EXPIRED")
        logger.warning("Consolidated marks auth failure [code=%s, detail=%s]", error_code, str(exc))
        if str(error_code).strip().upper().startswith("SESSION_EXPIRED"):
            return _data_error_response(error_code, status_code=401)
        return _data_error_response(error_code, status_code=502)
    except PortalNetworkError as exc:
        error_code = getattr(exc, "code", "DATA_FETCH_FAILED")
        mapped_code = _map_network_error_code(error_code)
        transient_codes = {
            "MARKS_TABLE_NOT_FOUND",
            "MARKS_ROWS_NOT_FOUND",
            "MARKS_PAGE_PATHS_NOT_FOUND",
        }
        if str(error_code).strip().upper() in transient_codes:
            # Handled below with a controlled empty result; no traceback needed.
            logger.warning("Consolidated marks temporarily unavailable [code=%s]: %s", error_code, str(exc))
        else:
            logger.exception("Consolidated marks portal/network failure [code=%s, mapped=%s, detail=%s]", error_code, mapped_code, str(exc))
        if str(error_code).strip().upper() in transient_codes:
            return ApiResponse(
                status="success",
                message="Consolidated marks temporarily unavailable; returning controlled empty result",
                data={
                    "subjects": [],
                    "semesters": [],
                    "selected_semester": payload.semester_id,
                    "portal_error": {
                        "code": str(error_code).strip().upper(),
                        "message": str(exc),
                        "transient": True,
                    },
                },
            )
        status_code = int(getattr(exc, "http_status", 502) or 502)
        if status_code < 400:
            status_code = 502
        return _data_error_response(mapped_code, status_code=status_code)
    except Exception:
        logger.exception("Unexpected consolidated marks fetch error")
        return _data_error_response("DATA_FETCH_FAILED", status_code=500)


@router.post("/exams/mid", response_model=ApiResponse)
async def mid_examinations(payload: MidExamRequest):
    try:
        data = await run_in_threadpool(
            fetch_mid_examinations,
            payload.token,
            payload.exam_id,
            payload.force_refresh,
        )
        return ApiResponse(status="success", message="Mid examinations fetched", data=data)
    except PortalAuthenticationError as exc:
        error_code = getattr(exc, "code", "SESSION_EXPIRED")
        status_code = 401 if str(error_code).upper().startswith("SESSION_EXPIRED") else 502
        return _data_error_response(error_code, status_code=status_code)
    except PortalNetworkError as exc:
        error_code = getattr(exc, "code", "DATA_FETCH_FAILED")
        status_code = int(getattr(exc, "http_status", 502) or 502)
        if status_code < 400:
            status_code = 502
        return _data_error_response(error_code, status_code=status_code)
    except Exception:
        logger.exception("Unexpected mid examination fetch error")
        return _data_error_response("DATA_FETCH_FAILED", status_code=500)


@router.post("/grades/list", response_model=ApiResponse)
async def grade_list(payload: AttendanceRequest):
    try:
        data = await run_in_threadpool(
            fetch_grade_list,
            payload.token,
            payload.force_refresh,
        )
        return ApiResponse(status="success", message="Grade list fetched", data=data)
    except PortalAuthenticationError as exc:
        error_code = getattr(exc, "code", "SESSION_EXPIRED")
        logger.warning("Grade list auth failure [code=%s, detail=%s]", error_code, str(exc))
        if str(error_code).strip().upper().startswith("SESSION_EXPIRED"):
            return _data_error_response(error_code, status_code=401)
        return _data_error_response(error_code, status_code=502)
    except PortalNetworkError as exc:
        error_code = getattr(exc, "code", "DATA_FETCH_FAILED")
        mapped_code = _map_network_error_code(error_code)
        logger.exception("Grade list portal/network failure [code=%s, detail=%s]", error_code, str(exc))
        status_code = int(getattr(exc, "http_status", 502) or 502)
        if status_code < 400:
            status_code = 502
        return _data_error_response(mapped_code, status_code=status_code)
    except Exception:
        logger.exception("Unexpected grade list fetch error")
        return _data_error_response("DATA_FETCH_FAILED", status_code=500)


@router.post("/faculty/contacts", response_model=ApiResponse)
async def faculty_contacts(payload: AttendanceRequest):
    try:
        data = await run_in_threadpool(
            fetch_faculty_contacts,
            payload.token,
            payload.semester_id,
            payload.force_refresh,
            payload.program_id,
        )
        return ApiResponse(status="success", message="Faculty contacts fetched", data=data)
    except PortalAuthenticationError as exc:
        error_code = getattr(exc, "code", "SESSION_EXPIRED")
        logger.warning("Faculty contacts auth failure [code=%s, detail=%s]", error_code, str(exc))
        if str(error_code).strip().upper().startswith("SESSION_EXPIRED"):
            return _data_error_response(error_code, status_code=401)
        return _data_error_response(error_code, status_code=502)
    except PortalNetworkError as exc:
        error_code = getattr(exc, "code", "DATA_FETCH_FAILED")
        mapped_code = _map_network_error_code(error_code)
        logger.exception("Faculty contacts portal/network failure [code=%s, mapped=%s]", error_code, mapped_code)
        status_code = int(getattr(exc, "http_status", 502) or 502)
        if status_code < 400:
            status_code = 502
        return _data_error_response(mapped_code, status_code=status_code)
    except Exception:
        logger.exception("Unexpected faculty contacts fetch error")
        return _data_error_response("DATA_FETCH_FAILED", status_code=500)


@router.post("/feature-usage/track", response_model=ApiResponse)
async def feature_usage_track(payload: FeatureUsageEventRequest):
    try:
        data = await run_in_threadpool(
            track_feature_usage_event,
            payload.token,
            payload.feature_name,
            payload.action_type,
            payload.subject_code,
            payload.subject_name,
            payload.attendance_date,
        )
        return ApiResponse(status="success", message="Feature usage tracked", data=data)
    except PortalAuthenticationError as exc:
        error_code = getattr(exc, "code", "SESSION_EXPIRED")
        logger.warning("Feature usage track auth failure [code=%s, detail=%s]", error_code, str(exc))
        if str(error_code).strip().upper().startswith("SESSION_EXPIRED"):
            return _data_error_response(error_code, status_code=401)
        return _data_error_response(error_code, status_code=502)
    except Exception:
        logger.exception("Unexpected feature usage track error")
        return _data_error_response("FEATURE_USAGE_TRACK_FAILED", status_code=500)


@router.post("/feature-usage/mails-sent", response_model=ApiResponse)
async def feature_usage_mails_sent(payload: SessionStatusRequest):
    try:
        data = await run_in_threadpool(
            get_mails_sent,
            payload.token,
        )
        return ApiResponse(status="success", message="Mails sent count fetched", data=data)
    except PortalAuthenticationError as exc:
        error_code = getattr(exc, "code", "SESSION_EXPIRED")
        logger.warning("Mails sent count auth failure [code=%s, detail=%s]", error_code, str(exc))
        if str(error_code).strip().upper().startswith("SESSION_EXPIRED"):
            return _data_error_response(error_code, status_code=401)
        return _data_error_response(error_code, status_code=502)
    except Exception:
        logger.exception("Unexpected mails sent count error")
        return _data_error_response("DATA_FETCH_FAILED", status_code=500)


@router.post("/rating/submit", response_model=ApiResponse)
async def submit_rating_endpoint(payload: RatingRequest):
    from services.rating_service import submit_rating
    from services.session_store import session_store

    try:
        record = session_store.get(payload.token)
        if record is None:
            return _data_error_response("SESSION_EXPIRED", status_code=401)

        data = await run_in_threadpool(submit_rating, record.roll_number, payload.rating, getattr(record, "college_id", None))
        return ApiResponse(status="success", message="Rating submitted", data=data)
    except ValueError as exc:
        return JSONResponse(status_code=422, content={"status": "error", "message": str(exc)})
    except Exception:
        logger.exception("Unexpected rating submit error")
        return JSONResponse(status_code=500, content={"status": "error", "message": "Unable to submit rating"})


@router.post("/rating/get", response_model=ApiResponse)
async def get_rating_endpoint(payload: SessionStatusRequest):
    from services.rating_service import get_user_rating
    from services.session_store import session_store

    try:
        record = session_store.get(payload.token)
        if record is None:
            return _data_error_response("SESSION_EXPIRED", status_code=401)

        rating = await run_in_threadpool(get_user_rating, record.roll_number, getattr(record, "college_id", None))
        return ApiResponse(status="success", message="Rating fetched", data={"rating": rating})
    except Exception:
        logger.exception("Unexpected rating fetch error")
        return JSONResponse(status_code=500, content={"status": "error", "message": "Unable to fetch rating"})


@router.post("/attendance/streak", response_model=ApiResponse)
async def attendance_streak(payload: AttendanceRequest):
    try:
        data = await run_in_threadpool(
            calculate_attendance_streak,
            payload.token,
            payload.semester_id,
            payload.program_id,
        )
        return ApiResponse(status="success", message="Streak calculated", data=data)
    except PortalAuthenticationError as exc:
        error_code = getattr(exc, "code", "SESSION_EXPIRED")
        logger.warning("Streak calculation auth failure [code=%s]", error_code)
        if str(error_code).strip().upper().startswith("SESSION_EXPIRED"):
            return _data_error_response(error_code, status_code=401)
        return _data_error_response(error_code, status_code=502)
    except PortalNetworkError as exc:
        error_code = getattr(exc, "code", "DATA_FETCH_FAILED")
        mapped_code = _map_network_error_code(error_code)
        logger.exception("Streak calculation network failure [code=%s, mapped=%s]", error_code, mapped_code)
        status_code = int(getattr(exc, "http_status", 502) or 502)
        if status_code < 400:
            status_code = 502
        return _data_error_response(mapped_code, status_code=status_code)
    except Exception:
        logger.exception("Unexpected streak calculation error")
        return _data_error_response("DATA_FETCH_FAILED", status_code=500)


@router.get("/photo/{roll_number}")
async def proxy_student_photo(roll_number: str):
    """Proxy student photo from the college portal to avoid mixed-content blocking."""
    import os
    import requests as http_requests
    from fastapi.responses import Response

    normalized_roll = (roll_number or "").strip().upper()
    if not normalized_roll or len(normalized_roll) > 32:
        return JSONResponse(status_code=400, content={"status": "error", "message": "Invalid roll number"})

    portal_photo_base = os.getenv("PORTAL_PHOTO_BASE_URL", "http://111.93.16.209/photos")
    photo_url = f"{portal_photo_base}/{normalized_roll}.jpg"

    try:
        resp = http_requests.get(photo_url, timeout=10)
        if resp.status_code != 200:
            return JSONResponse(status_code=404, content={"status": "error", "message": "Photo not found"})

        content_type = resp.headers.get("Content-Type", "image/jpeg")
        return Response(
            content=resp.content,
            media_type=content_type,
            headers={"Cache-Control": "public, max-age=86400"},
        )
    except Exception:
        return JSONResponse(status_code=502, content={"status": "error", "message": "Unable to fetch photo"})
