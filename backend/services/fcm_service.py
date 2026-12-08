"""Firebase Cloud Messaging provider integration."""

import logging
import threading
from datetime import datetime, timedelta, timezone

from sqlalchemy import func

from db.models.push_subscription import PushSubscription
from db.session import SessionLocal

logger = logging.getLogger(__name__)
_firebase_init_lock = threading.Lock()


class FCMTransientError(RuntimeError):
    """A provider/configuration failure that may succeed on a later attempt."""


def _row_for_endpoint(rows, endpoint: str):
    """The row whose (encrypted) Web Push endpoint equals endpoint, if any."""
    from services.crypto_service import credential_crypto_service
    for row in rows:
        try:
            if row.endpoint and credential_crypto_service.decrypt(row.endpoint) == endpoint:
                return row
        except Exception:
            continue
    return None


def register_fcm_token(roll_number: str, fcm_token: str, device_info: str = "", endpoint: str | None = None) -> dict:
    """
    Attach an FCM token to the device's Web Push row.

    The browser sends its Web Push endpoint, which identifies the exact row.
    Matching only on the device label ("Android") put the token on another
    device's row when a student used two Android browsers.
    """
    now = datetime.now(timezone.utc)
    normalized_roll = roll_number.strip().upper()
    endpoint = (endpoint or "").strip()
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
        existing = _row_for_endpoint(rows, endpoint) if endpoint else None
        # The Web Push endpoint is the browser/device identity. Never fall back
        # to a generic label or newest row: that can combine two devices.
        if existing is None:
            session.commit()
            reason = "missing" if not endpoint else "did not match"
            logger.warning("FCM endpoint %s a Web Push row for %s", reason, roll_number)
            return {"id": None, "updated": False}

        session.query(PushSubscription).filter(
            PushSubscription.fcm_token == fcm_token,
            PushSubscription.id != existing.id,
        ).update({"fcm_token": None}, synchronize_session=False)
        # Rows left with neither a Web Push endpoint nor an FCM token reach nobody.
        session.query(PushSubscription).filter(
            func.upper(func.trim(PushSubscription.roll_number)) == normalized_roll,
            PushSubscription.id != existing.id,
            PushSubscription.endpoint == "",
            (PushSubscription.fcm_token.is_(None)) | (PushSubscription.fcm_token == ""),
        ).delete(synchronize_session=False)
        existing.fcm_token = fcm_token
        existing.last_used_at = now
        session.commit()
        return {"id": existing.id, "updated": True}


def _is_stale_token_error(exc: Exception) -> bool:
    """True only when FCM explicitly says the registration is unregistered."""
    name = type(exc).__name__.casefold()
    code = str(getattr(exc, "code", "")).casefold().replace("_", "-")
    message = str(exc).casefold()
    if name == "unregisterederror":
        return True
    if code in {"unregistered", "registration-token-not-registered"}:
        return True
    return (
        "registration-token-not-registered" in message
        or "registration token is not registered" in message
    )


def send_fcm_notification(
    fcm_token: str, data: dict, subscription_id: int | None = None, ttl_seconds: int | None = None
) -> bool:
    """Send through Firebase and clear tokens the provider reports as stale."""
    try:
        import firebase_admin
        from firebase_admin import messaging

        if not firebase_admin._apps:
            with _firebase_init_lock:
                # Double-check after acquiring lock. Shares the credential lookup
                # with Google login (env vars, then backend/firebase-service-account.json).
                if not firebase_admin._apps:
                    from services.firebase_auth_service import initialize_firebase
                    initialize_firebase()

        if not ttl_seconds:
            from services.payload_builder import ttl_for
            ttl_seconds = ttl_for(data)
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
            return False
        logger.warning("Transient FCM send failure: %s", error_text[:200])
        raise FCMTransientError(error_text) from exc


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
