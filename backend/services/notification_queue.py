"""
Notification Queue — Database-backed job queue for notification dispatch.

Provides enqueue/dequeue/process methods for asynchronous notification delivery.
Workers poll the queue and process jobs with configurable concurrency.

All datetime values are stored as timezone-aware UTC (datetime.now(timezone.utc))
to match the TIMESTAMPTZ columns in PostgreSQL (DateTime(timezone=True) in the
NotificationJob model). Comparisons between scheduled_at and the current time
work correctly because both sides are timezone-aware UTC.
"""

import json
import logging
import threading
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from db.models.notification_job import NotificationJob
from db.session import SessionLocal

logger = logging.getLogger(__name__)
_IST = ZoneInfo("Asia/Kolkata")


# Canonical UTC "now" — returns timezone-aware datetime for use with
# TIMESTAMPTZ columns in PostgreSQL (DateTime(timezone=True)).
def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _next_ist_midnight_utc(now_utc: datetime) -> datetime:
    """Return the next IST day boundary converted to UTC."""
    now_ist = now_utc.astimezone(_IST)
    next_midnight_ist = now_ist.replace(
        hour=0, minute=0, second=0, microsecond=0
    ) + timedelta(days=1)
    return next_midnight_ist.astimezone(timezone.utc)


def enqueue(
    job_type: str,
    payload: dict,
    target_roll: str | None = None,
    priority: int = 0,
    scheduled_at: datetime | None = None,
    max_attempts: int = 3,
    session=None,
) -> int:
    """Add a job to the notification queue. Returns the job ID.

    scheduled_at should be a UTC datetime (naive or timezone-aware).
    Naive datetimes are assumed to be UTC. When ``session`` is supplied, the
    caller owns the transaction and this function flushes without committing.
    """
    now = _utcnow()
    if scheduled_at is not None and scheduled_at.tzinfo is None:
        scheduled_at = scheduled_at.replace(tzinfo=timezone.utc)

    owns_session = session is None
    if owns_session:
        session = SessionLocal()
    try:
        job = NotificationJob(
            job_type=job_type,
            status="pending",
            payload=json.dumps(payload),
            target_roll=target_roll,
            priority=priority,
            max_attempts=max_attempts,
            scheduled_at=scheduled_at if scheduled_at is not None else now,
            created_at=now,
        )
        session.add(job)
        session.flush()
        job_id = job.id
        if owns_session:
            session.commit()
        return job_id
    except Exception:
        if owns_session:
            session.rollback()
        raise
    finally:
        if owns_session:
            session.close()


def enqueue_batch(jobs: list[dict], session=None) -> int:
    """Enqueue multiple jobs at once. Returns count enqueued.

    When ``session`` is supplied, the caller owns the transaction and this
    function flushes without committing.
    """
    if not jobs:
        return 0
    now = _utcnow()
    owns_session = session is None
    if owns_session:
        session = SessionLocal()
    try:
        for job_data in jobs:
            sa = job_data.get("scheduled_at")
            if sa is not None:
                if sa.tzinfo is None:
                    sa = sa.replace(tzinfo=timezone.utc)
            else:
                sa = now
            job = NotificationJob(
                job_type=job_data["job_type"],
                status="pending",
                payload=json.dumps(job_data.get("payload", {})),
                target_roll=job_data.get("target_roll"),
                priority=job_data.get("priority", 0),
                max_attempts=job_data.get("max_attempts", 3),
                scheduled_at=sa,
                created_at=now,
            )
            session.add(job)
        session.flush()
        if owns_session:
            session.commit()
        return len(jobs)
    except Exception:
        if owns_session:
            session.rollback()
        raise
    finally:
        if owns_session:
            session.close()


def claim_pending_jobs(batch_size: int = 10, job_types: list[str] | None = None) -> list[dict]:
    """
    Claim up to batch_size pending jobs whose scheduled_at has arrived.
    Returns list of job dicts with id, job_type, payload, target_roll.

    Uses SELECT FOR UPDATE SKIP LOCKED on PostgreSQL for safe concurrent access.
    Falls back to a plain query on SQLite (single-threaded dev use only).
    """
    from db.session import IS_POSTGRES
    now = _utcnow()
    with SessionLocal() as session:
        query = (
            session.query(NotificationJob)
            .filter(NotificationJob.status == "pending")
            .filter(NotificationJob.scheduled_at <= now)
        )
        if job_types:
            query = query.filter(NotificationJob.job_type.in_(job_types))

        query = query.order_by(NotificationJob.priority.desc(), NotificationJob.scheduled_at).limit(batch_size)

        if IS_POSTGRES:
            query = query.with_for_update(skip_locked=True)

        jobs = query.all()

        claimed = []
        for job in jobs:
            job.started_at = now
            job.attempts += 1
            try:
                payload = json.loads(job.payload)
            except (json.JSONDecodeError, TypeError, UnicodeDecodeError) as exc:
                # A poison payload must not roll back or starve the rest of the
                # claimed batch. It can never become valid through retrying.
                job.status = "failed"
                job.completed_at = now
                job.last_error = f"Malformed queue payload JSON: {exc}"[:1000]
                logger.error("Notification job %d has malformed JSON; marked failed", job.id)
                continue

            job.status = "processing"
            claimed.append({
                "id": job.id,
                "job_type": job.job_type,
                "payload": payload,
                "target_roll": job.target_roll,
                "attempts": job.attempts,
                "max_attempts": job.max_attempts,
            })
        session.commit()

    return claimed


def mark_done(job_id: int) -> None:
    """Mark a job as successfully completed."""
    with SessionLocal() as session:
        job = session.query(NotificationJob).filter(NotificationJob.id == job_id).one_or_none()
        if job:
            job.status = "done"
            job.completed_at = _utcnow()
            session.commit()


