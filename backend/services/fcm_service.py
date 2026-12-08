"""Firebase Cloud Messaging provider integration."""

import logging
import threading
from datetime import datetime, timedelta, timezone

from sqlalchemy import func

from db.models.push_subscription import PushSubscription
from db.session import SessionLocal
from services.payload_builder import CATEGORY_TTL_SECONDS

logger = logging.getLogger(__name__)
_firebase_init_lock = threading.Lock()


def _normalize_device_info(value: str | None) -> str:
    return (value or "").strip().casefold()


def register_fcm_token(roll_number: str, fcm_token: str, device_info: str = "") -> dict:
    """Attach an FCM token to the matching Web Push device row."""
    now = datetime.now(timezone.utc)
    normalized_roll = roll_number.strip().upper()
    requested_device = _normalize_device_info(device_info)
    with SessionLocal() as session:
        # Ownership transfer happens even when the new account has not yet
        # created a Web Push row, so a device can never keep receiving the
        # previous account's notifications.
        session.query(PushSubscription).filter(
            PushSubscription.fcm_token == fcm_token,
            func.upper(func.trim(PushSubscription.roll_number)) != normalized_roll,
        ).update({"fcm_token": None}, synchronize_session=False)

        rows = (
            session.query(PushSubscription)
            .filter(
                func.upper(func.trim(PushSubscription.roll_number)) == normalized_roll,
                PushSubscription.p256dh_key.isnot(None),
                PushSubscription.p256dh_key != "",
            )
            .order_by(PushSubscription.created_at.desc())
            .all()
        )
        existing = None
        if requested_device:
            existing = next(
                (row for row in rows if _normalize_device_info(row.device_info) == requested_device),
                None,
            )
        if existing is None and rows:
            existing = rows[0]
        if existing is None:
            session.commit()
            logger.warning("FCM token received but no Web Push subscription for %s", roll_number)
            return {"id": None, "updated": False}

        session.query(PushSubscription).filter(
            PushSubscription.fcm_token == fcm_token,
            PushSubscription.id != existing.id,
        ).update({"fcm_token": None}, synchronize_session=False)
        existing.fcm_token = fcm_token
        existing.last_used_at = now
        session.commit()
        return {"id": existing.id, "updated": True}


def _is_stale_token_error(exc: Exception) -> bool:
    """Classify provider errors that identify an unusable registration token."""
    name = type(exc).__name__.casefold()
    code = str(getattr(exc, "code", "")).casefold().replace("_", "-")
    message = str(exc).casefold()
    if name in {"unregisterederror", "notfounderror"}:
        return True
    if code in {"unregistered", "not-found", "registration-token-not-registered"}:
        return True
    return any(
        marker in message
        for marker in (
            "registration token is not valid",
            "not a valid fcm registration token",
            "requested entity was not found",
            "registration-token-not-registered",
        )
    )


def send_fcm_notification(fcm_token: str, data: dict, subscription_id: int | None = None) -> bool:
    """Send through Firebase and clear tokens the provider reports as stale."""
    try:
        import firebase_admin
        from firebase_admin import messaging

        if not firebase_admin._apps:
            with _firebase_init_lock:
                if not firebase_admin._apps:
                    import os
                    from firebase_admin import credentials

                    cred_file = os.getenv("FIREBASE_SERVICE_ACCOUNT_FILE", "")
                    if cred_file:
                        firebase_admin.initialize_app(credentials.Certificate(cred_file))
                    else:
                        firebase_admin.initialize_app()

        priority = data.get("priority", "standard")
        ttl_seconds = CATEGORY_TTL_SECONDS.get(priority, CATEGORY_TTL_SECONDS["standard"])
        message = messaging.Message(
            token=fcm_token,
            data={key: str(value) if value is not None else "" for key, value in data.items()},
            android=messaging.AndroidConfig(
                priority="high",
                ttl=timedelta(seconds=ttl_seconds),
            ),
            webpush=messaging.WebpushConfig(
                headers={"Urgency": "high", "TTL": str(ttl_seconds)},
            ),
        )
        response = messaging.send(message)
        logger.info("FCM sent successfully: %s", response)
        return True
    except Exception as exc:
        error_text = str(exc)
        if _is_stale_token_error(exc):
            logger.warning("FCM token invalid/expired — clearing from DB: %s", error_text[:100])
            _clear_fcm_token(fcm_token, subscription_id)
        else:
            logger.warning("FCM send failed: %s", error_text[:200])
        return False


def _clear_fcm_token(fcm_token: str, subscription_id: int | None = None) -> None:
    """Clear the failed token only if the row still contains that token."""
    try:
        with SessionLocal() as session:
            query = session.query(PushSubscription).filter(PushSubscription.fcm_token == fcm_token)
            if subscription_id is not None:
                query = query.filter(PushSubscription.id == subscription_id)
            query.update({"fcm_token": None}, synchronize_session=False)
            session.commit()
    except Exception as clear_err:
        logger.debug("Failed to clear FCM token: %s", clear_err)


def get_fcm_tokens_for_roll(
    roll_number: str,
    subscription_id: int | None = None,
) -> list[dict]:
    """Return distinct tokens for a roll, optionally restricted to one row."""
    with SessionLocal() as session:
        query = session.query(PushSubscription).filter(
            func.upper(func.trim(PushSubscription.roll_number)) == roll_number.strip().upper(),
            PushSubscription.fcm_token.isnot(None),
            PushSubscription.fcm_token != "",
        )
        if subscription_id is not None:
            query = query.filter(PushSubscription.id == subscription_id)
        rows = query.order_by(PushSubscription.created_at.desc()).all()
        result = []
        seen: set[str] = set()
        for row in rows:
            token = row.fcm_token
            if not token or token in seen:
                continue
            seen.add(token)
            result.append({"id": row.id, "fcm_token": token, "device_info": row.device_info})
        return result
