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
from routers.studyme import router as studyme_router
from routers.workspace import router as workspace_router  # StudyMe 2.0
from routers.internal import router as internal_router
from routers.portal_proxy import router as portal_proxy_router
from routers.portal_helper import router as portal_helper_router
from services.request_metrics import observe_request

app = FastAPI(title="Attend75 Backend", version="0.1.0")
logger = logging.getLogger("attend75.request")


def _backfill_notification_sent_at() -> None:
    """
    One-time startup fix: stamp notification_sent_at = now on every notice row
    that still has it NULL. These are notices that were scraped/processed before
    the push notification system existed, or were previously in a failed state.
    Without this, the dispatcher would see them as unsent and fire notifications
    for all of them on the next scrape cycle.
    Also cancels any pending 'timetable' category jobs scheduled for late evening
    (the old 9 PM tomorrow-preview feature that was removed to reduce spam).
    """
    try:
        from datetime import datetime, timezone, timedelta
        from db.session import SessionLocal
        from db.models.notice import Notice
        from db.models.notification_job import NotificationJob
        import json
        now = datetime.utcnow()
        now_utc = datetime.now(timezone.utc)
        with SessionLocal() as session:
            # Backfill notification_sent_at
            updated = (
                session.query(Notice)
                .filter(Notice.notification_sent_at.is_(None))
                .update({"notification_sent_at": now}, synchronize_session=False)
            )
            # Cancel any pending tomorrow-preview jobs (scheduled between 3 PM and midnight UTC,
            # which is 8:30 PM to 5:30 AM IST — the old evening slot).
            evening_start = now_utc.replace(hour=15, minute=0, second=0, microsecond=0)
            evening_end = now_utc.replace(hour=23, minute=59, second=59, microsecond=0)
            pending_evening = (
                session.query(NotificationJob)
                .filter(
                    NotificationJob.job_type == "push_send",
                    NotificationJob.status == "pending",
                    NotificationJob.scheduled_at >= evening_start,
                    NotificationJob.scheduled_at <= evening_end,
                )
                .all()
            )
            cancelled_preview = 0
            for job in pending_evening:
                try:
                    payload = json.loads(job.payload)
                    category = (payload.get("notification") or {}).get("category", "")
                    title = (payload.get("notification") or {}).get("title", "")
                    # Cancel only the "tomorrow preview" jobs (title starts with "📅 Tomorrow:")
                    if category == "timetable" and "Tomorrow" in title:
                        job.status = "cancelled"
                        job.completed_at = now_utc
                        cancelled_preview += 1
                except Exception:
                    continue
            session.commit()
        log = logging.getLogger(__name__)
        if updated:
            log.info("Startup: stamped notification_sent_at on %d existing notices (one-time backfill)", updated)
        if cancelled_preview:
            log.info("Startup: cancelled %d stale tomorrow-preview timetable jobs", cancelled_preview)
    except Exception as exc:
        logging.getLogger(__name__).warning("Startup backfill failed (non-fatal): %s", exc)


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
    configured_workers = int(os.getenv("WEB_CONCURRENCY", "1") or "1")
    if configured_workers != 1:
        logging.getLogger(__name__).warning(
            "Guest portal sessions are process-local; run exactly one Uvicorn worker (WEB_CONCURRENCY=1)."
        )
    # One-time cleanup: stamp notification_sent_at on all existing notices that
    # have it NULL. These are notices that existed before the notification system
    # or were previously failed/retried — they should never trigger new alerts.
    _backfill_notification_sent_at()
    # Start the notice scheduler (30-min background refresh)
    from services.notice_scheduler import notice_scheduler
    notice_scheduler.start()
    # Start the retention cleanup scheduler (daily)
    from services.retention_service import retention_scheduler
    retention_scheduler.start()
    # Start the push notification delivery worker
    from services.push_worker import push_worker
    push_worker.start()
    # Start the deadline reminder scheduler (daily 7:00 AM IST)
    from services.deadline_service import deadline_scheduler
    deadline_scheduler.start()
    # Start the timetable reminder scheduler (daily 5:30 AM IST)
    from services.timetable_reminder_engine import timetable_reminder_scheduler
    timetable_reminder_scheduler.start()
    # Start the weekly summary scheduler (Monday 9:00 AM IST)
    from services.weekly_summary_service import weekly_summary_scheduler
    weekly_summary_scheduler.start()
    # Start the storage health check scheduler (Monday 9:30 AM IST)
    from services.storage_health_scheduler import storage_health_scheduler
    storage_health_scheduler.start()
    # Start the nudge scheduler (daily 10:00 AM IST)
    from services.nudge_service import nudge_scheduler
    nudge_scheduler.start()
    # Start the background attendance fetcher (every 6 hours)
    from services.background_fetcher import background_fetch_scheduler
    background_fetch_scheduler.start()


@app.on_event("shutdown")
async def shutdown_event() -> None:
    from services.notice_scheduler import notice_scheduler
    notice_scheduler.stop()
    from services.retention_service import retention_scheduler
    retention_scheduler.stop()
    from services.storage_health_scheduler import storage_health_scheduler
    storage_health_scheduler.stop()
    from services.push_worker import push_worker
    push_worker.stop()
    from services.deadline_service import deadline_scheduler
    deadline_scheduler.stop()
    from services.timetable_reminder_engine import timetable_reminder_scheduler
    timetable_reminder_scheduler.stop()
    from services.weekly_summary_service import weekly_summary_scheduler
    weekly_summary_scheduler.stop()
    from services.nudge_service import nudge_scheduler
    nudge_scheduler.stop()
    from services.background_fetcher import background_fetch_scheduler
    background_fetch_scheduler.stop()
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
app.include_router(studyme_router)

# Serve uploaded ad media (images/videos) as static files
_uploads_dir = Path(__file__).resolve().parent / "uploads"
_uploads_dir.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(_uploads_dir)), name="uploads")

# Serve locally rendered slide images (dev mode — in prod, images are served from R2)
_slide_images_dir = _uploads_dir / "slide_images"
_slide_images_dir.mkdir(parents=True, exist_ok=True)
app.mount("/slide-images", StaticFiles(directory=str(_slide_images_dir)), name="slide-images")
