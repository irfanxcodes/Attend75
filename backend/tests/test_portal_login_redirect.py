"""
An expired ICFAI portal session, as the live portal answers it:
- AttendanceDashboard.aspx: 200 with an empty shell (no cards, no semesters),
- CommonS.aspx?qs=ap: a short "Object moved to %2fsz%2fLogin.aspx" page that
  the proxy doesn't follow.
Attendance must treat this as an expired session, so the portal login is
renewed, and never as a page with no attendance rows (the app showed 0%).
"""
import logging

import pytest
from requests.cookies import RequestsCookieJar

from colleges.contracts import PortalAuthenticationError
from scrapers.portal_scraper import PortalScraper

BASE_URL = "http://portal.test/sz"
OBJECT_MOVED = (
    '<html><head><title>Object moved</title></head><body>\r\n'
    '<h2>Object moved to <a href="%2fsz%2fLogin.aspx">here</a>.</h2>\r\n</body></html>'
)


# What the new dashboard serves when the session is gone: the page frame,
# an empty semester dropdown, no attendance cards.
EMPTY_DASHBOARD = (
    '<html><head><title>Attendance Dashboard</title></head><body>'
    '<form action="AttendanceDashboard.aspx"><input type="hidden" name="__VIEWSTATE" value="vs"/>'
    '<select name="ddlSem"></select></form></body></html>'
)


class _Response:
    def __init__(self, text, status_code=302):
        self.text = text
        self.status_code = status_code
        self.headers = {"Location": "/sz/Login.aspx"}
        self.history = []
        self.url = f"{BASE_URL}/AttendanceDashboard.aspx"

    def raise_for_status(self):
        return None


class _ExpiredSession:
    def __init__(self, dashboard_redirects=False):
        self.cookies = RequestsCookieJar()
        self.headers = {}
        self.dashboard_redirects = dashboard_redirects

    def get(self, url, *_args, **_kwargs):
        if "AttendanceDashboard" in url and not self.dashboard_redirects:
            return _Response(EMPTY_DASHBOARD, status_code=200)
        return _Response(OBJECT_MOVED)

    def post(self, *_args, **_kwargs):
        return _Response(OBJECT_MOVED)


def _scraper(dashboard_redirects=False):
    scraper = PortalScraper.__new__(PortalScraper)
    scraper._logger = logging.getLogger("test.login_redirect")
    scraper._cookie_manager = None
    scraper._worker_base = None
    scraper._api_gateway_base = None
    scraper.base_url = BASE_URL
    scraper.request_timeout = 5
    scraper.session = _ExpiredSession(dashboard_redirects)
    scraper._known_semesters = []
    scraper._attendance_cache = {}
    scraper._attendance_cache_ttl_seconds = 20
    return scraper


@pytest.mark.parametrize("dashboard_redirects", [False, True])
@pytest.mark.parametrize("semester_id", [None, "12"])
def test_expired_portal_session_raises_instead_of_empty_attendance(semester_id, dashboard_redirects):
    with pytest.raises(PortalAuthenticationError) as raised:
        _scraper(dashboard_redirects).fetch_attendance_for_semester(semester_id=semester_id, force_refresh=True)
    assert raised.value.code == "SESSION_EXPIRED"


def test_login_redirect_body_is_recognised_as_login_page():
    scraper = _scraper()
    assert scraper._looks_like_login_page(OBJECT_MOVED)
    assert scraper._looks_like_login_page(OBJECT_MOVED.replace("Login.aspx", "login.aspx"))
    # A real page that merely links to the login page is not a redirect
    assert not scraper._looks_like_login_page('<html><body><a href="Login.aspx">Log out</a></body></html>')
    assert not scraper._looks_like_login_page("<html><title>Object moved</title><a href='Index.aspx'>here</a></html>")
