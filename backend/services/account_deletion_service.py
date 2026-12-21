"""
Account Deletion Service — Cascade delete all notification-related data for a student.
Removes: push_subscriptions, notification_history, notification_preferences,
attendance_alert_states, and Friend Circle access and friendships (so friends
stop seeing the deleted student).

Roll numbers are matched case-insensitively because older rows were stored
with lowercase rolls while newer rows use uppercase.
"""
import logging

from sqlalchemy import func, or_

from db.models.attendance_alert_state import AttendanceAlertState
from db.models.circle import CircleFriendship, CircleMember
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
        circle_members_deleted = (
            session.query(CircleMember)
            .filter(func.upper(CircleMember.roll_number) == roll)
            .delete(synchronize_session=False)
        )
        circle_friendships_deleted = (
            session.query(CircleFriendship)
            .filter(or_(func.upper(CircleFriendship.requester) == roll, func.upper(CircleFriendship.addressee) == roll))
            .delete(synchronize_session=False)
        )
        session.commit()

    # Admin account deletion covers Google-linked ICFAI accounts only. A City
    # Clash failure is logged but must not undo the deletion above.
    try:
        from services.city_service import delete_player_data

        city_players_deleted = delete_player_data("icfai", roll)
    except Exception:
        logger.exception("City Clash cleanup failed during account deletion for %s", roll)
        city_players_deleted = 0

    result = {
        "push_subscriptions": push_deleted,
        "notification_history": history_deleted,
        "notification_preferences": prefs_deleted,
        "attendance_alert_states": alerts_deleted,
        "circle_members": circle_members_deleted,
        "circle_friendships": circle_friendships_deleted,
        "city_players": city_players_deleted,
    }
    logger.info("Account deletion cascade for %s: %s", roll, result)
    return result
