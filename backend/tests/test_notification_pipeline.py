from __future__ import annotations

import json
import sys
import types
from datetime import date, datetime, timedelta, timezone

import pytest

from db.models.notice import Notice
from db.models.notification_history import NotificationHistory
from db.models.notification_job import NotificationJob
from db.models.notification_preference import NotificationPreference
from db.models.push_subscription import PushSubscription
from db.models.student_registry import StudentRegistry
from db.session import SessionLocal, init_database
from services import broadcast_service, notice_dispatcher
from services.notification_history_service import list_history, unread_count
from services.notice_scheduler import _filter_new_notices


@pytest.fixture(autouse=True)
def database():
    init_database()
    with SessionLocal() as session:
        for model in (
            NotificationJob,
            NotificationHistory,
            NotificationPreference,
            PushSubscription,
            StudentRegistry,
            Notice,
        ):
            session.query(model).delete(synchronize_session=False)
        session.commit()
    yield
    with SessionLocal() as session:
        for model in (
            NotificationJob,
            NotificationHistory,
            NotificationPreference,
            PushSubscription,
            StudentRegistry,
            Notice,
        ):
            session.query(model).delete(synchronize_session=False)
        session.commit()


def _subscription(roll: str, endpoint: str = "https://push.example/device") -> PushSubscription:
    return PushSubscription(
        roll_number=roll,
        endpoint=endpoint,
        p256dh_key="key",
        auth_key="auth",
        consent_at=datetime.now(timezone.utc),
        created_at=datetime.now(timezone.utc),
    )


def _notice(notice_id: int, *, status="done", sent_at=None, version=2, text="Notice text") -> Notice:
    return Notice(
        notice_id=notice_id,
        title=f"Notice {notice_id}",
        portal_date=date(2026, 12, 8),
        category="General",
        processing_status=status,
        processing_version=version,
        notification_sent_at=sent_at,
        pdf_url_path=f"Notice/{notice_id}.pdf",
        cleaned_text=text,
        created_at=datetime.now(timezone.utc),
        updated_at=datetime.now(timezone.utc),
    )


def test_notice_filter_retries_failed_and_version_2_undispatched_notices():
    stamped = datetime.now(timezone.utc)
    old_failure_time = datetime.now(timezone.utc) - timedelta(hours=7)
    recent_failure_time = datetime.now(timezone.utc)
    notices = [
        _notice(1, status="done", sent_at=stamped, version=2),
        _notice(2, status="done", sent_at=None, version=1),
        _notice(3, status="done", sent_at=None, version=2),
        _notice(4, status="failed", sent_at=None, version=2),
        _notice(5, status="failed", sent_at=None, version=2),
    ]
    notices[3].updated_at = old_failure_time
    notices[4].updated_at = recent_failure_time
    with SessionLocal() as session:
        session.add_all(notices)
        session.commit()

    selected = _filter_new_notices([{"notice_id": notice_id} for notice_id in (1, 2, 3, 4, 5)])
    assert [notice["notice_id"] for notice in selected] == [3, 4]


def test_notice_filter_rereads_textless_notices_from_before_pdf_decoding_fix():
    stamped = datetime.now(timezone.utc)
    notices = [
        # Saved empty from base64 text before version 3: read once more.
        _notice(20, status="done", sent_at=stamped, version=2, text=""),
        _notice(21, status="done", sent_at=stamped, version=2, text=None),
        # Has text, or already read by the fixed pipeline: leave alone.
        _notice(22, status="done", sent_at=stamped, version=2),
        _notice(23, status="done", sent_at=stamped, version=3, text=""),
    ]
    old = _notice(24, status="done", sent_at=stamped, version=2, text="")
    old.portal_date = date.today() - timedelta(days=45)
    with SessionLocal() as session:
        session.add_all([*notices, old])
        session.commit()

    selected = _filter_new_notices([{"notice_id": notice_id} for notice_id in (20, 21, 22, 23, 24)])
    assert [notice["notice_id"] for notice in selected] == [20, 21]


def test_atomic_dispatch_rolls_back_stamp_on_failure(monkeypatch):
    with SessionLocal() as session:
        session.add(_notice(10, status="done", sent_at=None, version=2))
        session.commit()

    monkeypatch.setattr(
        notice_dispatcher,
        "is_timetable_change_title",
        lambda *_args, **_kwargs: (_ for _ in ()).throw(RuntimeError("classification failed")),
    )
    with pytest.raises(RuntimeError, match="classification failed"):
        notice_dispatcher.dispatch_for_new_notices([10])

    with SessionLocal() as session:
        notice = session.query(Notice).filter(Notice.notice_id == 10).one()
        assert notice.notification_sent_at is None
        assert session.query(NotificationJob).count() == 0


