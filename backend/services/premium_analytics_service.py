# Notification analytics for the admin Notifications tab.

from datetime import datetime, timedelta, timezone

from sqlalchemy import case, distinct, func

from db.models.notification_history import NotificationHistory
from db.models.notification_job import NotificationJob
from db.models.notification_preference import NotificationPreference
from db.models.push_subscription import PushSubscription
from db.models.student_registry import StudentRegistry
from db.session import SessionLocal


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


def get_premium_analytics() -> dict:
    # Return reachable-subscriber, queue, and confirmed-delivery analytics.
    with SessionLocal() as session:
        usable_filters = _usable_subscription_filters()
        normalized_roll = func.upper(func.trim(PushSubscription.roll_number))
        total_push_subs = int(session.query(func.count(PushSubscription.id)).filter(*usable_filters).scalar() or 0)
        unique_push_students = int(
            session.query(func.count(distinct(normalized_roll))).filter(*usable_filters).scalar() or 0
        )
        device_rows = (
            session.query(PushSubscription.device_info, func.count(PushSubscription.id))
            .filter(*usable_filters)
            .group_by(PushSubscription.device_info)
            .all()
        )
        devices = {(device or "Unknown"): int(count) for device, count in device_rows}

        job_status_rows = (
            session.query(NotificationJob.status, func.count(NotificationJob.id))
            .group_by(NotificationJob.status)
            .all()
        )
        queue = {row[0]: int(row[1]) for row in job_status_rows}
        day_ago = datetime.now(timezone.utc) - timedelta(hours=24)
        failed_24h = int(
            session.query(func.count(NotificationJob.id))
            .filter(NotificationJob.status == "failed", NotificationJob.created_at >= day_ago)
            .scalar() or 0
        )

        sent_filter = NotificationHistory.delivery_status == "sent"
        total_sent = int(session.query(func.count(NotificationHistory.id)).filter(sent_filter).scalar() or 0)
        total_read = int(
            session.query(func.count(NotificationHistory.id))
            .filter(sent_filter, NotificationHistory.is_read.is_(True))
            .scalar() or 0
        )
        category_rows = (
            session.query(
                NotificationHistory.category,
                func.count(NotificationHistory.id),
                func.sum(case((NotificationHistory.is_read.is_(True), 1), else_=0)),
            )
            .filter(sent_filter)
            .group_by(NotificationHistory.category)
            .all()
        )
        by_category = [
            {
                "category": category,
                "sent": int(total),
                "read": int(read or 0),
                "openRate": round((int(read or 0) / int(total)) * 100, 1) if total else 0,
            }
            for category, total, read in category_rows
        ]
        sent_24h = int(
            session.query(func.count(NotificationHistory.id))
            .filter(sent_filter, NotificationHistory.created_at >= day_ago)
            .scalar() or 0
        )

        total_prefs = int(session.query(func.count(NotificationPreference.id)).scalar() or 0)
        notices_disabled = int(
            session.query(func.count(NotificationPreference.id))
            .filter(NotificationPreference.notices_enabled.is_(False)).scalar() or 0
        )
        attendance_disabled = int(
            session.query(func.count(NotificationPreference.id))
            .filter(NotificationPreference.attendance_enabled.is_(False)).scalar() or 0
        )

        recent_broadcasts = (
            session.query(
                NotificationHistory.title,
                func.count(NotificationHistory.id).label("sent_count"),
                func.sum(case((NotificationHistory.is_read.is_(True), 1), else_=0)).label("read_count"),
                func.max(NotificationHistory.created_at).label("sent_at"),
            )
            .filter(sent_filter, NotificationHistory.category == "broadcast")
            .group_by(NotificationHistory.title)
            .order_by(func.max(NotificationHistory.created_at).desc())
            .limit(10)
            .all()
        )
        broadcasts = [
            {
                "title": row.title,
                "sentCount": int(row.sent_count),
                "readCount": int(row.read_count or 0),
                "openRate": round((int(row.read_count or 0) / int(row.sent_count)) * 100, 1) if row.sent_count else 0,
                "sentAt": row.sent_at.isoformat() if row.sent_at else None,
                "aggregation": "title",
            }
            for row in recent_broadcasts
        ]

        push_subscriber_rows = (
            session.query(
                normalized_roll.label("roll_number"),
                func.count(PushSubscription.id).label("devices"),
                func.max(PushSubscription.created_at).label("registered_at"),
                func.max(PushSubscription.last_used_at).label("last_used"),
            )
            .filter(*usable_filters)
            .group_by(normalized_roll)
            .order_by(func.max(PushSubscription.created_at).desc())
            .limit(100)
            .all()
        )
        upper_rolls = [row.roll_number for row in push_subscriber_rows]
        student_details = {}
        if upper_rolls:
            detail_rows = session.query(StudentRegistry).filter(
                func.upper(func.trim(StudentRegistry.roll_number)).in_(upper_rolls)
            ).all()
            for row in detail_rows:
                student_details[row.roll_number.strip().upper()] = {
                    "name": row.display_name,
                    "program": row.program,
                    "hasGoogle": row.has_google_linked,
                }
        students_list = []
        for row in push_subscriber_rows:
            details = student_details.get(row.roll_number, {})
            students_list.append({
                "rollNumber": row.roll_number,
                "name": details.get("name") or None,
                "program": details.get("program") or None,
                "hasGoogle": details.get("hasGoogle", False),
                "pushDevices": int(row.devices),
                "registeredAt": row.registered_at.isoformat() if row.registered_at else None,
                "lastUsedAt": row.last_used.isoformat() if row.last_used else None,
            })

    return {
        "pushSubscriptions": {
            "totalDevices": total_push_subs,
            "uniqueStudents": unique_push_students,
            "devices": devices,
        },
        "queue": {
            "pending": queue.get("pending", 0),
            "processing": queue.get("processing", 0),
            "done": queue.get("done", 0),
            "failed": queue.get("failed", 0),
            "failedLast24h": failed_24h,
        },
        "history": {
            "totalSent": total_sent,
            "totalRead": total_read,
            "openRate": round((total_read / total_sent) * 100, 1) if total_sent else 0,
            "sentLast24h": sent_24h,
            "byCategory": by_category,
        },
        "preferences": {
            "totalConfigured": total_prefs,
            "noticesDisabled": notices_disabled,
            "attendanceDisabled": attendance_disabled,
        },
        "recentBroadcasts": broadcasts,
        "students": students_list,
    }
