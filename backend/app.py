import os
import time
import logging

from dotenv import load_dotenv
load_dotenv()

# Configure logging so all modules (including push_worker, subscription_manager) output to console
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)

from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi import Request
from fastapi.staticfiles import StaticFiles

from db.session import init_database
from routers.advertisement import router as advertisement_router
from routers.jewel_box import router as jewel_box_router
from routers.arcade import router as arcade_router
from routers.auth import router as auth_router
from routers.admin import router as admin_router
from routers.feedback import router as feedback_router
from routers.firebase_auth import router as firebase_auth_router
from routers.handout import router as handout_router
from routers.lesson import router as lesson_router
from routers.notes import router as notes_router
from routers.notices import router as notices_router
from routers.push import router as push_router
from routers.premium import router as premium_router
from routers.support import router as support_router
from routers.circle import router as circle_router
from routers.city import router as city_router
from routers.dashboard_posts import router as dashboard_posts_router
from routers.studyme import router as studyme_router
from routers.workspace import router as workspace_router  # StudyMe 2.0
from routers.internal import router as internal_router
from routers.portal_proxy import router as portal_proxy_router
from routers.portal_helper import router as portal_helper_router
from services.request_metrics import observe_request

app = FastAPI(title="Attend75 Backend", version="0.1.0")
logger = logging.getLogger("attend75.request")


def _prepare_notification_dispatch_marker() -> None:
    """Migrate legacy notices once without turning dispatch failures into spam.

    Notices with ``processing_version < 2`` predate the atomic dispatch gate.
    Completed legacy notices are stamped once so they are never broadcast.
    Failed legacy notices get the new version marker but no stamp, allowing a
    safe retry. Version 2+ dispatch failures keep a NULL stamp and are retried.
    """
    try:
        import json
        from datetime import datetime, timezone
        from db.models.notice import Notice
        from db.models.notification_job import NotificationJob
        from db.session import SessionLocal

        now_utc = datetime.now(timezone.utc)
        with SessionLocal() as session:
            legacy_notices = (
                session.query(Notice)
                .filter(Notice.processing_version < 2)
                .all()
            )
            stamped_legacy = 0
            for notice in legacy_notices:
                if (
                    notice.processing_status == "done"
                    and notice.notification_sent_at is None
                ):
                    notice.notification_sent_at = now_utc
                    stamped_legacy += 1
                notice.processing_version = 2
                notice.updated_at = now_utc

            pending_jobs = (
                session.query(NotificationJob)
                .filter(
                    NotificationJob.job_type == "push_send",
                    NotificationJob.status == "pending",
                )
                .all()
            )
            # Only class reminders and the weekly summary are delivered
            # (services/notification_policy.py). Cancel anything else still
            # queued from before this deploy so the queue reflects that.
            from services.notification_policy import is_enabled
            cancelled_preview = 0
            for job in pending_jobs:
                try:
                    payload = json.loads(job.payload)
                    notification = payload.get("notification") or {}
                except (json.JSONDecodeError, TypeError, AttributeError):
                    continue
                if not is_enabled(notification):
                    job.status = "cancelled"
                    job.completed_at = now_utc
                    job.last_error = "Notification kind turned off"
                    cancelled_preview += 1
            session.commit()

        if legacy_notices or stamped_legacy or cancelled_preview:
            logging.getLogger(__name__).info(
                "Startup notification migration: legacy_notices=%d stamped=%d cancelled_turned_off=%d",
                len(legacy_notices),
                stamped_legacy,
                cancelled_preview,
            )
    except Exception as exc:
        logging.getLogger(__name__).warning(
            "Startup notification migration failed (non-fatal): %s", exc
        )


def _cors_origins() -> list[str]:
    raw = os.getenv("CORS_ALLOW_ORIGINS", "").strip()
    if raw:
        return [origin.strip() for origin in raw.split(",") if origin.strip()]

    return [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]


def _cors_origin_regex() -> str:
    raw = os.getenv("CORS_ALLOW_ORIGIN_REGEX", "").strip()
    if raw:
        return raw

    # Local development: allow localhost and 127.0.0.1 across dev ports.
    return r"https?://(localhost|127\.0\.0\.1)(:\d+)?$"


