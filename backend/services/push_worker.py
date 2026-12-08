"""Database-backed push delivery worker."""

import json
import logging
import os
import threading
from datetime import datetime, timezone

from sqlalchemy import func

from db.models.notification_job import NotificationJob
from db.models.push_subscription import PushSubscription
from db.session import SessionLocal
from services import notification_queue, subscription_manager
from services.notification_history_service import log_notification

logger = logging.getLogger(__name__)
_POLL_INTERVAL_SECONDS = 2
_DEFAULT_CONCURRENCY = 10
# A hung push request is otherwise reclaimed after 10 minutes and sent again.
_WEBPUSH_TIMEOUT_SECONDS = 10
_STOP_JOIN_TIMEOUT_SECONDS = 15


def _get_vapid_claims() -> dict:
    return {"sub": os.getenv("VAPID_CONTACT_EMAIL", "mailto:admin@attend75.xyz")}


def _get_vapid_private_key() -> str:
    return os.getenv("VAPID_PRIVATE_KEY", "")


def _send_webpush(subscription_info: dict, payload_json: str, ttl: int) -> int:
    """Send one Web Push request and return its HTTP status."""
    from pywebpush import WebPushException, webpush

    try:
        response = webpush(
            subscription_info=subscription_info,
            data=payload_json,
            vapid_private_key=_get_vapid_private_key(),
            vapid_claims=_get_vapid_claims(),
            ttl=ttl,
            timeout=_WEBPUSH_TIMEOUT_SECONDS,
        )
        return response.status_code
    except WebPushException as exc:
        if getattr(exc, "response", None) is not None:
            return exc.response.status_code
        raise


def _log_outcome(roll_number: str, notification: dict, status: str) -> None:
    log_notification(
        roll_number=roll_number,
        category=notification.get("category", "unknown"),
        title=notification.get("title", ""),
        body=notification.get("body"),
        deep_link=notification.get("deepLink"),
        priority=notification.get("priority", "standard"),
        delivery_status=status,
    )


def _terminal_failure(job: dict, roll_number: str, notification: dict, error: str) -> None:
    _log_outcome(roll_number, notification, "failed")
    notification_queue.mark_failed(job["id"], error, can_retry=False)


def _release_unprocessed_jobs(jobs: list[dict]) -> int:
    """Return claimed but unstarted jobs to pending without using an attempt."""
    if not jobs:
        return 0
    now = datetime.now(timezone.utc)
    with SessionLocal() as session:
        rows = (
            session.query(NotificationJob)
            .filter(
                NotificationJob.id.in_([job["id"] for job in jobs]),
                NotificationJob.status == "processing",
            )
            .all()
        )
        for row in rows:
            row.status = "pending"
            row.attempts = max(row.attempts - 1, 0)
            row.started_at = None
            row.scheduled_at = now
        session.commit()
        return len(rows)


def _delivery_devices(
    roll_number: str,
    subscription_id: int | None,
    subscription_ids: list[int] | None = None,
) -> list[dict]:
    """
    One entry per subscription row (one row per browser/device), most recently
    used first. Each has the row id, its FCM token (or None) and its decrypted
    Web Push target (or None when it has no readable endpoint).
    """
    with SessionLocal() as session:
        query = session.query(
            PushSubscription.id,
            PushSubscription.roll_number,
            PushSubscription.fcm_token,
            PushSubscription.created_at,
            PushSubscription.last_used_at,
        )
        if subscription_ids is not None:
            if not subscription_ids:
                return []
            query = query.filter(PushSubscription.id.in_(subscription_ids))
        elif subscription_id is not None:
            query = query.filter(PushSubscription.id == subscription_id)
        else:
            query = query.filter(func.upper(func.trim(PushSubscription.roll_number)) == roll_number)
        rows = query.all()

    def _recency(row) -> float:
        moment = row.last_used_at or row.created_at
        if moment is None:
            return 0.0
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
        return moment.timestamp()

    devices = []
    for row in sorted(rows, key=_recency, reverse=True):
        devices.append({
            "id": row.id,
            "roll_number": str(row.roll_number or "").strip().upper(),
            "fcm_token": (row.fcm_token or "").strip() or None,
            "webpush": subscription_manager.get_decrypted_subscription_info(row.id),
        })
    return devices