def mark_failed(job_id: int, error: str, can_retry: bool = True) -> None:
    """Mark a job as failed. If retries remain and can_retry, requeue with exponential backoff."""
    with SessionLocal() as session:
        job = session.query(NotificationJob).filter(NotificationJob.id == job_id).one_or_none()
        if job:
            job.last_error = error[:1000]
            if can_retry and job.attempts < job.max_attempts:
                # Exponential backoff: 30s, 120s, 480s
                delay_seconds = 30 * (4 ** (job.attempts - 1))
                job.status = "pending"
                job.scheduled_at = _utcnow() + timedelta(seconds=delay_seconds)
            else:
                job.status = "failed"
                job.completed_at = _utcnow()
            session.commit()


def get_queue_stats() -> dict:
    """Get queue health statistics for admin monitoring."""
    with SessionLocal() as session:
        from sqlalchemy import func
        stats = (
            session.query(NotificationJob.status, func.count(NotificationJob.id))
            .group_by(NotificationJob.status)
            .all()
        )
        result = {row[0]: row[1] for row in stats}
        return {
            "pending": result.get("pending", 0),
            "processing": result.get("processing", 0),
            "done": result.get("done", 0),
            "failed": result.get("failed", 0),
            "cancelled": result.get("cancelled", 0),
            "total": sum(result.values()),
        }


def cancel_pending_timetable_jobs_for_today() -> int:
    """
    Cancel all pending push_send jobs for today that were scheduled by the
    timetable reminder engine (category 'timetable' or 'digest') and have not
    yet been claimed by the worker (status='pending', scheduled_at > now).

    Called when a new timetable notice is scraped mid-day so stale reminders
    built from the old schedule are replaced with fresh ones.

    Returns the number of jobs cancelled.
    """
    now = _utcnow()
    next_ist_midnight_utc = _next_ist_midnight_utc(now)

    with SessionLocal() as session:
        # Identify timetable/digest jobs by payload and constrain future jobs
        # to the current IST calendar day, expressed as UTC DB boundaries.
        jobs = (
            session.query(NotificationJob)
            .filter(
                NotificationJob.job_type == "push_send",
                NotificationJob.status == "pending",
                NotificationJob.scheduled_at > now,
                NotificationJob.scheduled_at < next_ist_midnight_utc,
            )
            .all()
        )

        cancelled = 0
        for job in jobs:
            try:
                payload = json.loads(job.payload)
                category = (payload.get("notification") or {}).get("category", "")
                if category in ("timetable", "digest"):
                    job.status = "cancelled"
                    job.completed_at = now
                    cancelled += 1
            except (json.JSONDecodeError, TypeError, AttributeError):
                continue

        if cancelled > 0:
            session.commit()

    logger.info(
        "cancel_pending_timetable_jobs_for_today: cancelled %d stale jobs", cancelled
    )
    return cancelled


def cancel_pending_timetable_jobs_for_roll_today(roll_number: str) -> int:
    """
    Cancel all pending timetable/digest push_send jobs scheduled for TODAY
    for a specific student (roll_number). Used by /push/schedule-my-reminders
    to prevent duplicate reminders when the endpoint is called more than once
    or after the 5:30 AM scheduler has already run.

    Returns the number of jobs cancelled.
    """
    now = _utcnow()
    next_ist_midnight_utc = _next_ist_midnight_utc(now)

    with SessionLocal() as session:
        jobs = (
            session.query(NotificationJob)
            .filter(
                NotificationJob.job_type == "push_send",
                NotificationJob.status == "pending",
                NotificationJob.target_roll == roll_number,
                NotificationJob.scheduled_at > now,
                NotificationJob.scheduled_at < next_ist_midnight_utc,
            )
            .all()
        )

        cancelled = 0
        for job in jobs:
            try:
                payload = json.loads(job.payload)
                category = (payload.get("notification") or {}).get("category", "")
                if category in ("timetable", "digest"):
                    job.status = "cancelled"
                    job.completed_at = now
                    cancelled += 1
            except (json.JSONDecodeError, TypeError, AttributeError):
                continue

        if cancelled > 0:
            session.commit()

    logger.info(
        "cancel_pending_timetable_jobs_for_roll_today: cancelled %d stale jobs for %s",
        cancelled, roll_number,
    )
    return cancelled


def cleanup_old_jobs(days: int = 7) -> int:
    """Remove completed/failed/cancelled jobs older than N days."""
    cutoff = _utcnow() - timedelta(days=days)
    with SessionLocal() as session:
        deleted = (
            session.query(NotificationJob)
            .filter(NotificationJob.status.in_(["done", "failed", "cancelled"]))
            .filter(NotificationJob.created_at < cutoff)
            .delete(synchronize_session=False)
        )
        session.commit()
        return deleted


def reclaim_stale_processing_jobs(stale_minutes: int = 10) -> int:
    """
    Reclaim jobs stuck in 'processing' status for longer than stale_minutes.
    These are jobs where the worker thread crashed mid-delivery. Reset them
    to 'pending' so they get retried.
    """
    cutoff = _utcnow() - timedelta(minutes=stale_minutes)
    with SessionLocal() as session:
        stale_jobs = (
            session.query(NotificationJob)
            .filter(
                NotificationJob.status == "processing",
                NotificationJob.started_at < cutoff,
            )
            .all()
        )
        reclaimed = 0
        for job in stale_jobs:
            if job.attempts < job.max_attempts:
                job.status = "pending"
                job.scheduled_at = _utcnow()
                reclaimed += 1
            else:
                job.status = "failed"
                job.last_error = "Reclaimed after stale processing timeout"
                job.completed_at = _utcnow()
                reclaimed += 1
        session.commit()
        return reclaimed