def test_dispatch_stamps_notice_without_queuing_a_push():
    with SessionLocal() as session:
        session.add(_subscription("ROLL1"))
        session.add(_notice(11, status="done", sent_at=None, version=2))
        session.commit()

    assert notice_dispatcher.dispatch_for_new_notices([11]) == 1
    with SessionLocal() as session:
        notice = session.query(Notice).filter(Notice.notice_id == 11).one()
        assert notice.notification_sent_at is not None
        assert session.query(NotificationJob).count() == 0


def test_broadcast_validates_input_then_reports_it_is_turned_off():
    with pytest.raises(ValueError, match="audience"):
        broadcast_service.send_broadcast("T", "B", audience="everyone")
    with pytest.raises(ValueError, match="target_roll"):
        broadcast_service.send_broadcast("T", "B", audience="individual", target_roll="")

    with SessionLocal() as session:
        session.add(_subscription("VALID"))
        session.commit()
    result = broadcast_service.send_broadcast(
        "T", "B", audience="individual", target_roll=" valid "
    )
    assert result["queued_count"] == 0
    assert "turned off" in result["reason"]
    with SessionLocal() as session:
        assert session.query(NotificationJob).count() == 0


def test_internal_history_checkpoints_are_hidden_from_users():
    now = datetime.now(timezone.utc)
    with SessionLocal() as session:
        session.add_all([
            NotificationHistory(
                roll_number="ROLL1",
                category="marks",
                title="[internal] marks hash checkpoint",
                delivery_status="internal",
                is_read=False,
                created_at=now,
            ),
            NotificationHistory(
                roll_number="ROLL1",
                category="marks",
                title="Marks updated",
                delivery_status="sent",
                is_read=False,
                created_at=now,
            ),
        ])
        session.commit()

    assert [item["title"] for item in list_history("ROLL1")] == ["Marks updated"]
    assert unread_count("ROLL1") == 1


def test_fcm_android_ttl_uses_timedelta(monkeypatch):
    captured = {}

    class FakeAndroidConfig:
        def __init__(self, priority=None, ttl=None):
            captured["priority"] = priority
            captured["ttl"] = ttl

    class FakeWebpushConfig:
        def __init__(self, headers=None):
            captured["headers"] = headers

    class FakeMessage:
        def __init__(self, token=None, data=None, android=None, webpush=None):
            captured["token"] = token
            captured["data"] = data
            captured["android"] = android
            captured["webpush"] = webpush

    fake_messaging = types.SimpleNamespace(
        AndroidConfig=FakeAndroidConfig,
        WebpushConfig=FakeWebpushConfig,
        Message=FakeMessage,
        send=lambda _message: "message-id",
    )
    fake_firebase = types.SimpleNamespace(_apps=[object()], messaging=fake_messaging)
    monkeypatch.setitem(sys.modules, "firebase_admin", fake_firebase)
    monkeypatch.setitem(sys.modules, "firebase_admin.messaging", fake_messaging)

    from services.fcm_service import send_fcm_notification

    assert send_fcm_notification("token", {"title": "Hello", "priority": "high"}) is True
    from datetime import timedelta

    assert captured["priority"] == "high"
    assert captured["ttl"] == timedelta(seconds=172800)
    assert captured["headers"]["TTL"] == "172800"


