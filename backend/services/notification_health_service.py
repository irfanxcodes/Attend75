"""Truthful push notification health metrics for the admin panel."""

import logging
import os
from datetime import datetime, timedelta, timezone

from sqlalchemy import func

from db.models.notification_history import NotificationHistory
from db.models.notification_job import NotificationJob
from db.models.push_subscription import PushSubscription
from db.session import SessionLocal
from services.notification_queue import get_queue_stats
from services.push_worker import push_worker

logger = logging.getLogger(__name__)


def _iso(value) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _usable_subscription_filters():
    return (
        PushSubscription.roll_number.isnot(None),
        func.trim(PushSubscription.roll_number) != "",
        PushSubscription.endpoint.isnot(None),
        func.trim(PushSubscription.endpoint) != "",
        PushSubscription.p256dh_key.isnot(None),
        func.trim(PushSubscription.p256dh_key) != "",
        PushSubscription.auth_key.isnot(None),
        func.trim(PushSubscription.auth_key) != "",
    )


def get_push_notification_health() -> dict:
    queue_stats = get_queue_stats()
    now = datetime.now(timezone.utc)
    one_hour_ago = now - timedelta(hours=1)
    one_day_ago = now - timedelta(hours=24)
    two_days_ago = now - timedelta(hours=48)
    seven_days_ago = now - timedelta(days=7)

    vapid_public_key = os.getenv("VAPID_PUBLIC_KEY", "")
    vapid_private_key = os.getenv("VAPID_PRIVATE_KEY", "")
    vapid_contact_email = os.getenv("VAPID_CONTACT_EMAIL", "")
    vapid_warnings = []
    if not vapid_public_key:
        vapid_warnings.append("VAPID_PUBLIC_KEY is not set — Web Push delivery will fail")
    if not vapid_private_key:
        vapid_warnings.append("VAPID_PRIVATE_KEY is not set — Web Push delivery will fail")
    if not vapid_contact_email:
        vapid_warnings.append("VAPID_CONTACT_EMAIL is not set — using the default contact")

    fcm_service_account = os.getenv("FIREBASE_SERVICE_ACCOUNT_FILE", "")
    fcm_warnings = []
    if not fcm_service_account:
        fcm_warnings.append(
            "FIREBASE_SERVICE_ACCOUNT_FILE is not set — Android FCM delivery is unavailable; Web Push fallback remains available"
        )

    runtime = push_worker.runtime_status()
    worker_alive = bool(
        runtime["running"]
        and runtime["live_worker_threads"] == runtime["configured_threads"]
        and runtime["reaper_alive"]
    )
    worker_warning = ""
    if not worker_alive:
        worker_warning = "Push worker or stale-job reaper is not running"

    with SessionLocal() as session:
        last_sent_at = (
            session.query(func.max(NotificationHistory.created_at))
            .filter(NotificationHistory.delivery_status == "sent")
            .scalar()
        )
        sent_last_hour = int(
            session.query(func.count(NotificationHistory.id))
            .filter(
                NotificationHistory.delivery_status == "sent",
                NotificationHistory.created_at >= one_hour_ago,
            )
            .scalar() or 0
        )
        sent_last_24h = int(
            session.query(func.count(NotificationHistory.id))
            .filter(
                NotificationHistory.delivery_status == "sent",
                NotificationHistory.created_at >= one_day_ago,
            )
            .scalar() or 0
        )
        failed_last_24h = int(
            session.query(func.count(NotificationHistory.id))
            .filter(
                NotificationHistory.delivery_status == "failed",
                NotificationHistory.created_at >= one_day_ago,
            )
            .scalar() or 0
        )
        completed_jobs_last_24h = int(
            session.query(func.count(NotificationJob.id))
            .filter(
                NotificationJob.job_type == "push_send",
                NotificationJob.status == "done",
                NotificationJob.completed_at >= one_day_ago,
            )
            .scalar() or 0
        )
        partial_failed_jobs_last_24h = int(
            session.query(func.count(NotificationJob.id))
            .filter(
                NotificationJob.job_type == "push_send",
                NotificationJob.status == "partial_failed",
                NotificationJob.completed_at >= one_day_ago,
            )
            .scalar() or 0
        )
        due_pending_count = int(
            session.query(func.count(NotificationJob.id))
            .filter(
                NotificationJob.job_type == "push_send",
                NotificationJob.status == "pending",
                NotificationJob.scheduled_at <= now,
            )
            .scalar() or 0
        )

        recent_failures = (
            session.query(NotificationJob)
            .filter(
                NotificationJob.status.in_(("failed", "partial_failed")),
                NotificationJob.job_type == "push_send",
                func.coalesce(NotificationJob.completed_at, NotificationJob.created_at) >= two_days_ago,
            )
            .order_by(func.coalesce(NotificationJob.completed_at, NotificationJob.created_at).desc())
            .limit(20)
            .all()
        )
        failed_jobs = [
            {
                "id": job.id,
                "status": job.status,
                "target_roll": job.target_roll,
                "last_error": job.last_error,
                "attempts": job.attempts,
                "max_attempts": job.max_attempts,
                "created_at": _iso(job.created_at),
                "failed_at": _iso(job.completed_at or job.created_at),
            }
            for job in recent_failures
        ]

        upcoming = (
            session.query(NotificationJob)
            .filter(
                NotificationJob.status == "pending",
                NotificationJob.job_type == "push_send",
                NotificationJob.scheduled_at > now,
            )
            .order_by(NotificationJob.scheduled_at)
            .limit(10)
            .all()
        )
        pending_jobs = [
            {
                "id": job.id,
                "target_roll": job.target_roll,
                "scheduled_at": _iso(job.scheduled_at),
                "created_at": _iso(job.created_at),
            }
            for job in upcoming
        ]

        history_rows = (
            session.query(
                NotificationHistory.category,
                NotificationHistory.delivery_status,
                NotificationHistory.priority,
            )
            .filter(
                NotificationHistory.created_at >= seven_days_ago,
                NotificationHistory.delivery_status.in_(("sent", "failed")),
            )
            .all()
        )
        history_by_category = {}
        for row in history_rows:
            category = row.category or "unknown"
            stats = history_by_category.setdefault(
                category,
                {"attempts": 0, "sent": 0, "failed": 0, "high_priority": 0},
            )
            stats["attempts"] += 1
            if row.delivery_status == "sent":
                stats["sent"] += 1
            else:
                stats["failed"] += 1
            if row.priority == "high":
                stats["high_priority"] += 1
        total_history_sent = sum(stats["sent"] for stats in history_by_category.values())
        total_history_failed = sum(stats["failed"] for stats in history_by_category.values())

        usable_filters = _usable_subscription_filters()
        total_subscriptions = int(
            session.query(func.count(PushSubscription.id))
            .filter(*usable_filters)
            .scalar() or 0
        )
        normalized_roll = func.upper(func.trim(PushSubscription.roll_number))
        unique_students = int(
            session.query(func.count(func.distinct(normalized_roll)))
            .filter(*usable_filters)
            .scalar() or 0
        )
        has_timetable_count = int(
            session.query(func.count(PushSubscription.id))
            .filter(*usable_filters, PushSubscription.has_timetable.is_(True))
            .scalar() or 0
        )
        has_subjects_count = int(
            session.query(func.count(PushSubscription.id))
            .filter(
                *usable_filters,
                PushSubscription.has_timetable.is_(True),
                PushSubscription.cached_subjects_json.isnot(None),
            )
            .scalar() or 0
        )
        distinct_eligible = int(
            session.query(func.count(func.distinct(normalized_roll)))
            .filter(
                *usable_filters,
                PushSubscription.has_timetable.is_(True),
                PushSubscription.cached_subjects_json.isnot(None),
            )
            .scalar() or 0
        )

        device_rows = (
            session.query(PushSubscription.device_info, PushSubscription.fcm_token)
            .filter(*usable_filters)
            .all()
        )
        android_count = ios_count = web_count = unknown_count = fcm_enabled = 0
        for row in device_rows:
            device = (row.device_info or "").strip().casefold()
            if row.fcm_token:
                fcm_enabled += 1
            if "android" in device:
                android_count += 1
            elif "ios" in device or "iphone" in device or "ipad" in device:
                ios_count += 1
            elif device:
                web_count += 1
            else:
                unknown_count += 1

    if worker_alive and due_pending_count > 0 and sent_last_hour == 0:
        worker_warning = f"{due_pending_count} due jobs pending with no confirmed deliveries in the last hour"

    failure_denominator = max(sent_last_24h + failed_last_24h, 1)
    return {
        "config": {
            "vapid": {
                "status": "configured" if vapid_public_key and vapid_private_key else "missing",
                "public_key_present": bool(vapid_public_key),
                "private_key_present": bool(vapid_private_key),
                "contact_email": vapid_contact_email or "default (mailto:admin@attend75.xyz)",
                "warnings": vapid_warnings,
            },
            "fcm": {
                "status": "configured" if fcm_service_account else "missing",
                "service_account_path": fcm_service_account or None,
                "warnings": fcm_warnings,
            },
        },
        "worker": {
            "alive": worker_alive,
            "warning": worker_warning,
            "jobs_processed_last_hour": sent_last_hour,
            "last_successful_delivery": _iso(last_sent_at),
            "thread_pool_size": runtime["configured_threads"],
            "live_worker_threads": runtime["live_worker_threads"],
            "reaper_alive": runtime["reaper_alive"],
            "started_at": runtime["started_at"],
        },
        "queue": {
            "pending": queue_stats.get("pending", 0),
            "processing": queue_stats.get("processing", 0),
            "done": queue_stats.get("done", 0),
            "failed": queue_stats.get("failed", 0),
            "partial_failed": queue_stats.get("partial_failed", 0),
            "cancelled": queue_stats.get("cancelled", 0),
            "total": queue_stats.get("total", 0),
        },
        "delivery": {
            "done_last_24h": sent_last_24h,
            "failed_last_24h": failed_last_24h,
            "completed_jobs_last_24h": completed_jobs_last_24h,
            "partial_failed_jobs_last_24h": partial_failed_jobs_last_24h,
            "failure_rate_24h": round((failed_last_24h / failure_denominator) * 100, 2),
            "recent_failures_48h": failed_jobs,
            "upcoming_pending_jobs": pending_jobs,
        },
        "history": {
            "total_sent_7d": total_history_sent,
            "total_failed_7d": total_history_failed,
            "by_category": [
                {
                    "category": category,
                    **stats,
                    "open_rate": None,
                }
                for category, stats in sorted(history_by_category.items())
            ],
        },
        "subscriptions": {
            "total_subscriptions": total_subscriptions,
            "unique_students": unique_students,
            "with_timetable": has_timetable_count,
            "with_cached_subjects": has_subjects_count,
            "eligible_for_reminders": distinct_eligible,
            "device_breakdown": {
                "android": android_count,
                "ios": ios_count,
                "web": web_count,
                "unknown": unknown_count,
                "fcm_enabled": fcm_enabled,
            },
        },
    }