def _process_job(job: dict) -> None:
    """Deliver one notification once to every registered device.

    Successful subscription IDs are removed from later attempts. When only
    some devices fail transiently, the same job is narrowed to those devices
    before it is requeued, so successful phones are never notified twice.
    """
    from services.notification_policy import is_enabled, notification_kind
    from services.payload_builder import ttl_for

    payload = job["payload"]
    roll_number = str(payload.get("roll_number") or job.get("target_roll", "")).strip().upper()
    notification = payload.get("notification", {})
    subscription_id = payload.get("subscription_id")
    remaining_ids = payload.get("remaining_subscription_ids")
    if remaining_ids is not None:
        try:
            remaining_ids = [int(value) for value in remaining_ids]
        except (TypeError, ValueError):
            notification_queue.mark_failed(job["id"], "Invalid remaining subscription IDs", can_retry=False)
            return
    if not notification or not roll_number:
        notification_queue.mark_failed(
            job["id"], "Missing notification or roll_number in payload", can_retry=False
        )
        return

    # Only class reminders and the weekly summary are delivered. This also
    # cancels jobs of removed kinds that were queued before a deploy.
    if not is_enabled(notification):
        notification_queue.mark_cancelled(
            job["id"], f"Notification kind {notification_kind(notification)!r} is turned off"
        )
        return

    ttl = ttl_for(notification)
    payload_json = json.dumps(notification)
    devices = _delivery_devices(roll_number, subscription_id, remaining_ids)
    if any(device["roll_number"] != roll_number for device in devices):
        _terminal_failure(job, roll_number, notification, "Target subscription does not belong to roll_number")
        return
    if not devices:
        notification_queue.mark_done(job["id"])
        logger.info("Push job %d: no device registered for %s", job["id"], roll_number)
        return

    from services.fcm_service import send_fcm_notification

    delivered_ids: list[int] = []
    retry_ids: list[int] = []
    failed_ids: list[int] = []
    token_results: dict[str, str] = {}
    endpoint_results: dict[str, int | None] = {}

    for device in devices:
        sent = False
        device_transient = False
        token = device["fcm_token"]
        if token:
            token_result = token_results.get(token)
            if token_result is None:
                try:
                    token_result = "sent" if send_fcm_notification(
                        token,
                        notification,
                        subscription_id=device["id"],
                        ttl_seconds=ttl,
                    ) else "stale"
                except Exception as exc:
                    logger.warning("FCM delivery to sub %d raised: %s", device["id"], exc)
                    token_result = "transient"
                token_results[token] = token_result
            if token_result == "sent":
                sent = True
            elif token_result == "transient":
                device_transient = True

        target = device["webpush"]
        if not sent and target:
            endpoint = target["endpoint"]
            if endpoint not in endpoint_results:
                try:
                    endpoint_results[endpoint] = _send_webpush(
                        {"endpoint": endpoint, "keys": target["keys"]}, payload_json, ttl
                    )
                except Exception as exc:
                    logger.warning("Web Push delivery to sub %d raised: %s", device["id"], exc)
                    endpoint_results[endpoint] = None
            status = endpoint_results[endpoint]
            if status is None:
                device_transient = True
            elif 200 <= status < 300:
                sent = True
                # A working fallback means an FCM outage does not require retry.
                device_transient = False
            elif status in (404, 410):
                # The endpoint is gone; keep the row if FCM still reaches the device.
                subscription_manager.drop_webpush_endpoint(device["id"])
                logger.warning("Dropped stale Web Push endpoint of sub %d (status %d)", device["id"], status)
            elif status == 429 or status >= 500:
                device_transient = True
            else:
                logger.warning("Web Push delivery to sub %d failed with status %d", device["id"], status)

        if sent:
            delivered_ids.append(device["id"])
        elif device_transient:
            retry_ids.append(device["id"])
        else:
            failed_ids.append(device["id"])

    history_recorded = bool(payload.get("delivery_history_recorded"))
    prior_permanent_failures = int(payload.get("permanent_device_failures") or 0)
    if retry_ids and job.get("attempts", 0) < job.get("max_attempts", 0):
        retry_payload = dict(payload)
        retry_payload.pop("subscription_id", None)
        retry_payload["remaining_subscription_ids"] = retry_ids
        retry_payload["permanent_device_failures"] = prior_permanent_failures + len(failed_ids)
        if delivered_ids:
            retry_payload["delivery_history_recorded"] = True
        if notification_queue.requeue_with_payload(
            job["id"], retry_payload, "Transient push delivery failure"
        ):
            # The retry payload is safely persisted before bookkeeping. A crash
            # here cannot resend the devices that already succeeded.
            try:
                for device_id in delivered_ids:
                    subscription_manager.touch_last_used(device_id)
                if delivered_ids and not history_recorded:
                    _log_outcome(roll_number, notification, "sent")
            except Exception:
                logger.exception("Push job %d delivered, but bookkeeping failed", job["id"])
            return

    incomplete_count = prior_permanent_failures + len(failed_ids) + len(retry_ids)
    if delivered_ids:
        # Persist the terminal outcome before bookkeeping. Partial delivery is
        # kept distinct from full success in queue health.
        if incomplete_count:
            notification_queue.mark_partial_failed(
                job["id"], f"Delivery failed on {incomplete_count} device(s) after retries"
            )
        else:
            notification_queue.mark_done(job["id"])
        try:
            for device_id in delivered_ids:
                subscription_manager.touch_last_used(device_id)
            if not history_recorded:
                _log_outcome(roll_number, notification, "sent")
        except Exception:
            logger.exception("Push job %d delivered, but bookkeeping failed", job["id"])
        return

    if history_recorded:
        # Earlier attempts reached at least one device; the remaining devices
        # exhausted retries or were permanently unreachable.
        notification_queue.mark_partial_failed(
            job["id"], f"Delivery failed on {max(incomplete_count, 1)} device(s) after retries"
        )
        return

    if not retry_ids and not any(d["fcm_token"] or d["webpush"] for d in devices):
        # Nothing reachable is left. A future registration creates a fresh row.
        notification_queue.mark_done(job["id"])
        return

    _terminal_failure(
        job,
        roll_number,
        notification,
        "Transient push delivery failure" if retry_ids else "Push delivery failed on every device",
    )


