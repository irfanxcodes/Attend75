"""
Notices must match the student's semester.

Covers:
- semester detection from portal titles ("BBA S1(2030)", "Sem-1")
- the feed shows only the student's own portal notice list
- the fallback feed (portal list unreadable) drops other semesters and uploads
- notice detail access for other students' uploads and other programs
- login falls back to the previous semester when the newest has no attendance
"""
import threading
import time
from datetime import date, datetime
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from services.notice_classifier import detect_target_semesters, title_semester_numbers


# ── Semester detection ──────────────────────────────────────────────────────

@pytest.mark.parametrize("title,expected", [
    ("BBA S1(2030) ET Exam seating arrangement_07-12-26_ICA_M", "Semester I"),
    ("BBA S5(2028) ET Exam seating arrangement_27-11-26_OM_M", "Semester V"),
    ("Revised ExTT -ET for BBA 2030 Sem-1", "Semester I"),
    ("BBA Semester-1 Eligibility List-3 for Endterm exams", "Semester I"),
    ("Semester-1, Semester-3, Semester-5 and Semester-7 Time Table",
     "Semester I,Semester III,Semester V,Semester VII"),
    ("Night-Canteen timings have been extended", None),
    ("Fee for Semester 2026 batch", None),
    ("Notice for 2nd and 4th Sem students", "Semester II,Semester IV"),
])
def test_detect_target_semesters(title, expected):
    assert detect_target_semesters(title, "") == expected


def test_title_semester_numbers():
    assert title_semester_numbers("BBA S5(2028) ET Exam") == {5}
    assert title_semester_numbers("Night canteen timings") == set()


# ── Database fixture ────────────────────────────────────────────────────────

@pytest.fixture
def db(monkeypatch, tmp_path):
    from db.base import Base
    from db.models.notice import Notice
    from db.models.user_notice import UserNotice
    from db.models.student_registry import StudentRegistry
    from db.models.push_subscription import PushSubscription
    from db.models.notice_baseline import NoticeBaseline

    engine = create_engine(f"sqlite:///{tmp_path / 'notices.db'}",
                           connect_args={"check_same_thread": False})
    for model in (Notice, UserNotice, StudentRegistry, PushSubscription, NoticeBaseline):
        model.__table__.create(engine, checkfirst=True)
    Session = sessionmaker(bind=engine)

    import services.notice_service as notice_service
    import services.notice_dispatcher as notice_dispatcher
    import services.notice_scheduler as notice_scheduler
    import db.session as db_session
    for module in (notice_service, notice_dispatcher, notice_scheduler, db_session):
        monkeypatch.setattr(module, "SessionLocal", Session)
    return Session


BBA = "Bachelor of Business Administration"


def _notice(nid, title, program=BBA, target=None, status="done"):
    from db.models.notice import Notice
    return Notice(notice_id=nid, title=title, portal_date=date(2026, 11, 20),
                  processing_status=status, source_program=program,
                  target_semesters=target, pdf_url_path=f"Notice/{nid}.pdf",
                  cleaned_text="Notice text")


def _student(roll, semester, program=BBA, subscribed=True):
    from db.models.student_registry import StudentRegistry
    from db.models.push_subscription import PushSubscription
    rows = [StudentRegistry(roll_number=roll, program=program, current_semester=semester,
                            last_login_method="guest", created_via="guest",
                            first_seen_at=datetime.utcnow(), last_seen_at=datetime.utcnow())]
    if subscribed:
        rows.append(PushSubscription(roll_number=roll, endpoint=f"https://push/{roll}",
                                     p256dh_key="k", auth_key="a", consent_at=datetime.utcnow()))
    return rows


# ── Feed ────────────────────────────────────────────────────────────────────

def _record(roll="S5", label="Semester - V", portal_ids=None, checked_at=None):
    return SimpleNamespace(
        roll_number=roll, program_full=BBA, program_sn="BBA",
        selected_semester_label=label, scraper=SimpleNamespace(),
        scraper_lock=threading.RLock(),
        portal_notice_ids=portal_ids,
        portal_notices_checked_at=checked_at if checked_at is not None else (time.time() if portal_ids else 0.0),
        portal_notices_retry_after=0.0,
    )


