import logging
import time

import pytest
from requests.cookies import RequestsCookieJar

from scrapers.portal_scraper import PortalNetworkError, PortalScraper

BASE_URL = "http://portal.test/sz"
INDEX_HTML = (
    '<html><form><input type="hidden" name="__VIEWSTATE" value="vs"/>'
    '<select name="ddlClassof" id="ddlClassof">'
    '<option value="P1" selected="selected">2023</option><option value="P2">2024</option>'
    "</select></form></html>"
)


class _Response:
    def __init__(self, text="<html></html>"):
        self.text = text
        self.status_code = 200

    def raise_for_status(self):
        return None


class _Session:
    def __init__(self, log):
        self.cookies = RequestsCookieJar()
        self.log = log

    def get(self, url, **_kwargs):
        self.log.append(("GET", url.rsplit("/", 1)[-1]))
        return _Response(INDEX_HTML if url.endswith("Index.aspx") else "<html></html>")

    def post(self, url, data=None, **_kwargs):
        self.log.append(("POST", url.rsplit("/", 1)[-1], dict(data or {})))
        return _Response()


def _scraper(log=None):
    scraper = PortalScraper.__new__(PortalScraper)
    scraper._logger = logging.getLogger("test.portal_scraper")
    scraper._cookie_manager = None
    scraper._worker_base = None
    scraper._api_gateway_base = None
    scraper.base_url = BASE_URL
    scraper.request_timeout = 5
    scraper.session = _Session(log if log is not None else [])
    scraper._attendance_cache, scraper._attendance_cache_ttl_seconds = {}, 20.0
    scraper._marks_cache, scraper._marks_cache_ttl_seconds = {}, 45.0
    scraper._faculty_cache, scraper._faculty_cache_ttl_seconds = {}, 60.0
    scraper._history_cache, scraper._history_cache_ttl_seconds = {}, 600.0
    return scraper


# ── _ensure_program ─────────────────────────────────────────────────────────

def test_ensure_program_posts_switch_without_refetching_index():
    log = []
    scraper = _scraper(log)
    scraper.session.cookies.set("ClassofID", "P1")

    scraper._ensure_program("P2")

    assert [entry[:2] for entry in log] == [("GET", "Index.aspx"), ("POST", "Index.aspx"), ("GET", "AttendanceDashboard.aspx")]
    assert log[1][2]["ddlClassof"] == "P2"
    assert log[1][2]["__EVENTTARGET"] == "ddlClassof"


@pytest.mark.parametrize("program_id,cookie", [(None, "P1"), ("", "P1"), ("P2", "P2"), (" P2 ", "P2")])
def test_ensure_program_is_noop_when_unset_or_already_active(program_id, cookie):
    log = []
    scraper = _scraper(log)
    scraper.session.cookies.set("ClassofID", cookie)

    scraper._ensure_program(program_id)

    assert log == []


# ── marks / faculty ─────────────────────────────────────────────────────────

def _stub_marks(scraper, log):
    scraper._load_consolidated_marks_page = lambda: (log.append("load-marks") or "<html></html>", BASE_URL + "/marks")
    scraper._switch_semester_on_page = lambda *_args: None
    scraper._looks_like_login_page = lambda _html: False
    scraper._extract_semesters = lambda _html, *_args: ([{"id": "10", "label": "Semester - V"}], "10")
    scraper._parse_consolidated_marks_subjects = lambda _html: []


def _stub_faculty(scraper):
    scraper._switch_semester_on_page = lambda *_args: None
    scraper._looks_like_login_page = lambda _html: False
    scraper._extract_semesters = lambda _html, *_args: ([{"id": "10", "label": "Semester - V"}], "10")
    scraper._parse_faculty_contacts = lambda _html: []


def test_marks_switch_program_first_and_cache_per_program():
    log = []
    scraper = _scraper(log)
    scraper._switch_program = lambda html, url, program_id: log.append(("switch", url.rsplit("/", 1)[-1], program_id))
    _stub_marks(scraper, log)

    scraper.fetch_consolidated_marks(semester_id="10", program_id="P2")

    assert log == [("switch", "AttendanceDashboard.aspx", "P2"), "load-marks"]
    assert scraper._semester_cache_key("10", "P2") in scraper._marks_cache
    assert scraper._semester_cache_key("10") not in scraper._marks_cache


def test_marks_without_program_is_unchanged():
    log = []
    scraper = _scraper(log)
    scraper._switch_program = lambda *_args: pytest.fail("program switch without program_id")
    _stub_marks(scraper, log)

    scraper.fetch_consolidated_marks(semester_id="10")

    assert log == ["load-marks"]
    assert scraper._semester_cache_key("10") in scraper._marks_cache


def test_faculty_switch_program_first_and_cache_per_program():
    log = []
    scraper = _scraper(log)
    scraper._switch_program = lambda html, url, program_id: log.append(("switch", program_id))
    _stub_faculty(scraper)

    scraper.fetch_faculty_contacts(semester_id="10", program_id="P2")
    scraper.fetch_faculty_contacts(semester_id="10")

    assert log == [("switch", "P2"), ("GET", "CommonS.aspx?qs=mf"), ("GET", "CommonS.aspx?qs=mf")]
    assert {scraper._semester_cache_key("10", "P2"), scraper._semester_cache_key("10")} <= set(scraper._faculty_cache)


