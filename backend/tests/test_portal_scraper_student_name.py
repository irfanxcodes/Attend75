import pytest
from requests.cookies import RequestsCookieJar

from scrapers.portal_scraper import PortalScraper, _student_name_from_cookie

ROLL = "24FMUCHH000001"


def _scraper(cookies: dict[str, str]) -> PortalScraper:
    scraper = PortalScraper(base_url="http://portal.test/sz")
    jar = RequestsCookieJar()
    for name, value in cookies.items():
        jar.set(name, value)
    scraper.session.cookies = jar
    # Keep the test away from the cookie database.
    scraper._save_cookies_to_db = lambda _roll: None
    return scraper


def _login_result(scraper: PortalScraper, extracted_name: str | None) -> dict:
    # attendance_response=None is the "post-login navigation timed out" path,
    # which needs no portal HTML.
    navigation = {"attendance_response": None, "student_name": extracted_name, "student_photo_url": None}
    return scraper._build_login_result(navigation, True, True, ROLL, "http://portal.test/sz/Login.aspx")


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("TEST+STUDENT", "TEST STUDENT"),
        ("Test%20Student", "Test Student"),
        ("  TEST++STUDENT ", "TEST STUDENT"),
        ("", None),
        (ROLL, None),
        (ROLL.lower(), None),
    ],
)
def test_student_name_from_cookie(raw, expected):
    assert _student_name_from_cookie(raw, ROLL) == expected


def test_page_name_wins_over_cookie():
    result = _login_result(_scraper({"Name": "COOKIE+NAME"}), "PAGE NAME")
    assert result["student_name"] == "PAGE NAME"


def test_cookie_name_used_when_page_name_missing():
    result = _login_result(_scraper({"Name": "TEST+STUDENT"}), None)
    assert result["student_name"] == "TEST STUDENT"


def test_roll_number_is_last_resort():
    result = _login_result(_scraper({}), None)
    assert result["student_name"] == ROLL