def test_webpush_falls_back_from_stale_endpoint_to_next_valid_device(monkeypatch):
    stale = _subscription("ROLL1", "https://push.example/stale")
    valid = _subscription("ROLL1", "https://push.example/valid")
    stale.created_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
    valid.created_at = datetime(2026, 1, 2, tzinfo=timezone.utc)
    with SessionLocal() as session:
        session.add_all([stale, valid])
        session.commit()
        stale_id = stale.id
        valid_id = valid.id

    from services import push_worker as worker_module
    import services.fcm_service as fcm_module

    monkeypatch.setattr(fcm_module, "get_fcm_tokens_for_roll", lambda *_args, **_kwargs: [])
    monkeypatch.setattr(
        worker_module.subscription_manager,
        "get_decrypted_subscription_info",
        lambda subscription_id: {
            "id": subscription_id,
            "roll_number": "ROLL1",
            "endpoint": f"https://push.example/{'stale' if subscription_id == stale_id else 'valid'}",
            "keys": {"p256dh": "key", "auth": "auth"},
        },
    )
    removed = []
    monkeypatch.setattr(
        worker_module.subscription_manager,
        "drop_webpush_endpoint",
        lambda subscription_id: removed.append(subscription_id) or True,
    )
    monkeypatch.setattr(
        worker_module.subscription_manager,
        "touch_last_used",
        lambda _subscription_id: None,
    )
    statuses = iter([404, 201])
    monkeypatch.setattr(
        worker_module,
        "_send_webpush",
        lambda *_args, **_kwargs: next(statuses),
    )

    worker_module._process_job({
        "id": 999,
        "target_roll": "ROLL1",
        "attempts": 1,
        "max_attempts": 3,
        "payload": {
            "roll_number": "ROLL1",
            "notification": {
                "category": "timetable",
                "kind": "class_reminder",
                "title": "Hello",
                "body": "Body",
                "priority": "standard",
            },
        },
    })

    assert removed == [valid_id]
    with SessionLocal() as session:
        history = session.query(NotificationHistory).one()
        assert history.delivery_status == "sent"


def test_health_uses_runtime_worker_state_and_confirmed_history(monkeypatch):
    now = datetime.now(timezone.utc)
    with SessionLocal() as session:
        session.add(_subscription("ROLL1"))
        session.add_all([
            NotificationHistory(
                roll_number="ROLL1",
                category="notice",
                title="Delivered",
                delivery_status="sent",
                priority="standard",
                created_at=now,
            ),
            NotificationHistory(
                roll_number="ROLL1",
                category="notice",
                title="Failed",
                delivery_status="failed",
                priority="standard",
                created_at=now,
            ),
            NotificationHistory(
                roll_number="ROLL1",
                category="marks",
                title="[internal] marks hash checkpoint",
                delivery_status="internal",
                priority="internal",
                created_at=now,
            ),
        ])
        session.commit()

    from services import notification_health_service
    monkeypatch.setattr(
        notification_health_service.push_worker,
        "runtime_status",
        lambda: {
            "running": True,
            "configured_threads": 10,
            "live_worker_threads": 10,
            "reaper_alive": True,
            "started_at": now.isoformat(),
        },
    )

    health = notification_health_service.get_push_notification_health()
    assert health["worker"]["alive"] is True
    assert health["worker"]["live_worker_threads"] == 10
    assert health["delivery"]["done_last_24h"] == 1
    assert health["delivery"]["failed_last_24h"] == 1
    assert health["history"]["total_sent_7d"] == 1
    assert health["history"]["total_failed_7d"] == 1
    assert health["subscriptions"]["total_subscriptions"] == 1


def test_permanent_webpush_failure_is_terminal_without_worker_exception(monkeypatch):
    job = NotificationJob(
        job_type="push_send",
        status="processing",
        payload='{"roll_number":"ROLL1","notification":{"category":"timetable","kind":"class_reminder","title":"Bad","priority":"standard"}}',
        target_roll="ROLL1",
        attempts=1,
        max_attempts=3,
        scheduled_at=datetime.now(timezone.utc),
        created_at=datetime.now(timezone.utc),
    )
    with SessionLocal() as session:
        session.add(_subscription("ROLL1"))
        session.add(job)
        session.commit()
        job_id = job.id

    from services import push_worker as worker_module
    import services.fcm_service as fcm_module

    monkeypatch.setattr(fcm_module, "get_fcm_tokens_for_roll", lambda *_args, **_kwargs: [])
    monkeypatch.setattr(
        worker_module.subscription_manager,
        "get_decrypted_subscription_info",
        lambda subscription_id: {
            "id": subscription_id,
            "roll_number": "ROLL1",
            "endpoint": "https://push.example/device",
            "keys": {"p256dh": "key", "auth": "auth"},
        },
    )
    monkeypatch.setattr(worker_module, "_send_webpush", lambda *_args, **_kwargs: 400)
    worker_module._process_job({
        "id": job_id,
        "target_roll": "ROLL1",
        "attempts": 1,
        "max_attempts": 3,
        "payload": {
            "roll_number": "ROLL1",
            "notification": {
                "category": "timetable",
                "kind": "class_reminder",
                "title": "Bad",
                "priority": "standard",
            },
        },
    })

    with SessionLocal() as session:
        stored_job = session.query(NotificationJob).filter(NotificationJob.id == job_id).one()
        assert stored_job.status == "failed"
        assert stored_job.last_error == "Push delivery failed on every device"
        history = session.query(NotificationHistory).one()
        assert history.delivery_status == "failed"