def _seed_feed(db):
    with db() as s:
        s.add_all([
            _notice(1, "BBA S1(2030) ET Exam seating arrangement_FDA"),
            _notice(2, "BBA S5(2028) ET Exam seating arrangement_OM"),
            _notice(3, "Night-Canteen timings have been extended"),
            _notice(4, "Revised ExTT -ET for BBA 2030 Sem-1"),
            _notice(5, "[STUDENT_TIMETABLE] 24stuchh010735", program="24stuchh010735"),
            _notice(6, "BCA Sem-5 project viva", program="BCA"),
            _notice(7, "Registration of VI Semester Fee", target="Semester V,Semester VI"),
        ])
        s.commit()


def _feed(monkeypatch, record):
    import services.notice_service as notice_service
    monkeypatch.setattr(notice_service.session_store, "get", lambda token: record)
    monkeypatch.setattr(notice_service, "get_student_program", lambda roll: BBA)
    return notice_service.fetch_notices_for_user("tok", limit=50)


def test_feed_shows_only_the_students_portal_list(db, monkeypatch):
    _seed_feed(db)
    record = _record(portal_ids={2, 3, 7})
    ids = sorted(n["noticeId"] for n in _feed(monkeypatch, record)["notices"])
    assert ids == [2, 3, 7]


def test_bookmark_cannot_restore_notice_outside_portal_list(db, monkeypatch):
    from db.models.user_notice import UserNotice
    _seed_feed(db)
    with db() as s:
        s.add(UserNotice(user_id="S5", notice_id=3, bookmarked=True, created_at=datetime.utcnow()))
        s.commit()
    ids = sorted(n["noticeId"] for n in _feed(monkeypatch, _record(portal_ids={2}))["notices"])
    assert ids == [2]


def test_feed_fails_closed_when_portal_list_is_unavailable(db, monkeypatch):
    import services.notice_scraper as notice_scraper
    import services.auth_service as auth_service
    _seed_feed(db)
    monkeypatch.setattr(notice_scraper, "scrape_notice_list", lambda scraper: [])
    monkeypatch.setattr(auth_service, "_try_refresh_portal_session", lambda record: False)
    record = _record(portal_ids=None)
    ids = sorted(n["noticeId"] for n in _feed(monkeypatch, record)["notices"])
    # The portal list is authoritative; do not guess visibility from titles.
    assert ids == []
    assert record.portal_notices_retry_after > time.time()


def test_feed_reads_portal_list_and_queues_new_notices(db, monkeypatch):
    import services.notice_scraper as notice_scraper
    import services.notice_service as notice_service
    _seed_feed(db)
    portal = [{"notice_id": 2}, {"notice_id": 3}, {"notice_id": 99, "title": "New"}]
    monkeypatch.setattr(notice_scraper, "scrape_notice_list", lambda scraper: portal)
    queued = []
    monkeypatch.setattr(notice_service, "_queue_discovered_notices",
                        lambda record, notices: queued.append([n["notice_id"] for n in notices]))
    record = _record(portal_ids=None)
    ids = sorted(n["noticeId"] for n in _feed(monkeypatch, record)["notices"])
    assert ids == [2, 3]
    assert record.portal_notice_ids == {2, 3, 99}
    assert queued == [[2, 3, 99]]


def test_stale_list_is_refreshed_and_empty_read_keeps_old_list(db, monkeypatch):
    import services.notice_scraper as notice_scraper
    import services.auth_service as auth_service
    import services.notice_service as notice_service
    monkeypatch.setattr(auth_service, "_try_refresh_portal_session", lambda record: False)
    monkeypatch.setattr(notice_scraper, "scrape_notice_list", lambda scraper: [])
    record = _record(portal_ids={2}, checked_at=time.time() - 10_000)
    assert notice_service.refresh_portal_notice_list(record) is True
    assert record.portal_notice_ids == {2}


def test_new_notice_filter_skips_known_ids(db):
    from services.notice_scheduler import _filter_new_notices
    _seed_feed(db)
    assert [n["notice_id"] for n in _filter_new_notices([{"notice_id": 2}, {"notice_id": 99}])] == [99]


# ── Detail access ───────────────────────────────────────────────────────────

