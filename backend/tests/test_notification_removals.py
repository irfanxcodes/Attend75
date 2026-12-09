"""
Only three push notifications exist: class reminders for students with a
timetable, the Monday weekly summary, and a Friend Circle request alert. These
tests keep it that way and check that class reminders are queued at the right
time, once.
"""
import ast
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest

from db.models.circle import CircleFriendship, CircleMember
from db.models.notice import Notice
from db.models.notification_job import NotificationJob
from db.models.notification_preference import NotificationPreference
from db.models.push_subscription import PushSubscription
from db.models.student_registry import StudentRegistry
from db.session import SessionLocal, init_database
from services import notification_queue
from services.notification_policy import CLASS_REMINDER, WEEKLY_SUMMARY, is_enabled
from services.payload_builder import build_payload

IST = timezone(timedelta(hours=5, minutes=30))
TABLES = (NotificationJob, NotificationPreference, PushSubscription, StudentRegistry, Notice, CircleMember, CircleFriendship)


@pytest.fixture(autouse=True)
def database():
    init_database()

    def clear():
        with SessionLocal() as session:
            for model in TABLES:
                session.query(model).delete(synchronize_session=False)
            session.commit()

    clear()
    yield
    clear()


def _subscription(roll, endpoint="https://push.example/a", has_timetable=True, subjects=None, fcm=None):
    now = datetime.now(timezone.utc)
    return PushSubscription(
        roll_number=roll, endpoint=endpoint, p256dh_key="k", auth_key="a", consent_at=now, created_at=now,
        has_timetable=has_timetable, fcm_token=fcm,
        cached_subjects_json=json.dumps(subjects) if subjects is not None else None,
    )


def _jobs():
    with SessionLocal() as session:
        return [(job, json.loads(job.payload)) for job in session.query(NotificationJob).order_by(NotificationJob.id)]


# ── Policy ───────────────────────────────────────────────────────────────────

def test_only_class_reminders_and_weekly_summary_are_enabled():
    assert is_enabled(build_payload("timetable", "🔔 FM in 15 min", "b", kind=CLASS_REMINDER))
    assert is_enabled(build_payload("weekly_summary", "📊 Weekly", "b", kind=WEEKLY_SUMMARY))
    for category in ("notice", "attendance", "digest", "nudge", "marks", "broadcast", "relink", "storage_alert"):
        assert not is_enabled(build_payload(category, "t", "b"))
    assert not is_enabled(build_payload("timetable", "Timetable Updated", "b"))
    assert not is_enabled(build_payload("timetable", "📅 Tomorrow: 4 classes", "b"))


def test_jobs_queued_before_kinds_existed_are_recognised():
    assert is_enabled({"category": "timetable", "title": "🔔 FM in 15 min"})
    assert is_enabled({"category": "weekly_summary", "title": "📊 Weekly attendance summary"})


def test_enqueue_refuses_turned_off_kinds():
    refused = notification_queue.enqueue(
        "push_send", {"roll_number": "R1", "notification": build_payload("notice", "New notice", "b")}, target_roll="R1")
    allowed = notification_queue.enqueue(
        "push_send", {"roll_number": "R1", "notification": build_payload("weekly_summary", "W", "b", kind=WEEKLY_SUMMARY)},
        target_roll="R1")
    batch = notification_queue.enqueue_batch([
        {"job_type": "push_send", "payload": {"roll_number": "R1", "notification": build_payload("broadcast", "t", "b")}},
    ])
    assert refused is None and allowed and batch == 0
    assert [p["notification"]["kind"] for _, p in _jobs()] == [WEEKLY_SUMMARY]


def test_worker_cancels_turned_off_jobs_already_in_the_queue(monkeypatch):
    from services import push_worker
    with SessionLocal() as session:
        job = NotificationJob(job_type="push_send", status="processing",
                              payload=json.dumps({"roll_number": "R1", "notification": {"category": "notice", "title": "x"}}),
                              target_roll="R1", attempts=1, max_attempts=3,
                              scheduled_at=datetime.now(timezone.utc), created_at=datetime.now(timezone.utc))
        session.add(job)
        session.commit()
        job_id = job.id
    monkeypatch.setattr(push_worker, "_send_webpush", lambda *a, **k: pytest.fail("must not send"))
    push_worker._process_job({"id": job_id, "target_roll": "R1", "attempts": 1, "max_attempts": 3,
                              "payload": {"roll_number": "R1", "notification": {"category": "notice", "title": "x"}}})
    with SessionLocal() as session:
        assert session.query(NotificationJob).filter(NotificationJob.id == job_id).one().status == "cancelled"


