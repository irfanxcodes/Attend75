"""A semester with no data yet has no semester dropdown on the attendance page.
The scraper must keep the semester list it already knows and still be able to
switch back to another semester."""

import logging

from requests.cookies import RequestsCookieJar

from scrapers.portal_scraper import PortalScraper

BASE_URL = "http://portal.test/sz"

WITH_DROPDOWN = (
    '<html><form><input type="hidden" name="__VIEWSTATE" value="vs"/>'
    '<select name="ddlSem"><option value="5" selected="selected">Semester V</option>'
    '<option value="6">Semester VI</option></select></form></html>'
)
WITHOUT_DROPDOWN = "<html><body>No attendance records for this semester.</body></html>"


class _Response:
    def __init__(self, text):
        self.text = text
        self.status_code = 200

    def raise_for_status(self):
        return None


class _Session:
    """Serves the semester-6 page (no dropdown) until SemesterID is set to 5."""

    def __init__(self):
        self.cookies = RequestsCookieJar()
        self.gets = []

    def get(self, url, **_kwargs):
        self.gets.append(url.rsplit("/", 1)[-1])
        semester = next((c.value for c in self.cookies if c.name == "SemesterID"), "6")
        return _Response(WITH_DROPDOWN if semester == "5" else WITHOUT_DROPDOWN)

    def post(self, *_args, **_kwargs):
        raise AssertionError("no dropdown, so no form post is possible")


def _scraper():
    scraper = PortalScraper.__new__(PortalScraper)
    scraper._logger = logging.getLogger("test.semester_list")
    scraper._cookie_manager = None
    scraper._worker_base = None
    scraper._api_gateway_base = None
    scraper.base_url = BASE_URL
    scraper.request_timeout = 5
    scraper.session = _Session()
    scraper._known_semesters = []
    return scraper


def test_page_without_dropdown_keeps_known_list_and_cookie_selection():
    scraper = _scraper()
    first = scraper._build_attendance_payload(WITH_DROPDOWN)
    assert [s["id"] for s in first["semesters"]] == ["5", "6"]

    scraper.session.cookies.set("SemesterID", "6")
    second = scraper._build_attendance_payload(WITHOUT_DROPDOWN)
    assert [s["id"] for s in second["semesters"]] == ["5", "6"]
    assert second["selected_semester"] == "6"


def test_page_without_dropdown_and_no_history_stays_empty():
    scraper = _scraper()
    payload = scraper._build_attendance_payload(WITHOUT_DROPDOWN)
    assert payload["semesters"] == []


def test_switch_back_uses_semester_cookie_when_dropdown_missing():
    scraper = _scraper()
    scraper._build_attendance_payload(WITH_DROPDOWN)  # list known from an earlier page

    html = scraper._reload_attendance_for_semester_cookie(f"{BASE_URL}/AttendanceDashboard.aspx", "5")

    assert html == WITH_DROPDOWN
    assert next(c.value for c in scraper.session.cookies if c.name == "SemesterID") == "5"


def test_cookie_switch_ignores_unknown_semester():
    scraper = _scraper()
    scraper._build_attendance_payload(WITH_DROPDOWN)
    assert scraper._reload_attendance_for_semester_cookie(f"{BASE_URL}/AttendanceDashboard.aspx", "99") is None
    assert scraper.session.gets == []


def test_zero_session_rows_do_not_count_as_attendance():
    scraper = _scraper()
    assert not scraper._has_recorded_sessions([])
    assert not scraper._has_recorded_sessions(None)
    assert not scraper._has_recorded_sessions([{"sessions": "0"}, {"sessions": ""}])
    assert scraper._has_recorded_sessions([{"sessions": "0"}, {"sessions": "12"}])
