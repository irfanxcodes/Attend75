"""
An expired ICFAI portal session answers with a short "Object moved to
%2fsz%2fLogin.aspx" page (the proxy doesn't follow the redirect). Attendance
must treat it as an expired session, so the portal login is renewed, and never
as a page with no attendance rows (the app showed 0%).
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
    def __init__(self):
        self.cookies = RequestsCookieJar()
        self.headers = {}

    def get(self, *_args, **_kwargs):
        return _Response(OBJECT_MOVED)

    def post(self, *_args, **_kwargs):
        return _Response(OBJECT_MOVED)


def _scraper():
    scraper = PortalScraper.__new__(PortalScraper)
    scraper._logger = logging.getLogger("test.login_redirect")
    scraper._cookie_manager = None
    scraper._worker_base = None
    scraper._api_gateway_base = None
    scraper.base_url = BASE_URL
    scraper.request_timeout = 5
    scraper.session = _ExpiredSession()
    scraper._known_semesters = []
    scraper._attendance_cache = {}
    scraper._attendance_cache_ttl_seconds = 20
    return scraper


@pytest.mark.parametrize("semester_id", [None, "12"])
def test_attendance_on_login_redirect_is_an_expired_session(semester_id):
    with pytest.raises(PortalAuthenticationError) as raised:
        _scraper().fetch_attendance_for_semester(semester_id=semester_id, force_refresh=True)
    assert raised.value.code == "SESSION_EXPIRED"


def test_login_redirect_body_is_recognised_as_login_page():
    scraper = _scraper()
    assert scraper._looks_like_login_page(OBJECT_MOVED)
    assert scraper._looks_like_login_page(OBJECT_MOVED.replace("Login.aspx", "login.aspx"))
    # A real page that merely links to the login page is not a redirect
    assert not scraper._looks_like_login_page('<html><body><a href="Login.aspx">Log out</a></body></html>')
    assert not scraper._looks_like_login_page("<html><title>Object moved</title><a href='Index.aspx'>here</a></html>")