def test_startup_no_longer_starts_removed_schedulers():
    source = (Path(__file__).resolve().parent.parent / "app.py").read_text()
    names = {n.id for n in ast.walk(ast.parse(source)) if isinstance(n, ast.Name)} | {
        a.name for n in ast.walk(ast.parse(source)) if isinstance(n, ast.ImportFrom) for a in n.names}
    for removed in ("background_fetch_scheduler", "deadline_scheduler", "nudge_scheduler"):
        assert removed not in names


def test_login_and_marks_have_no_alert_hooks():
    import services.auth_service as auth_service
    source = Path(auth_service.__file__).read_text()
    assert not hasattr(auth_service, "_evaluate_attendance_from_login")
    assert "check_and_notify_marks_update" not in source


def test_new_notices_are_stamped_without_any_push(monkeypatch):
    import services.notice_dispatcher as dispatcher
    with SessionLocal() as session:
        session.add_all([
            Notice(notice_id=1, title="BBA S5(2028) ET Exam seating", portal_date=date.today(),
                   processing_status="done", source_program="BBA", pdf_url_path="Notice/1.pdf", processing_version=2),
            Notice(notice_id=2, title="BBA Semester-5 Time Table From 10-12-2026", portal_date=date.today(),
                   processing_status="done", source_program="BBA", pdf_url_path="Notice/2.pdf", processing_version=2),
            _subscription("S5"),
        ])
        session.commit()
    rescheduled = []
    monkeypatch.setattr(dispatcher, "_reschedule_todays_reminders_for_new_timetable", rescheduled.append)
    assert dispatcher.dispatch_for_new_notices([1, 2]) == 2
    assert _jobs() == []
    with SessionLocal() as session:
        assert all(n.notification_sent_at is not None for n in session.query(Notice))
    import time
    for _ in range(50):
        if rescheduled:
            break
        time.sleep(0.02)
    assert rescheduled == [2]  # a new timetable still refreshes today's class reminders


# ── Class reminder times ─────────────────────────────────────────────────────

@pytest.mark.parametrize("text,expected", [
    ("9:30 – 10:20 AM", (9, 30)),
    ("10:25 – 11:15 AM", (10, 25)),
    ("11:20 AM – 12:10 PM", (11, 20)),
    ("12:20 – 1:10 PM", (12, 20)),
    ("1:15 – 2:05 PM", (13, 15)),
    ("3:10 – 4:00 PM", (15, 10)),
    ("1:45 – 2:35 PM", (13, 45)),       # B.Tech S5 (was mapped to 1:15)
    ("1:20 PM – 2:10 PM", (13, 20)),    # Law session 4 (was mapped to 12:20)
    ("11:40 – 12:30 PM", (11, 40)),
    ("09.30 AM to 10.20 AM", (9, 30)),
    ("14:00 - 15:00", (14, 0)),
    ("2:00 - 3:00", (14, 0)),
    ("Period 8", None),
    ("", None),
])
def test_class_start_time(text, expected):
    from services.timetable_reminder_engine import class_start_time
    assert class_start_time(text) == expected


# ── Class reminder scheduling ────────────────────────────────────────────────

MORNING = datetime(2026, 12, 9, 8, 0, tzinfo=IST)  # a Wednesday
CLASSES = [
    {"day": "Wednesday", "time": "10:25 – 11:15 AM", "course": "ESE", "section": "L", "room": "BB-9"},
    {"day": "Wednesday", "time": "12:20 – 1:10 PM", "course": "HRM", "section": "L", "room": "BB-9"},
    {"day": "Wednesday", "time": "12:20 – 1:10 PM", "course": "OM", "section": "M", "room": "BB-4"},  # clash
    {"day": "Wednesday", "time": "7:30 – 8:20 AM", "course": "EARLY", "section": "L"},            # already past
    {"day": "Wednesday", "time": "Period 9", "course": "UNKNOWN", "section": "L"},                # no time
]


