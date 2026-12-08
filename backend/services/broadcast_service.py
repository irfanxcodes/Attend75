"""Validated admin broadcast queueing."""

import logging
from datetime import datetime

from sqlalchemy import func

from db.models.notification_history import NotificationHistory
from db.models.push_subscription import PushSubscription
from db.models.student_registry import StudentRegistry
from db.session import SessionLocal
from services import notification_queue
from services.payload_builder import build_payload

logger = logging.getLogger(__name__)
_VALID_AUDIENCES = {"all", "program", "individual"}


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


def send_broadcast(
    title: str,
    body: str,
    audience: str = "all",
    program: str | None = None,
    target_roll: str | None = None,
    priority: str = "standard",
    deep_link: str | None = None,
) -> dict:
    """Queue a validated broadcast. Unknown or incomplete targets fail closed."""
    normalized_audience = (audience or "").strip().lower()
    if normalized_audience not in _VALID_AUDIENCES:
        raise ValueError("audience must be all, program, or individual")

    normalized_program = " ".join((program or "").split())
    normalized_roll = (target_roll or "").strip().upper()
    normalized_priority = (priority or "").strip().lower()
    if normalized_priority not in {"standard", "high"}:
        raise ValueError("priority must be standard or high")

    if normalized_audience == "individual" and not normalized_roll:
        raise ValueError("target_roll is required for individual broadcasts")

    from services.notification_policy import is_kind_enabled
    if not is_kind_enabled("broadcast"):
        return {
            "queued_count": 0,
            "target_count": 0,
            "reason": "Broadcast notifications are turned off. Only class reminders and the weekly summary are sent.",
        }

    if normalized_audience == "individual":
        if not _student_has_reachable_subscription(normalized_roll):
            return {
                "queued_count": 0,
                "target_count": 0,
                "reason": f"{normalized_roll} has no reachable push subscription",
            }
        targets = [normalized_roll]
    else:
        targets = _get_broadcast_targets(normalized_audience, normalized_program)

    if not targets:
        return {"queued_count": 0, "target_count": 0, "reason": "No reachable recipients"}

    payload = build_payload(
        category="broadcast",
        title=title,
        body=body,
        deep_link=deep_link,
        priority=normalized_priority,
    )
    jobs = [
        {
            "job_type": "push_send",
            "payload": {"roll_number": roll, "notification": payload},
            "target_roll": roll,
            "priority": 1 if normalized_priority == "high" else 0,
        }
        for roll in targets
    ]
    notification_queue.enqueue_batch(jobs)
    return {
        "queued_count": len(jobs),
        "target_count": len(targets),
        "audience": normalized_audience,
    }


def get_broadcast_stats(title: str, since: datetime | None = None) -> dict:
    """Get confirmed delivery statistics for a title. Title grouping is explicit."""
    with SessionLocal() as session:
        query = session.query(NotificationHistory).filter(
            NotificationHistory.category == "broadcast",
            NotificationHistory.title == title,
            NotificationHistory.delivery_status == "sent",
        )
        if since:
            query = query.filter(NotificationHistory.created_at >= since)
        rows = query.all()
    return {
        "sent_count": len(rows),
        "opened_count": sum(1 for row in rows if row.is_read),
        "aggregation": "title",
    }


def _student_has_reachable_subscription(roll_number: str) -> bool:
    with SessionLocal() as session:
        row = session.query(PushSubscription.id).filter(
            func.upper(func.trim(PushSubscription.roll_number)) == roll_number,
            *_usable_subscription_filters(),
        ).first()
    return row is not None


def _get_broadcast_targets(audience: str, program: str | None) -> list[str]:
    """Return distinct reachable students, filtered only when explicitly requested."""
    normalized_roll = func.upper(func.trim(PushSubscription.roll_number))
    with SessionLocal() as session:
        query = session.query(normalized_roll.label("roll_number")).filter(
            *_usable_subscription_filters()
        )
        if audience == "program":
            if not program:
                raise ValueError("program is required for program broadcasts")
            query = query.join(
                StudentRegistry,
                StudentRegistry.roll_number == PushSubscription.roll_number,
            ).filter(
                func.upper(func.trim(StudentRegistry.program)) == program.strip().upper()
            )
        rows = query.distinct().all()
        return [row.roll_number for row in rows]