class PushWorker:
    """Thread pool that claims and processes push_send jobs."""

    def __init__(self, concurrency: int = _DEFAULT_CONCURRENCY):
        self._concurrency = concurrency
        self._running = False
        self._threads: list[threading.Thread] = []
        self._reaper_thread: threading.Thread | None = None
        self._lifecycle_lock = threading.Lock()
        self._stop_event = threading.Event()
        self._started_at: datetime | None = None

    def start(self) -> None:
        with self._lifecycle_lock:
            if (
                self._running
                or any(thread.is_alive() for thread in self._threads)
                or bool(self._reaper_thread and self._reaper_thread.is_alive())
            ):
                return
            self._threads = []
            self._reaper_thread = None
            self._stop_event.clear()
            self._running = True
            self._started_at = datetime.now(timezone.utc)
            for index in range(self._concurrency):
                thread = threading.Thread(
                    target=self._worker_loop,
                    name=f"push-worker-{index}",
                    daemon=True,
                )
                thread.start()
                self._threads.append(thread)
            self._reaper_thread = threading.Thread(
                target=self._reaper_loop,
                name="push-reaper",
                daemon=True,
            )
            self._reaper_thread.start()
        logger.info("PushWorker started with %d threads + reaper", self._concurrency)

    def stop(self) -> None:
        with self._lifecycle_lock:
            if not self._running and not any(thread.is_alive() for thread in self._threads):
                return
            self._running = False
            self._stop_event.set()
            threads = [*self._threads]
            if self._reaper_thread:
                threads.append(self._reaper_thread)
        current = threading.current_thread()
        for thread in threads:
            if thread is not current and thread.is_alive():
                thread.join(timeout=_STOP_JOIN_TIMEOUT_SECONDS)
        with self._lifecycle_lock:
            self._threads = [thread for thread in self._threads if thread.is_alive()]
            if self._reaper_thread and not self._reaper_thread.is_alive():
                self._reaper_thread = None
            if not self._threads and self._reaper_thread is None:
                self._started_at = None
        logger.info("PushWorker stopped")

    def runtime_status(self) -> dict:
        with self._lifecycle_lock:
            return {
                "running": self._running,
                "configured_threads": self._concurrency,
                "live_worker_threads": sum(thread.is_alive() for thread in self._threads),
                "reaper_alive": bool(self._reaper_thread and self._reaper_thread.is_alive()),
                "started_at": self._started_at.isoformat() if self._started_at else None,
            }

    def _reaper_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                reclaimed = notification_queue.reclaim_stale_processing_jobs(stale_minutes=10)
                if reclaimed:
                    logger.info("Reclaimed %d stale processing jobs", reclaimed)
            except Exception:
                logger.exception("Reaper loop error")
            self._stop_event.wait(300)

    def _worker_loop(self) -> None:
        last_target_roll = None
        while not self._stop_event.is_set():
            try:
                jobs = notification_queue.claim_pending_jobs(batch_size=5, job_types=["push_send"])
                if not jobs:
                    self._stop_event.wait(_POLL_INTERVAL_SECONDS)
                    continue
                for index, job in enumerate(jobs):
                    if self._stop_event.is_set():
                        _release_unprocessed_jobs(jobs[index:])
                        break
                    target_roll = job.get("target_roll", "")
                    if (
                        target_roll
                        and target_roll == last_target_roll
                        and self._stop_event.wait(3)
                    ):
                        _release_unprocessed_jobs(jobs[index:])
                        break
                    last_target_roll = target_roll
                    try:
                        _process_job(job)
                    except Exception:
                        logger.exception("Unhandled error processing push job %d", job["id"])
                        if job.get("attempts", 0) >= job.get("max_attempts", 0):
                            payload = job.get("payload") or {}
                            notification = payload.get("notification") or {}
                            roll_number = payload.get("roll_number") or job.get("target_roll", "")
                            if roll_number and notification:
                                _log_outcome(roll_number, notification, "failed")
                        notification_queue.mark_failed(
                            job["id"], "Unhandled worker exception", can_retry=True
                        )
            except Exception:
                logger.exception("PushWorker poll loop error")
                self._stop_event.wait(_POLL_INTERVAL_SECONDS * 2)


push_worker = PushWorker()
