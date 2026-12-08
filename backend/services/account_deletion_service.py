"""
Account Deletion Service — Cascade delete all notification-related data for a student.
Removes: push_subscriptions, notification_history, notification_preferences,
attendance_alert_states.

Roll numbers are matched case-insensitively because older rows were stored
with lowercase rolls while newer rows use uppercase.
"""
import logging

from sqlalchemy import func

from db.models.attendance_alert_state import AttendanceAlertState
from db.models.notification_history import NotificationHistory
from db.models.notification_preference import NotificationPreference
from db.models.push_subscription import PushSubscription
from db.session import SessionLocal

logger = logging.getLogger(__name__)


def delete_notification_data_for_student(roll_number: str) -> dict:
    """
    Delete all push/notification data for a student. Called on account deletion.
    Returns counts of deleted rows per table.
    """
    roll = (roll_number or "").strip().upper()
    if not roll:
        return {
            "push_subscriptions": 0,
            "notification_history": 0,
            "notification_preferences": 0,
            "attendance_alert_states": 0,
        }

    with SessionLocal() as session:
        push_deleted = (
            session.query(PushSubscription)
            .filter(func.upper(PushSubscription.roll_number) == roll)
            .delete(synchronize_session=False)
        )
        history_deleted = (
            session.query(NotificationHistory)
            .filter(func.upper(NotificationHistory.roll_number) == roll)
            .delete(synchronize_session=False)
        )
        prefs_deleted = (
            session.query(NotificationPreference)
            .filter(func.upper(NotificationPreference.roll_number) == roll)
            .delete(synchronize_session=False)
        )
        alerts_deleted = (
            session.query(AttendanceAlertState)
            .filter(func.upper(AttendanceAlertState.roll_number) == roll)
            .delete(synchronize_session=False)
        )
        session.commit()

    result = {
        "push_subscriptions": push_deleted,
        "notification_history": history_deleted,
        "notification_preferences": prefs_deleted,
        "attendance_alert_states": alerts_deleted,
    }
    logger.info("Account deletion cascade for %s: %s", roll, result)
    return result
