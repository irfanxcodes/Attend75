"""Dashboard posts router (club events and messages for the dashboard slot).

POST /dashboard-posts                       a student sends a club event or a message; it waits for an admin
POST /dashboard-posts/live                  the approved event and message for the student's college
GET  /admin/dashboard-posts                 waiting, live and past posts for one college
POST /admin/dashboard-posts/{id}/{action}   approve, reject or remove

Student tokens travel in JSON bodies, never in URLs, so they stay out of access logs.
"""
import logging

from fastapi import APIRouter, Depends, Path, Query
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from services import dashboard_post_service as posts
from services.admin_service import require_admin_user
from services.college_scope import college_of, session_college
from services.session_store import session_store

router = APIRouter(tags=["dashboard-posts"])
logger = logging.getLogger(__name__)


class DashboardPostRequest(BaseModel):
    token: str = Field(..., min_length=1, max_length=200)
    kind: str = Field(..., max_length=16)
    club: str | None = Field(default=None, max_length=300)
    title: str | None = Field(default=None, max_length=300)
    date: str | None = Field(default=None, max_length=20)
    start_time: str | None = Field(default=None, max_length=8)
    end_time: str | None = Field(default=None, max_length=8)
    place: str | None = Field(default=None, max_length=300)
    details: str | None = Field(default=None, max_length=1200)
    show_until: str | None = Field(default=None, max_length=40)
    text: str | None = Field(default=None, max_length=1200)
    anonymous: bool = False


class LivePostsRequest(BaseModel):
    token: str | None = Field(default=None, max_length=200)
    # Used only when there is no live session (guest mode): the posts are
    # public to every student of a college.
    college_id: str | None = Field(default=None, max_length=16)


def _error(status_code: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"status": "error", "error_code": code, "message": message})


async def _run(fn, *args):
    try:
        data = await run_in_threadpool(fn, *args)
    except posts.PostError as exc:
        return _error(exc.status_code, exc.code, exc.message)
    except Exception:
        logger.exception("Dashboard post request failed")
        return _error(500, "INTERNAL_ERROR", "Something went wrong. Please try again.")
    return {"status": "success", "message": "ok", "data": data}


@router.post("/dashboard-posts")
async def send_dashboard_post(payload: DashboardPostRequest):
    record = session_store.get(payload.token.strip())
    if record is None:
        return _error(401, "SESSION_EXPIRED", "Your session has expired. Please log in again.")
    return await _run(posts.create_post, record, payload.model_dump(exclude={"token"}))


@router.post("/dashboard-posts/live")
async def live_dashboard_posts(payload: LivePostsRequest):
    record = session_store.get(payload.token.strip()) if payload.token else None
    college_id = session_college(record) if record else college_of(payload.college_id)
    return await _run(posts.live_posts, college_id)


@router.get("/admin/dashboard-posts")
async def admin_dashboard_posts(
    _: dict = Depends(require_admin_user),
    college_id: str = Query(default="icfai", pattern="^(icfai|cmr)$"),
):
    return await _run(posts.admin_posts, college_id)


@router.post("/admin/dashboard-posts/{post_id}/{action}")
async def admin_decide_dashboard_post(
    post_id: int,
    action: str = Path(..., pattern="^(approve|reject|remove)$"),
    _: dict = Depends(require_admin_user),
    college_id: str = Query(default="icfai", pattern="^(icfai|cmr)$"),
):
    return await _run(posts.decide, post_id, college_id, action)
