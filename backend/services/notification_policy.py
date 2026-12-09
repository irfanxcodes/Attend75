"""
Which push notifications Attend75 sends.

Since Dec 2026 only these kinds are delivered:
- class reminders before a student's classes (only for students with a timetable)
- the Monday weekly attendance summary
- an Attendance Circle friend request, sent to the student who was asked

Everything else (notice alerts, attendance alerts, digests, nudges, marks,
broadcasts, feedback replies, admin storage alerts, relink, previews) is
refused at enqueue time and cancelled by the push worker if it is already
queued. To allow another kind, add it to ENABLED_KINDS and tag its payload
with build_payload(..., kind=...).
"""

CLASS_REMINDER = "class_reminder"
WEEKLY_SUMMARY = "weekly_summary"

CIRCLE_REQUEST = "circle_request"
ENABLED_KINDS = frozenset({CLASS_REMINDER, WEEKLY_SUMMARY, CIRCLE_REQUEST})


def notification_kind(notification: dict | None) -> str | None:
    """
    Kind of a notification payload. Payloads queued before kinds existed are
    recognised by their category/title so they are not lost at deploy time.
    """
    if not isinstance(notification, dict):
        return None
    kind = notification.get("kind")
    if kind:
        return str(kind)
    category = notification.get("category")
    if category == "weekly_summary":
        return WEEKLY_SUMMARY
    if category == "timetable" and str(notification.get("title", "")).startswith("🔔"):
        return CLASS_REMINDER
    return None


def is_enabled(notification: dict | None) -> bool:
    return notification_kind(notification) in ENABLED_KINDS


def is_kind_enabled(kind: str) -> bool:
    return kind in ENABLED_KINDS