def test_worker_delivery_matches_mixed_case_subscription_rolls(monkeypatch):
    stored = _subscription("mixedroll", "https://push.example/mixed")
    with SessionLocal() as session:
        session.add(stored)
        session.commit()

    from services import push_worker as worker_module
    import services.fcm_service as fcm_module

    monkeypatch.setattr(fcm_module, "get_fcm_tokens_for_roll", lambda *_args, **_kwargs: [])
    monkeypatch.setattr(worker_module, "_send_webpush", lambda *_args, **_kwargs: 201)
    monkeypatch.setattr(
        worker_module.subscription_manager,
        "get_decrypted_subscription_info",
        lambda subscription_id: {
            "id": subscription_id,
            "roll_number": "mixedroll",
            "endpoint": "https://push.example/mixed",
            "keys": {"p256dh": "key", "auth": "auth"},
        },
    )
    monkeypatch.setattr(
        worker_module.subscription_manager,
        "touch_last_used",
        lambda _subscription_id: None,
    )

    worker_module._process_job({
        "id": 998,
        "target_roll": "MIXEDROLL",
        "attempts": 1,
        "max_attempts": 3,
        "payload": {
            "roll_number": "MIXEDROLL",
            "notification": {
                "category": "timetable",
                "kind": "class_reminder",
                "title": "Mixed case",
                "priority": "standard",
            },
        },
    })

    with SessionLocal() as session:
        history = session.query(NotificationHistory).one()
        assert history.delivery_status == "sent"


def test_fcm_registration_strips_token_from_old_account_without_webpush_row():
    old_row = _subscription("OLDROLL", "https://push.example/old")
    old_row.fcm_token = "device-token"
    with SessionLocal() as session:
        session.add(old_row)
        session.commit()

    from services.fcm_service import register_fcm_token

    result = register_fcm_token("newroll", "device-token", "Android")
    assert result == {"id": None, "updated": False}
    with SessionLocal() as session:
        old = session.query(PushSubscription).filter(
            PushSubscription.roll_number == "OLDROLL"
        ).one()
        assert old.fcm_token is None


def test_future_scheduled_jobs_do_not_trigger_stuck_worker_warning(monkeypatch):
    now = datetime.now(timezone.utc)
    future = now + timedelta(hours=3)
    with SessionLocal() as session:
        session.add(NotificationJob(
            job_type="push_send",
            status="pending",
            payload='{"roll_number":"ROLL1","notification":{"category":"digest","title":"Later"}}',
            target_roll="ROLL1",
            scheduled_at=future,
            created_at=now,
        ))
        session.commit()

    from services import notification_health_service
    monkeypatch.setattr(
        notification_health_service.push_worker,
        "runtime_status",
        lambda: {
            "running": True,
            "configured_threads": 10,
            "live_worker_threads": 10,
            "reaper_alive": True,
            "started_at": now.isoformat(),
        },
    )
    health = notification_health_service.get_push_notification_health()
    assert health["worker"]["warning"] == ""


def test_fcm_success_still_delivers_webpush_to_non_fcm_devices(monkeypatch):
    android = _subscription("ROLL1", "https://push.example/android")
    android.fcm_token = "android-token"
    desktop = _subscription("ROLL1", "https://push.example/desktop")
    with SessionLocal() as session:
        session.add_all([android, desktop])
        session.commit()
        android_id = android.id
        desktop_id = desktop.id

    from services import push_worker as worker_module
    import services.fcm_service as fcm_module

    monkeypatch.setattr(
        fcm_module,
        "get_fcm_tokens_for_roll",
        lambda *_args, **_kwargs: [{"id": android_id, "fcm_token": "android-token"}],
    )
    monkeypatch.setattr(fcm_module, "send_fcm_notification", lambda *_args, **_kwargs: True)
    monkeypatch.setattr(
        worker_module.subscription_manager,
        "get_decrypted_subscription_info",
        lambda subscription_id: {
            "id": subscription_id,
            "roll_number": "ROLL1",
            "fcm_token": "android-token" if subscription_id == android_id else None,
            "endpoint": (
                "https://push.example/android"
                if subscription_id == android_id
                else "https://push.example/desktop"
            ),
            "keys": {"p256dh": "key", "auth": "auth"},
        },
    )
    monkeypatch.setattr(
        worker_module.subscription_manager,
        "touch_last_used",
        lambda _subscription_id: None,
    )
    sent_endpoints = []
    monkeypatch.setattr(
        worker_module,
        "_send_webpush",
        lambda subscription, *_args, **_kwargs: sent_endpoints.append(subscription["endpoint"]) or 201,
    )

    worker_module._process_job({
        "id": 997,
        "target_roll": "ROLL1",
        "attempts": 1,
        "max_attempts": 3,
        "payload": {
            "roll_number": "ROLL1",
            "notification": {
                "category": "timetable",
                "kind": "class_reminder",
                "title": "Multi-device",
                "priority": "standard",
            },
        },
    })

    assert sent_endpoints == ["https://push.example/desktop"]
    with SessionLocal() as session:
        assert session.query(NotificationHistory).count() == 1
        assert session.query(NotificationHistory).one().delivery_status == "sent"


