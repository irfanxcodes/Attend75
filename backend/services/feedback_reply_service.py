# Queue admin feedback replies only for one reachable recipient.

import logging

from sqlalchemy import func

from db.models.feedback_entry import FeedbackEntry
from db.models.push_subscription import PushSubscription
from db.models.student_registry import StudentRegistry
from db.session import SessionLocal
from services import notification_queue
from services.feedback_service import update_feedback_status
from services.payload_builder import build_payload

logger = logging.getLogger(__name__)


def reply_to_feedback(feedback_id: str, reply_message: str) -> dict | None:
    # Queue a feedback reply, or return a clear non-queued result.
    with SessionLocal() as session:
        entry = session.query(FeedbackEntry).filter(FeedbackEntry.id == feedback_id).one_or_none()
        if entry is None:
            return None
    from services.notification_policy import is_kind_enabled
    if not is_kind_enabled("feedback_reply"):
        return {
            "queued": False,
            "roll_number": None,
            "message": "Feedback replies by notification are turned off. "
                       "Only class reminders and the weekly summary are sent.",
        }
        user_name = entry.user_name or ""

    roll_number = _resolve_roll_number(user_name)
    if not roll_number:
        return {
            "queued": False,
            "roll_number": None,
            "message": f"Could not uniquely resolve a recipient for {user_name}; no reply was queued.",
        }
    if not _has_usable_subscription(roll_number):
        return {
            "queued": False,
            "roll_number": roll_number,
            "message": f"Recipient {roll_number} has no usable push subscription; no reply was queued.",
        }

    payload = build_payload(
        category="broadcast",
        title="💬 Reply to your feedback",
        body=reply_message[:200],
        deep_link="/app/profile",
        priority="standard",
    )
    notification_queue.enqueue(
        "push_send",
        {"roll_number": roll_number, "notification": payload},
        target_roll=roll_number,
    )
    update_feedback_status(feedback_id, "reviewed")

    logger.info("Feedback reply queued for roll=%s feedback_id=%s", roll_number, feedback_id)
    return {
        "queued": True,
        "roll_number": roll_number,
        "message": f"Reply notification queued for {user_name} ({roll_number})",
    }


def _resolve_roll_number(user_name: str) -> str | None:
    # Resolve a literal roll or one unambiguous display-name match.
    if not user_name or user_name.strip().lower() == "anonymous":
        return None

    cleaned = user_name.strip()
    normalized = cleaned.upper()
    with SessionLocal() as session:
        direct = session.query(StudentRegistry.roll_number).filter(
            func.upper(func.trim(StudentRegistry.roll_number)) == normalized
        ).one_or_none()
        if direct:
            return direct.roll_number.strip().upper()

        by_name = (
            session.query(StudentRegistry.roll_number)
            .filter(func.lower(func.trim(StudentRegistry.display_name)) == cleaned.lower())
            .limit(2)
            .all()
        )
        if len(by_name) == 1:
            return by_name[0].roll_number.strip().upper()
    return None


def _has_usable_subscription(roll_number: str) -> bool:
    normalized_roll = roll_number.strip().upper()
    with SessionLocal() as session:
        subscription_id = session.query(PushSubscription.id).filter(
            func.upper(func.trim(PushSubscription.roll_number)) == normalized_roll,
            PushSubscription.endpoint.isnot(None),
            func.trim(PushSubscription.endpoint) != "",
            PushSubscription.p256dh_key.isnot(None),
            func.trim(PushSubscription.p256dh_key) != "",
            PushSubscription.auth_key.isnot(None),
            func.trim(PushSubscription.auth_key) != "",
        ).first()
    return subscription_id is not None