@app.on_event("startup")
async def startup_event() -> None:
    init_database()
    # Confirm the password key is the one saved passwords were locked with
    # (saving passwords is switched off if not), then drop expired sessions.
    from services.credential_key_guard import check_credential_key
    from services.app_session_persistence import delete_expired_sessions
    key_status = check_credential_key()
    expired_sessions = delete_expired_sessions()
    logging.getLogger(__name__).info(
        "Startup: credential key check=%s, removed %d expired saved sessions", key_status, expired_sessions,
    )
    configured_workers = int(os.getenv("WEB_CONCURRENCY", "1") or "1")
    # Migrate legacy notices once and remove obsolete preview jobs.
    _prepare_notification_dispatch_marker()
    if configured_workers != 1:
        logging.getLogger(__name__).error(
            "Notification schedulers disabled because WEB_CONCURRENCY=%s. Run one backend worker to enable them safely.",
            configured_workers,
        )
        return

    from services.study_compilation_service import worker as study_compilation_worker
    study_compilation_worker.start()

    # Run retention once safely at startup, then continue daily.
    from services.retention_service import retention_scheduler, run_retention_cleanup
    history_deleted, queue_deleted = run_retention_cleanup()
    logging.getLogger(__name__).info(
        "Startup retention: deleted %d notification_history rows and %d queue jobs",
        history_deleted,
        queue_deleted,
    )
    retention_scheduler.start()
    # Start the notice scheduler (immediate cycle, then every 30 minutes).
    from services.notice_scheduler import notice_scheduler
    notice_scheduler.start()
    # Start the push notification delivery worker
    from services.push_worker import push_worker
    push_worker.start()
    # Push notifications are limited to class reminders and the weekly summary
    # (services/notification_policy.py). The background attendance fetch is not
    # started; notice, deadline, attendance, nudge and marks alerts were removed.
    # Start the timetable reminder scheduler (daily 5:30 AM IST)
    from services.timetable_reminder_engine import timetable_reminder_scheduler
    timetable_reminder_scheduler.start()
    # Start the weekly summary scheduler (Monday 9:00 AM IST)
    from services.weekly_summary_service import weekly_summary_scheduler
    weekly_summary_scheduler.start()
    # Start the storage health check scheduler (Monday 9:30 AM IST)
    from services.storage_health_scheduler import storage_health_scheduler
    storage_health_scheduler.start()


@app.on_event("shutdown")
async def shutdown_event() -> None:
    from services.study_compilation_service import worker as study_compilation_worker
    study_compilation_worker.stop()
    from services.notice_scheduler import notice_scheduler
    notice_scheduler.stop()
    from services.retention_service import retention_scheduler
    retention_scheduler.stop()
    from services.storage_health_scheduler import storage_health_scheduler
    storage_health_scheduler.stop()
    from services.push_worker import push_worker
    push_worker.stop()
    from services.timetable_reminder_engine import timetable_reminder_scheduler
    timetable_reminder_scheduler.stop()
    from services.weekly_summary_service import weekly_summary_scheduler
    weekly_summary_scheduler.stop()
    from services.async_login_jobs import async_login_jobs
    async_login_jobs.shutdown()

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_origin_regex=_cors_origin_regex(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Ensure CORS headers are present on all error responses.
# FastAPI's exception handlers run before CORS middleware so errors lack CORS headers.
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    from fastapi.responses import JSONResponse
    origin = request.headers.get("origin", "")
    allowed = _cors_origins()
    cors_origin = origin if origin in allowed else (allowed[0] if allowed else "*")
    return JSONResponse(
        status_code=502,
        content={"status": "error", "error_code": "INTERNAL_ERROR", "message": "An unexpected error occurred."},
        headers={"Access-Control-Allow-Origin": cors_origin, "Access-Control-Allow-Credentials": "true"},
    )


@app.middleware("http")
async def request_timing_middleware(request: Request, call_next):
    started = time.perf_counter()
    response = await call_next(request)
    duration_ms = round((time.perf_counter() - started) * 1000, 2)
    observe_request(path=request.url.path, status_code=response.status_code, duration_ms=duration_ms)

    logger.info(
        "request path=%s method=%s status=%s duration_ms=%s",
        request.url.path,
        request.method,
        response.status_code,
        duration_ms,
    )
    return response


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_, exc: RequestValidationError):
    first_error = exc.errors()[0] if exc.errors() else {}
    message = first_error.get("msg", "Invalid input")
    location = first_error.get("loc", [])
    field_name = location[-1] if location else None

    if field_name and message.lower() == "field required":
        if field_name == "roll_number":
            message = "roll_number (or username) is required"
        else:
            message = f"{field_name} is required"

    return JSONResponse(
        status_code=422,
        content={"status": "error", "message": message},
    )


@app.get("/health")
async def health_check():
    return {"status": "success", "message": "Backend is running", "data": {}}


app.include_router(auth_router)
app.include_router(admin_router)
app.include_router(internal_router)
app.include_router(portal_proxy_router)
app.include_router(portal_helper_router)
app.include_router(advertisement_router)
app.include_router(jewel_box_router)
app.include_router(arcade_router)
app.include_router(feedback_router)
app.include_router(firebase_auth_router)
app.include_router(handout_router)
app.include_router(lesson_router)
app.include_router(notes_router)       # Notes Solver
app.include_router(workspace_router)   # StudyMe 2.0 Canvas endpoints
app.include_router(notices_router)
app.include_router(push_router)
app.include_router(premium_router)
app.include_router(support_router)
app.include_router(circle_router)
app.include_router(city_router)
app.include_router(dashboard_posts_router)
app.include_router(studyme_router)

# Serve uploaded ad media (images/videos) as static files
_uploads_dir = Path(__file__).resolve().parent / "uploads"
_uploads_dir.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(_uploads_dir)), name="uploads")

# Serve locally rendered slide images (dev mode — in prod, images are served from R2)
_slide_images_dir = _uploads_dir / "slide_images"
_slide_images_dir.mkdir(parents=True, exist_ok=True)
app.mount("/slide-images", StaticFiles(directory=str(_slide_images_dir)), name="slide-images")