def test_can_view_notice(monkeypatch):
    import services.notice_service as notice_service
    monkeypatch.setattr(notice_service, "get_student_program", lambda roll: BBA)
    record = _record(roll="24FMUCHH000001", portal_ids={10})
    upload_other = SimpleNamespace(notice_id=1, title="[STUDENT_TIMETABLE] 24stuchh010735",
                                   source_program="24stuchh010735")
    upload_own = SimpleNamespace(notice_id=2, title="[STUDENT_TIMETABLE] 24fmuchh000001",
                                 source_program="24fmuchh000001")
    other_program = SimpleNamespace(notice_id=3, title="BCA notice", source_program="BCA")
    other_program_listed = SimpleNamespace(notice_id=10, title="Shared", source_program="BCA")
    same_program = SimpleNamespace(notice_id=4, title="BBA notice", source_program=BBA)
    assert not notice_service.can_view_notice(record, upload_other)
    assert notice_service.can_view_notice(record, upload_own)
    assert not notice_service.can_view_notice(record, other_program)
    assert notice_service.can_view_notice(record, other_program_listed)
    # Once the student's portal list is known, same-program notices that are
    # absent from that list are still outside the student's semester scope.
    assert not notice_service.can_view_notice(record, same_program)

    fallback_record = _record(roll="24FMUCHH000001", label="Semester - V", portal_ids=None)
    same_semester = SimpleNamespace(notice_id=11, title="BBA Semester-5 timetable",
                                    source_program=BBA, target_semesters=None)
    other_semester = SimpleNamespace(notice_id=12, title="BBA Semester-1 timetable",
                                     source_program=BBA, target_semesters=None)
    assert not notice_service.can_view_notice(fallback_record, same_semester)
    assert not notice_service.can_view_notice(fallback_record, other_semester)


# ── Login semester fallback ─────────────────────────────────────────────────

SEMESTERS = [
    {"id": "9", "label": "SIP"},
    {"id": "10", "label": "Semester - V"},
    {"id": "11", "label": "Semester - VI"},
]


def _scraper(attendance_by_sem):
    from scrapers.portal_scraper import PortalScraper
    scraper = PortalScraper.__new__(PortalScraper)
    import logging
    scraper._logger = logging.getLogger("test")
    scraper._build_url = lambda path: f"https://portal.example/sz/{path}"
    switched = []
    scraper._switch_semester = lambda html, url, sem_id: switched.append(sem_id) or f"html-{sem_id}"
    scraper._build_attendance_payload = lambda html: {
        "attendance": attendance_by_sem.get(html.split("-")[1], []),
        "selected_semester": html.split("-")[1],
    }
    return scraper, switched


def test_login_uses_previous_semester_when_newest_is_empty():
    scraper, switched = _scraper({"10": [{"code": "SHGM417", "sessions": "12"}]})
    out = scraper._prefer_previous_semester_with_attendance(
        {"attendance": [], "selected_semester": "11"}, "html-11", SEMESTERS, "11")
    assert out["selected_semester"] == "10"
    assert switched == ["10"]  # Semester - V, not SIP


def test_login_keeps_newest_when_previous_is_also_empty():
    scraper, _ = _scraper({})
    newest = {"attendance": [], "selected_semester": "11"}
    assert scraper._prefer_previous_semester_with_attendance(newest, "html-11", SEMESTERS, "11") is newest


# ── One-time fresh start ────────────────────────────────────────────────────
def test_fresh_start_keeps_newest_five_then_allows_new_notices(db):
    import services.notice_service as notice_service
    record = _record(roll="S5")
    first = [{"notice_id": i} for i in range(1, 21)]
    kept = notice_service.remember_portal_notice_list(record, first)
    assert sorted(n["notice_id"] for n in kept) == [16, 17, 18, 19, 20]
    assert record.portal_notice_ids == {16, 17, 18, 19, 20}
    # Later reads: old notices stay out, new ones are added with no limit.
    later = first + [{"notice_id": i} for i in range(21, 31)]
    kept = notice_service.remember_portal_notice_list(record, later)
    assert sorted(n["notice_id"] for n in kept) == list(range(16, 31))


def test_fresh_start_is_per_student(db):
    import services.notice_service as notice_service
    sem5 = [{"notice_id": i} for i in (2, 4, 6, 8, 10, 12, 14)]
    sem1 = [{"notice_id": i} for i in (1, 3, 5, 7, 9, 11, 13)]
    a = notice_service.remember_portal_notice_list(_record(roll="A"), sem5)
    b = notice_service.remember_portal_notice_list(_record(roll="B"), sem1)
    assert sorted(n["notice_id"] for n in a) == [6, 8, 10, 12, 14]
    assert sorted(n["notice_id"] for n in b) == [5, 7, 9, 11, 13]


def test_fresh_start_with_fewer_than_five_keeps_all(db):
    import services.notice_service as notice_service
    kept = notice_service.remember_portal_notice_list(_record(roll="C"), [{"notice_id": 3}, {"notice_id": 9}])
    assert sorted(n["notice_id"] for n in kept) == [3, 9]