def test_reminders_are_queued_before_each_class_once(monkeypatch):
    import services.timetable_reminder_engine as engine
    monkeypatch.setattr(engine, "_todays_classes", lambda roll, day: [c for c in CLASSES if c["day"] == day])

    assert engine.schedule_reminders_for_student("s5", MORNING) == 3
    assert engine.schedule_reminders_for_student("S5", MORNING) == 0  # second run adds nothing

    jobs = _jobs()
    assert [job.target_roll for job, _ in jobs] == ["S5"] * 3
    times = sorted(job.scheduled_at.replace(tzinfo=timezone.utc).astimezone(IST).strftime("%H:%M") for job, _ in jobs)
    assert times == ["10:10", "12:05", "12:05"]  # 15 minutes before each class, clash included
    for _, payload in jobs:
        notification = payload["notification"]
        assert notification["kind"] == CLASS_REMINDER
        assert notification["ttl"] == 15 * 60  # expires when the class starts
        assert notification["deepLink"] == "/app/history"


def test_reminders_follow_the_students_preferences(monkeypatch):
    import services.timetable_reminder_engine as engine
    monkeypatch.setattr(engine, "_todays_classes", lambda roll, day: [c for c in CLASSES if c["day"] == day])
    now = datetime.now(timezone.utc)
    with SessionLocal() as session:
        # Saved under a lowercase roll, as 480 production rows are.
        session.add(NotificationPreference(roll_number="s1", timetable_enabled=True, reminder_lead_minutes=30,
                                           created_at=now, updated_at=now))
        session.add(NotificationPreference(roll_number="S2", timetable_enabled=False, created_at=now, updated_at=now))
        session.commit()
    assert engine.schedule_reminders_for_student("S1", MORNING) == 3
    assert engine.schedule_reminders_for_student("S2", MORNING) == 0
    first = min(job.scheduled_at.replace(tzinfo=timezone.utc) for job, _ in _jobs())
    assert first.astimezone(IST).strftime("%H:%M") == "09:55"


def test_rescheduling_after_cancel_requeues_but_never_duplicates(monkeypatch):
    import services.timetable_reminder_engine as engine
    monkeypatch.setattr(engine, "_todays_classes", lambda roll, day: [c for c in CLASSES if c["day"] == day])
    engine.schedule_reminders_for_student("S5", MORNING)
    with SessionLocal() as session:
        session.query(NotificationJob).update({"status": "cancelled"})
        session.commit()
    assert engine.schedule_reminders_for_student("S5", MORNING) == 3


def test_daily_run_covers_each_student_once_across_letter_case(monkeypatch):
    import services.timetable_reminder_engine as engine
    seen = []
    monkeypatch.setattr(engine, "schedule_reminders_for_student", lambda roll, now: seen.append(roll) or 0)
    with SessionLocal() as session:
        session.add_all([_subscription("24fmuchh010540"), _subscription("24FMUCHH010540", "https://push.example/b"),
                         _subscription("NOTT", has_timetable=False)])
        session.commit()
    engine.schedule_reminders_for_today()
    assert seen == ["24FMUCHH010540"]


def test_uploaded_timetable_gives_reminders_without_subjects():
    import services.timetable_reminder_engine as engine
    upload = [{"day": "Wednesday", "time": "1:20 PM – 2:10 PM", "course": "CONLAW", "section": "A"},
              {"day": "Thursday", "time": "9:40 AM – 10:30 AM", "course": "TORTS", "section": "A"}]
    with SessionLocal() as session:
        session.add(Notice(notice_id=900, title="[STUDENT_TIMETABLE] 24law1", portal_date=date.today(),
                           processing_status="done", source_program="24law1", pdf_url_path="",
                           cleaned_text=json.dumps(upload), notification_sent_at=datetime.now(timezone.utc)))
        session.add(_subscription("24law1"))
        session.commit()
    assert engine.schedule_reminders_for_student("24LAW1", MORNING) == 1
    (job, payload), = _jobs()
    assert job.scheduled_at.replace(tzinfo=timezone.utc).astimezone(IST).strftime("%H:%M") == "13:05"
    assert payload["notification"]["title"] == "🔔 CONLAW in 15 min"


# ── Weekly summary ───────────────────────────────────────────────────────────

def test_weekly_summary_is_tagged_and_sent_once_per_student(monkeypatch):
    import services.weekly_summary_service as weekly
    with SessionLocal() as session:
        session.add_all([_subscription("24abc"), _subscription("24ABC", "https://push.example/b")])
        session.commit()
    monkeypatch.setattr(weekly, "compute_weekly_summary", lambda roll: {
        "overall": 81.5, "delta": 1.5, "direction": "up", "tone": "positive", "priority": "standard"})
    assert weekly.run_weekly_summary() == 1
    (job, payload), = _jobs()
    assert job.target_roll == "24ABC"
    assert payload["notification"]["kind"] == WEEKLY_SUMMARY