def test_fcm_registration_rejects_supplied_unmatched_endpoint(monkeypatch):
    with SessionLocal() as session:
        first = _subscription("ROLL1", "encrypted-one")
        first.device_info = "Android"
        second = _subscription("ROLL1", "encrypted-two")
        second.device_info = "Android"
        session.add_all([first, second])
        session.commit()

    from services import fcm_service
    monkeypatch.setattr(fcm_service, "_row_for_endpoint", lambda _rows, _endpoint: None)

    result = fcm_service.register_fcm_token(
        "ROLL1", "new-token", device_info="Android", endpoint="https://push.example/new"
    )
    assert result == {"id": None, "updated": False}
    with SessionLocal() as session:
        assert session.query(PushSubscription).filter(PushSubscription.fcm_token == "new-token").count() == 0


def test_partial_device_failure_retries_only_failed_device(monkeypatch):
    first = _subscription("ROLL1", "https://push.example/first")
    second = _subscription("ROLL1", "https://push.example/second")
    first.created_at = datetime(2026, 1, 2, tzinfo=timezone.utc)
    second.created_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
    notification = {
        "category": "timetable",
        "kind": "class_reminder",
        "title": "Class soon",
        "body": "Your class starts soon",
    }
    with SessionLocal() as session:
        session.add_all([first, second])
        session.flush()
        first_id, second_id = first.id, second.id
        job = NotificationJob(
            job_type="push_send",
            status="processing",
            payload=json.dumps({"roll_number": "ROLL1", "notification": notification}),
            target_roll="ROLL1",
            attempts=1,
            max_attempts=3,
            scheduled_at=datetime.now(timezone.utc),
            created_at=datetime.now(timezone.utc),
        )
        session.add(job)
        session.commit()
        job_id = job.id

    from services import push_worker as worker_module
    monkeypatch.setattr(
        worker_module.subscription_manager,
        "get_decrypted_subscription_info",
        lambda subscription_id: {
            "id": subscription_id,
            "roll_number": "ROLL1",
            "endpoint": f"https://push.example/{'first' if subscription_id == first_id else 'second'}",
            "keys": {"p256dh": "key", "auth": "auth"},
        },
    )
    monkeypatch.setattr(worker_module.subscription_manager, "touch_last_used", lambda _id: None)
    calls = []
    outcomes = {
        "https://push.example/first": [201],
        "https://push.example/second": [503, 201],
    }

    def send(target, _payload, _ttl):
        endpoint = target["endpoint"]
        calls.append(endpoint)
        return outcomes[endpoint].pop(0)

    monkeypatch.setattr(worker_module, "_send_webpush", send)
    worker_module._process_job({
        "id": job_id,
        "target_roll": "ROLL1",
        "attempts": 1,
        "max_attempts": 3,
        "payload": {"roll_number": "ROLL1", "notification": notification},
    })

    with SessionLocal() as session:
        row = session.query(NotificationJob).filter(NotificationJob.id == job_id).one()
        retry_payload = json.loads(row.payload)
        assert row.status == "pending"
        assert retry_payload["remaining_subscription_ids"] == [second_id]
        assert retry_payload["delivery_history_recorded"] is True
        row.status = "processing"
        row.attempts = 2
        session.commit()

    worker_module._process_job({
        "id": job_id,
        "target_roll": "ROLL1",
        "attempts": 2,
        "max_attempts": 3,
        "payload": retry_payload,
    })

    assert calls == ["https://push.example/first", "https://push.example/second", "https://push.example/second"]
    with SessionLocal() as session:
        assert session.query(NotificationJob).filter(NotificationJob.id == job_id).one().status == "done"
        assert session.query(NotificationHistory).filter(NotificationHistory.delivery_status == "sent").count() == 1