# ── history cache ───────────────────────────────────────────────────────────

ATTENDANCE_ITEMS = [
    {"code": "FM101", "subject": "Financial Management", "course_abbr": "FM", "history_link": "swatt.aspx?Code=FM101"},
    {"code": "QB102", "subject": "Quantitative Business", "course_abbr": "QBM", "history_link": "swatt.aspx?Code=QB102"},
]


def _history_scraper(fail_codes):
    """Scraper whose attendance comes from a stub and whose history pages fail for codes in fail_codes."""
    scraper = _scraper()
    scraper.session.cookies.set("ClassofID", "P2")
    attendance_calls = []
    scraped = []

    def fake_attendance(semester_id=None, program_id=None, force_refresh=False):
        attendance_calls.append((semester_id, program_id))
        return {"selected_semester": "10", "attendance": ATTENDANCE_ITEMS}

    def fake_history_page(history_link, subject, subject_abbr, code):
        scraped.append(code)
        if code in fail_codes:
            raise PortalNetworkError("timed out", code="HISTORY_FETCH_TIMEOUT", stage="HISTORY_FETCH")
        return [{"date": "2026-07-01", "attended": True, "subject": subject, "subject_abbr": subject_abbr, "code": code}]

    scraper.fetch_attendance_for_semester = fake_attendance
    scraper._scrape_subject_history_page = fake_history_page
    return scraper, attendance_calls, scraped


def test_history_with_failed_subject_is_not_cached_then_cached_per_program():
    fail_codes = {"QB102"}
    scraper, attendance_calls, scraped = _history_scraper(fail_codes)

    partial = scraper.fetch_subject_attendance_history(semester_id="10", program_id="P2")
    assert [entry["code"] for entry in partial["history_by_date"]["2026-07-01"]] == ["FM101"]
    assert scraper._history_cache == {}
    assert attendance_calls == [("10", "P2")]

    fail_codes.clear()
    full = scraper.fetch_subject_attendance_history(semester_id="10", program_id="P2")
    assert len(full["history_by_date"]["2026-07-01"]) == 2
    assert set(scraper._history_cache) == {scraper._semester_cache_key("10", "P2")}

    scraped.clear()
    by_date = scraper.fetch_subject_attendance_history(semester_id="10", date="2026-07-01", program_id="P2")
    assert scraped == []  # served from cache
    assert len(by_date["entries"]) == 2


def test_history_cache_expires_and_requires_abbreviations():
    scraper, _attendance_calls, scraped = _history_scraper(set())
    key = scraper._semester_cache_key("10", "P2")

    scraper._history_cache[key] = (time.time() - 1, {"2026-06-30": [{"subject_abbr": "OLD"}]})
    scraper.fetch_subject_attendance_history(semester_id="10", program_id="P2")
    assert scraped == ["FM101", "QB102"]

    scraped.clear()
    scraper._history_cache[key] = (time.time() + 600, {"2026-06-30": [{"subject_abbr": ""}]})
    scraper.fetch_subject_attendance_history(semester_id="10", program_id="P2")
    assert scraped == ["FM101", "QB102"]
    assert scraper._history_cache_has_abbreviations(scraper._read_cache(scraper._history_cache, key, 600))


def test_scrape_all_subject_history_keeps_its_return_type():
    scraper, _attendance_calls, _scraped = _history_scraper({"QB102"})

    history = scraper._scrape_all_subject_history(ATTENDANCE_ITEMS)
    history_with_failures, failed = scraper._scrape_all_subject_history_with_failures(ATTENDANCE_ITEMS)

    assert isinstance(history, dict) and list(history) == ["2026-07-01"]
    assert history_with_failures == history
    assert failed == ["QB102"]


# ── forced attendance refresh ──────────────────────────────────────────────

def _attendance_scraper():
    scraper = _scraper()
    scraper._contains_attendance_cards = lambda _html: True
    scraper._contains_attendance_table = lambda _html: False
    scraper._switch_program = lambda *_args: None
    scraper._switch_semester = lambda *_args: None
    scraper._looks_like_login_page = lambda _html: False
    scraper._build_attendance_payload = lambda _html: {"attendance": [], "semesters": [], "selected_semester": "10"}
    scraper._safe_fetch_courses_map = lambda _semester: {}
    scraper._safe_fetch_courses_name_map = lambda _semester: {}
    return scraper


def test_forced_attendance_refresh_drops_only_matching_history():
    scraper = _attendance_scraper()
    future = time.time() + 600
    keys = [scraper._semester_cache_key("10", "P2"), scraper._semester_cache_key("8", "P2"), scraper._semester_cache_key("10")]
    scraper._history_cache = {key: (future, {"2026-07-01": [{"subject_abbr": "FM"}]}) for key in keys}

    scraper.fetch_attendance_for_semester(semester_id="10", program_id="P2")
    assert set(scraper._history_cache) == set(keys)

    scraper.fetch_attendance_for_semester(semester_id="10", program_id="P2", force_refresh=True)
    assert set(scraper._history_cache) == set(keys[1:])
    # Attendance is cached only under the program-aware key (no bare "10" entry)
    assert set(scraper._attendance_cache) == {scraper._semester_cache_key("10", "P2")}