# ── Devices ──────────────────────────────────────────────────────────────────

def test_fcm_token_is_attached_to_the_device_with_that_endpoint():
    from services.crypto_service import credential_crypto_service as crypto
    from services.fcm_service import register_fcm_token
    now = datetime.now(timezone.utc)
    rows = [PushSubscription(roll_number="R1", endpoint=crypto.encrypt(f"https://push.example/{n}"),
                             p256dh_key=crypto.encrypt("k"), auth_key=crypto.encrypt("a"), device_info="Android",
                             consent_at=now, created_at=now + timedelta(seconds=i))
            for i, n in enumerate(("phone-1", "phone-2"))]
    with SessionLocal() as session:
        session.add_all(rows)
        session.commit()
        first_id = rows[0].id
    result = register_fcm_token("R1", "token-1", "Android", endpoint="https://push.example/phone-1")
    assert result == {"id": first_id, "updated": True}  # not the newest Android row


def test_gone_endpoint_keeps_a_device_that_still_has_fcm():
    from services.subscription_manager import drop_webpush_endpoint
    with SessionLocal() as session:
        with_fcm = _subscription("R1", fcm="token")
        without = _subscription("R1", "https://push.example/b")
        session.add_all([with_fcm, without])
        session.commit()
        keep_id, gone_id = with_fcm.id, without.id
    drop_webpush_endpoint(keep_id)
    drop_webpush_endpoint(gone_id)
    with SessionLocal() as session:
        kept = session.query(PushSubscription).filter(PushSubscription.id == keep_id).one()
        assert kept.fcm_token == "token" and kept.endpoint == ""
        assert session.query(PushSubscription).filter(PushSubscription.id == gone_id).count() == 0


def test_every_device_gets_the_reminder_once(monkeypatch):
    from services import push_worker
    import services.fcm_service as fcm
    with SessionLocal() as session:
        android = _subscription("R1", "https://push.example/android", fcm="android-token")
        laptop = _subscription("R1", "https://push.example/laptop")
        tablet = _subscription("R1", "https://push.example/tablet")
        session.add_all([android, laptop, tablet])
        session.commit()
        ids = {android.id: "android", laptop.id: "laptop", tablet.id: "tablet"}
    monkeypatch.setattr(push_worker.subscription_manager, "get_decrypted_subscription_info", lambda sid: {
        "id": sid, "roll_number": "R1", "endpoint": f"https://push.example/{ids[sid]}", "keys": {"p256dh": "k", "auth": "a"}})
    fcm_sent, webpush_sent = [], []
    monkeypatch.setattr(fcm, "send_fcm_notification", lambda token, *a, **k: fcm_sent.append(token) or True)
    monkeypatch.setattr(push_worker, "_send_webpush", lambda sub, *a, **k: webpush_sent.append(sub["endpoint"]) or 201)
    push_worker._process_job({"id": -1, "target_roll": "R1", "attempts": 1, "max_attempts": 3, "payload": {
        "roll_number": "R1", "notification": build_payload("timetable", "🔔 FM in 15 min", "b", kind=CLASS_REMINDER)}})
    assert fcm_sent == ["android-token"]
    assert sorted(webpush_sent) == ["https://push.example/laptop", "https://push.example/tablet"]


def test_upload_is_used_when_a_newer_program_notice_does_not_match(monkeypatch):
    import services.timetable_reminder_engine as engine
    import services.notice_service as notice_service
    monkeypatch.setattr(notice_service, "get_student_program", lambda roll: "BA-LLB(Hons)")
    upload = [{"day": "Wednesday", "time": "1:20 PM – 2:10 PM", "course": "CONLAW", "section": "A"}]
    other_program_text = "\n".join([
        "| | Wednesday, 9 December, 2026 | | | Thursday, 10 December, 2026 | | |",
        "| TIME | Course | Faculty Name | Sem | Course | Faculty Name | Sem |",
        "| 09.30 AM to 10.20 AM | FM-L | Someone | 5 | OM-L | Someone | 5 |",
    ] * 3)
    with SessionLocal() as session:
        session.add(Notice(notice_id=901, title="[STUDENT_TIMETABLE] 24law2", portal_date=date.today() - timedelta(days=30),
                           processing_status="done", source_program="24law2", pdf_url_path="",
                           cleaned_text=json.dumps(upload), notification_sent_at=datetime.now(timezone.utc)))
        session.add(Notice(notice_id=902, title="BBA Semester-5 Time Table", portal_date=date.today(),
                           processing_status="done", source_program="BA-LLB(Hons)", pdf_url_path="Notice/902.pdf",
                           cleaned_text=other_program_text, notification_sent_at=datetime.now(timezone.utc)))
        session.add(_subscription("24LAW2", subjects=[{"abbr": "CONLAW", "section": "A"}]))
        session.commit()
    assert engine.schedule_reminders_for_student("24LAW2", MORNING) == 1
    (_, payload), = _jobs()
    assert payload["notification"]["title"] == "🔔 CONLAW in 15 min"


