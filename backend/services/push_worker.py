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
from services.payload_builder import CATEGORY_TTL_SECONDS

logger = logging.getLogger(__name__)
_POLL_INTERVAL_SECONDS = 2
_DEFAULT_CONCURRENCY = 10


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


def _process_job(job: dict) -> None:
    payload = job["payload"]
    roll_number = str(payload.get("roll_number") or job.get("target_roll", "")).strip().upper()
    notification = payload.get("notification", {})
    subscription_id = payload.get("subscription_id")
    if not notification or not roll_number:
        notification_queue.mark_failed(
            job["id"], "Missing notification or roll_number in payload", can_retry=False
        )
        return

    priority = notification.get("priority", "standard")
    ttl = CATEGORY_TTL_SECONDS.get(priority, CATEGORY_TTL_SECONDS["standard"])
    payload_json = json.dumps(notification)

    if subscription_id is not None:
        target = subscription_manager.get_decrypted_subscription_info(subscription_id)
        if target is not None and str(target.get("roll_number") or "").strip().upper() != roll_number:
            _terminal_failure(
                job,
                roll_number,
                notification,
                "Target subscription does not belong to roll_number",
            )
            return
        targets = [target] if target else []
    else:
        with SessionLocal() as session:
            rows = (
                session.query(
                    PushSubscription.id,
                    PushSubscription.created_at,
                    PushSubscription.last_used_at,
                )
                .filter(func.upper(func.trim(PushSubscription.roll_number)) == roll_number)
                .all()
            )
        ordered_rows = sorted(
            rows,
            key=lambda row: (
                (row.last_used_at or row.created_at or datetime.min).timestamp()
            ),
            reverse=True,
        )
        targets = []
        seen_endpoints: set[str] = set()
        for row in ordered_rows:
            target = subscription_manager.get_decrypted_subscription_info(row.id)
            if not target or target["endpoint"] in seen_endpoints:
                continue
            seen_endpoints.add(target["endpoint"])
            targets.append(target)

    fcm_delivered = False
    try:
        from services.fcm_service import get_fcm_tokens_for_roll, send_fcm_notification

        token_rows = get_fcm_tokens_for_roll(
            roll_number,
            subscription_id=subscription_id if subscription_id is not None else None,
        )
        seen_tokens: set[str] = set()
        for token_row in token_rows:
            token = token_row["fcm_token"]
            if token in seen_tokens:
                continue
            seen_tokens.add(token)
            if send_fcm_notification(token, notification, subscription_id=token_row["id"]):
                fcm_delivered = True
                subscription_manager.touch_last_used(token_row["id"])
    except Exception as exc:
        logger.debug("FCM delivery attempt failed for %s: %s", roll_number, exc)

    if fcm_delivered:
        # The row carrying an FCM token is already handled by FCM. Rows without
        # FCM (desktop/other browsers) still need Web Push.
        targets = [target for target in targets if not target.get("fcm_token")]
        if not targets:
            _log_outcome(roll_number, notification, "sent")
            notification_queue.mark_done(job["id"])
            return
    if not targets:
        notification_queue.mark_done(job["id"])
        logger.info("Push job %d: no active target for %s", job["id"], roll_number)
        return

    transient_failure = False
    permanent_failure = False
    stale_count = 0
    for target in targets:
        subscription = {"endpoint": target["endpoint"], "keys": target["keys"]}
        try:
            status = _send_webpush(subscription, payload_json, ttl)
        except Exception as exc:
            logger.warning("Push delivery to sub %d raised: %s", target["id"], exc)
            transient_failure = True
            break

        if 200 <= status < 300:
            subscription_manager.touch_last_used(target["id"])
            _log_outcome(roll_number, notification, "sent")
            notification_queue.mark_done(job["id"])
            return
        if status in (404, 410):
            subscription_manager.remove_subscription_by_id(target["id"])
            stale_count += 1
            logger.warning(
                "Removed stale subscription %d after push status %d",
                target["id"],
                status,
            )
            continue
        if status == 429 or status >= 500:
            transient_failure = True
            break
        permanent_failure = True
        logger.warning("Push delivery to sub %d failed with status %d", target["id"], status)

    if fcm_delivered:
        # At least one device received the notification. Desktop Web Push is a
        # best-effort secondary channel, so do not duplicate FCM with a retry.
        _log_outcome(roll_number, notification, "sent")
        notification_queue.mark_done(job["id"])
        return
    if stale_count and not transient_failure and not permanent_failure and stale_count == len(targets):
        # Every target was already dead at the provider. Nothing useful can be
        # retried now, and future registrations create a new endpoint.
        notification_queue.mark_done(job["id"])
        return
    if transient_failure and job.get("attempts", 0) < job.get("max_attempts", 0):
        notification_queue.mark_failed(job["id"], "Transient push delivery failure", can_retry=True)
        return

    error = (
        "Transient push delivery failure"
        if transient_failure
        else "Permanent push delivery failure"
    )
    _terminal_failure(job, roll_number, notification, error)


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
                thread.join()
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