def test_timetable_reschedule_cancels_overdue_pending_reminder():
    from services.notification_queue import cancel_pending_timetable_jobs_for_roll_today
    import json

    now = datetime.now(timezone.utc)
    with SessionLocal() as session:
        session.add(NotificationJob(
            job_type="push_send",
            status="pending",
            payload=json.dumps({
                "roll_number": "ROLL1",
                "notification": {"category": "timetable", "kind": "class_reminder", "title": "Old class"},
            }),
            target_roll="ROLL1",
            attempts=0,
            max_attempts=3,
            scheduled_at=now - timedelta(minutes=5),
            created_at=now - timedelta(minutes=10),
        ))
        session.commit()

    assert cancel_pending_timetable_jobs_for_roll_today("ROLL1") == 1
    with SessionLocal() as session:
        assert session.query(NotificationJob).one().status == "cancelled"


def test_fcm_stale_classifier_does_not_delete_on_generic_not_found():
    from services.fcm_service import _is_stale_token_error

    NotFoundError = type("NotFoundError", (Exception,), {})
    generic = NotFoundError("Requested entity was not found")
    generic.code = "not-found"
    assert _is_stale_token_error(generic) is False

    UnregisteredError = type("UnregisteredError", (Exception,), {})
    assert _is_stale_token_error(UnregisteredError("registration token is not registered")) is True


def test_fcm_registration_requires_endpoint_even_with_existing_rows():
    from services.fcm_service import register_fcm_token

    with SessionLocal() as session:
        session.add(_subscription("ROLL1", "encrypted-endpoint"))
        session.commit()

    assert register_fcm_token("ROLL1", "device-token", "Android", endpoint=None) == {
        "id": None,
        "updated": False,
    }
    with SessionLocal() as session:
        assert session.query(PushSubscription).filter(PushSubscription.fcm_token == "device-token").count() == 0


def test_exhausted_partial_delivery_is_reported_separately(monkeypatch):
    first = _subscription("ROLL1", "https://push.example/first")
    second = _subscription("ROLL1", "https://push.example/second")
    first.created_at = datetime(2026, 1, 2, tzinfo=timezone.utc)
    second.created_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
    notification = {
        "category": "weekly_summary",
        "kind": "weekly_summary",
        "title": "Weekly summary",
        "body": "Summary",
        "dedupeKey": "weekly:2026-12-08",
    }
    with SessionLocal() as session:
        session.add_all([first, second])
        session.flush()
        first_id, second_id = first.id, second.id
        job = NotificationJob(
            job_type="push_send", status="processing",
            payload=json.dumps({"roll_number": "ROLL1", "notification": notification}),
            target_roll="ROLL1", attempts=1, max_attempts=1,
            scheduled_at=datetime.now(timezone.utc), created_at=datetime.now(timezone.utc),
        )
        session.add(job)
        session.commit()
        job_id = job.id

    from services import push_worker as worker_module
    monkeypatch.setattr(
        worker_module.subscription_manager,
        "get_decrypted_subscription_info",
        lambda subscription_id: {
            "id": subscription_id,
            "roll_number": "ROLL1",
            "endpoint": f"https://push.example/{'first' if subscription_id == first_id else 'second'}",
            "keys": {"p256dh": "key", "auth": "auth"},
        },
    )
    monkeypatch.setattr(worker_module.subscription_manager, "touch_last_used", lambda _id: None)
    monkeypatch.setattr(
        worker_module,
        "_send_webpush",
        lambda target, *_args: 201 if target["endpoint"].endswith("first") else 503,
    )

    worker_module._process_job({
        "id": job_id, "target_roll": "ROLL1", "attempts": 1, "max_attempts": 1,
        "payload": {"roll_number": "ROLL1", "notification": notification},
    })

    with SessionLocal() as session:
        row = session.query(NotificationJob).filter(NotificationJob.id == job_id).one()
        assert row.status == "partial_failed"
        assert "1 device" in row.last_error
        assert session.query(NotificationHistory).filter(NotificationHistory.delivery_status == "sent").count() == 1