def test_new_timetable_refresh_keeps_uploaded_and_non_bba_timetables(monkeypatch):
    """has_timetable must follow the engine's rule, not the BBA-only parser."""
    import services.timetable_reminder_engine as engine
    from services.timetable_subject_resolver import refresh_all_subscribers_from_timetable
    weeks = {
        "LAW1": [{"day": "Monday", "time": "1:20 PM – 2:10 PM", "course": "CONLAW"}],   # uploaded/Law
        "BTECH1": [{"day": "Tuesday", "time": "1:45 – 2:35 PM", "course": "DSA"}],     # B.Tech slot
        "NONE1": [],
    }
    monkeypatch.setattr(engine, "student_week_classes", lambda roll: weeks.get(roll, []))
    with SessionLocal() as session:
        session.add_all([_subscription("law1", has_timetable=True), _subscription("BTECH1", has_timetable=False),
                         _subscription("NONE1", has_timetable=True)])
        session.commit()
    stats = refresh_all_subscribers_from_timetable(notice_id=1)
    assert stats["updated_has_match"] == 2 and stats["updated_no_match"] == 1
    with SessionLocal() as session:
        flags = {row.roll_number: row.has_timetable for row in session.query(PushSubscription)}
    assert flags == {"law1": True, "BTECH1": True, "NONE1": False}


def test_friend_request_push_reaches_only_the_person_asked_on_every_device(monkeypatch):
    """A real request from a paid student queues one push that the worker delivers."""
    from services import push_worker, circle_service
    import services.fcm_service as fcm
    from services.notification_policy import CIRCLE_REQUEST
    now = datetime.utcnow()
    with SessionLocal() as session:
        for roll, name in (("A1", "Asha"), ("B1", "Bilal")):
            session.add(StudentRegistry(roll_number=roll, display_name=name, program="BBA", current_semester="Semester - V",
                                        last_login_method="guest", created_via="guest", first_seen_at=now, last_seen_at=now))
        session.add(CircleMember(roll_number="A1", access_status="approved", requested_at=now))
        phone = _subscription("B1", "https://push.example/b-phone", fcm="b-token")
        laptop = _subscription("B1", "https://push.example/b-laptop")
        asha = _subscription("A1", "https://push.example/asha")
        session.add_all([phone, laptop, asha])
        session.commit()
        owners = {phone.id: "b-phone", laptop.id: "b-laptop", asha.id: "asha"}

    circle_service.send_request("A1", "B1")

    (job, payload), = _jobs()
    assert job.job_type == "push_send" and job.target_roll == "B1"
    notification = payload["notification"]
    assert notification["kind"] == CIRCLE_REQUEST and notification["deepLink"] == "/app/circle"
    assert notification["body"] == "Asha wants to add you to their Friend Circle."

    monkeypatch.setattr(push_worker.subscription_manager, "get_decrypted_subscription_info", lambda sid: {
        "id": sid, "roll_number": "B1" if owners[sid] != "asha" else "A1",
        "endpoint": f"https://push.example/{owners[sid]}", "keys": {"p256dh": "k", "auth": "a"}})
    fcm_sent, webpush_sent = [], []
    monkeypatch.setattr(fcm, "send_fcm_notification", lambda token, *a, **k: fcm_sent.append(token) or True)
    monkeypatch.setattr(push_worker, "_send_webpush", lambda sub, *a, **k: webpush_sent.append(sub["endpoint"]) or 201)
    push_worker._process_job({"id": job.id, "target_roll": "B1", "attempts": 1, "max_attempts": 3, "payload": payload})
    assert fcm_sent == ["b-token"]
    assert webpush_sent == ["https://push.example/b-laptop"]   # never Asha's own device

    circle_service.send_request("A1", "B1")                      # asking twice does not ping twice
    assert len(_jobs()) == 1
