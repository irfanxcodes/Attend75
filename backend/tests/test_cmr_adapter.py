import base64
import json
from collections import deque
from pathlib import Path

import pytest
import requests
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.padding import PKCS7

from colleges.cmr.authentication import DhondiAuthenticationResult, DhondiAuthenticator
from colleges.cmr.crypto import REQUEST_KEY, RESPONSE_KEY, decode_response_body, encode_request_payload
from colleges.cmr.parsers.attendance import parse_profile, parse_profile_identity
from colleges.cmr.parsers.calendar import parse_calendar
from colleges.cmr.parsers.exams import parse_exam_list, parse_mid_exam_detail
from colleges.cmr.parsers.feed import (
    parse_feed,
    parse_feed_document_tokens,
    parse_feed_document_url,
)
from colleges.cmr.parsers.marks import parse_marks
from colleges.cmr.scraper import CmrPortalScraper
from colleges.contracts import (
    PortalAuthenticationError,
    PortalFeatureNotSupportedError,
    PortalNetworkError,
)


FIXTURES = Path(__file__).parent / "fixtures" / "cmr"


def fixture(name):
    return FIXTURES.joinpath(name).read_text()


class FakeResponse:
    def __init__(self, text="", *, status=200, url="https://app.dhondi.ai/", headers=None):
        self.text = text
        self.status_code = status
        self.url = url
        self.headers = headers or {}

    def raise_for_status(self):
        if self.status_code >= 400:
            error = requests.HTTPError(f"status {self.status_code}")
            error.response = self
            raise error


class ScriptedSession:
    def __init__(self, *, gets=(), posts=()):
        self.headers = {}
        self.get_responses = deque(gets)
        self.post_responses = deque(posts)
        self.get_calls = []
        self.post_calls = []

    def get(self, url, **kwargs):
        self.get_calls.append((url, kwargs))
        if not self.get_responses:
            raise AssertionError(f"Unexpected GET {url}")
        return self.get_responses.popleft()

    def post(self, url, **kwargs):
        self.post_calls.append((url, kwargs))
        if not self.post_responses:
            raise AssertionError(f"Unexpected POST {url}")
        return self.post_responses.popleft()


def decrypt_request_body(body):
    wrapped = json.loads(body)
    encoded_ciphertext = bytes.fromhex(wrapped["data"]).decode("ascii")
    ciphertext = base64.b64decode(encoded_ciphertext)
    decryptor = Cipher(algorithms.AES(REQUEST_KEY), modes.ECB()).decryptor()
    padded = decryptor.update(ciphertext) + decryptor.finalize()
    unpadder = PKCS7(128).unpadder()
    plaintext = unpadder.update(padded) + unpadder.finalize()
    return json.loads(plaintext)


def encrypted_response(plaintext):
    padder = PKCS7(128).padder()
    padded = padder.update(plaintext.encode()) + padder.finalize()
    encryptor = Cipher(algorithms.AES(RESPONSE_KEY), modes.ECB()).encryptor()
    ciphertext = encryptor.update(padded) + encryptor.finalize()
    return json.dumps({"response": base64.b64encode(ciphertext).hex()})


def authentication_session(*, second_response=None):
    first_response = (
        'Please enter your password!<script>window.location.href = '
        '"https://app.dhondi.ai/session.php?ticket=test";</script>'
    )
    successful_second = (
        '<script>window.location.href = "https://app.dhondi.ai/";</script>'
    )
    return ScriptedSession(
        gets=[
            FakeResponse(fixture("entry.html"), url="https://dhondi.cmrec.ac.in/"),
            FakeResponse(
                status=302,
                url="https://app.dhondi.ai/session.php?ticket=test",
                headers={"Location": "/"},
            ),
            FakeResponse(fixture("password.html"), url="https://app.dhondi.ai/"),
            FakeResponse(fixture("dashboard.html"), url="https://app.dhondi.ai/"),
        ],
        posts=[
            FakeResponse(first_response, url="https://dhondi.cmrec.ac.in/helper.php"),
            FakeResponse(
                successful_second if second_response is None else second_response,
                url="https://app.dhondi.ai/helper.php",
            ),
        ],
    )


def test_dhondi_request_and_response_crypto_matches_wire_shape():
    body = encode_request_payload({"mobile": "9000000000", "gamaOne": "test"})

    assert set(json.loads(body)) == {"data"}
    assert decrypt_request_body(body) == {"mobile": "9000000000", "gamaOne": "test"}
    assert decode_response_body("<p>plain response</p>") == "<p>plain response</p>"
    assert decode_response_body(encrypted_response("<p>encrypted response</p>")) == "<p>encrypted response</p>"


def test_authentication_completes_both_domains_without_browser_or_automatic_redirects():
    session = authentication_session()
    authenticator = DhondiAuthenticator(
        session,
        entry_url="https://dhondi.cmrec.ac.in/",
        app_base_url="https://app.dhondi.ai/",
        timeout=(1, 2),
    )

    result = authenticator.authenticate("9000000000", "test-password")

    assert result.app_base_url == "https://app.dhondi.ai/"
    assert "Student Dashboard" in result.landing_html
    assert [call[0] for call in session.get_calls] == [
        "https://dhondi.cmrec.ac.in/",
        "https://app.dhondi.ai/session.php?ticket=test",
        "https://app.dhondi.ai/",
        "https://app.dhondi.ai/",
    ]
    assert all(call[1]["allow_redirects"] is False for call in session.get_calls)
    assert all(call[1]["allow_redirects"] is False for call in session.post_calls)

    first_url, first_call = session.post_calls[0]
    assert first_url == "https://dhondi.cmrec.ac.in/helper.php?a=institutionUserLogin"
    assert first_call["headers"]["Authorization"] == "Bearer ENTRY_BEARER_TOKEN_1234567890"
    assert decrypt_request_body(first_call["data"]) == {
        "uri": "/",
        "mobile": "9000000000",
        "gamaOne": "institutionUserLogin",
    }

    second_url, second_call = session.post_calls[1]
    assert second_url == "https://app.dhondi.ai/helper.php?a=loginRedirect"
    assert second_call["headers"]["Authorization"] == "Bearer PASSWORD_BEARER_TOKEN_1234567890"
    assert decrypt_request_body(second_call["data"]) == {
        "uri": "/",
        "mobile": "9000000000",
        "verificationCode": "",
        "password": "test-password",
        "gamaOne": "loginRedirect",
    }


def test_authentication_refuses_a_handoff_to_any_unapproved_host():
    session = ScriptedSession(
        gets=[FakeResponse(fixture("entry.html"), url="https://dhondi.cmrec.ac.in/")],
        posts=[
            FakeResponse(
                '<script>window.location.href="https://evil.example/session";</script>',
                url="https://dhondi.cmrec.ac.in/helper.php",
            )
        ],
    )
    authenticator = DhondiAuthenticator(
        session,
        entry_url="https://dhondi.cmrec.ac.in/",
        app_base_url="https://app.dhondi.ai/",
        timeout=2,
    )

    with pytest.raises(PortalNetworkError) as error:
        authenticator.authenticate("9000000000", "test-password")

    assert error.value.code == "CMR_UNSAFE_REDIRECT"
    assert len(session.get_calls) == 1


def test_authentication_maps_a_missing_password_redirect_to_incorrect_password():
    session = authentication_session(second_response="Incorrect password")
    # The failed password response means the dashboard GET must never be used.
    session.get_responses.pop()
    authenticator = DhondiAuthenticator(
        session,
        entry_url="https://dhondi.cmrec.ac.in/",
        app_base_url="https://app.dhondi.ai/",
        timeout=2,
    )

    with pytest.raises(PortalAuthenticationError) as error:
        authenticator.authenticate("9000000000", "wrong-password")

    assert error.value.code == "INCORRECT_PASSWORD"
    assert len(session.get_calls) == 3


def test_profile_parser_normalizes_subject_and_cumulative_attendance():
    parsed = parse_profile(fixture("profile.html"))

    assert parsed.student_name == "Test Student"
    assert parsed.roll_number == "24CMR0001"
    assert parsed.program == "B.Tech CSE R22 [2024-2028]"
    assert parsed.current_term == "III Year II Semester"
    assert parsed.section == "CSE-A"
    assert parsed.selected_semester == "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    assert parsed.semesters == [
        {"id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "label": "I Year I Semester"},
        {"id": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "label": "II Year I Semester"},
    ]
    assert parsed.attendance == [
        {
            "subject": "Data Structures",
            "course_abbr": "CS301",
            "attendance": "75%",
            "code": "CS301",
            "history_link": None,
            "section": "Theory",
            "type": "Theory",
            "sessions": "40",
            "attended": "30",
            "absent": 10,
        },
        {
            "subject": "Operating Systems",
            "course_abbr": "CS302",
            "attendance": "90%",
            "code": "CS302",
            "history_link": None,
            "section": "Lab",
            "type": "Lab",
            "sessions": "20",
            "attended": "18",
            "absent": 2,
        },
    ]
    assert parsed.cumulative == {
        "sessions": 60,
        "attended": 48,
        "absent": 12,
        "percentage": 80.0,
    }


def test_profile_identity_parser_handles_live_split_title_structure():
    html = """
    <div class="pageTitle pageTitleProfile">
      Example Student |
      <br>
      <span class="smallProfileHtno">24CMR0001</span>
      <span class="smallProfileHtno">DOB: Mon 1, Jan 2001</span>
      <div>Other profile content must not become part of the name</div>
    </div>
    """

    assert parse_profile_identity(html) == ("Example Student", "24CMR0001")


def test_marks_parser_normalizes_mid_and_assignment_components():
    subjects = parse_marks(fixture("semester_marks.html"))

    assert subjects[0] == {
        "code": "MA101",
        "name": "Engineering Mathematics",
        "subject_code": "MA101",
        "subject_name": "Engineering Mathematics",
        "units": None,
        "components": [
            {"name": "Mid I", "value": "18/30", "numeric_value": 18, "max_value": 30},
            {"name": "Assign. I", "value": "5", "numeric_value": 5, "max_value": None},
            {"name": "Mid II", "value": "21/30", "numeric_value": 21, "max_value": 30},
            {"name": "Assign. II", "value": "4.5", "numeric_value": 4.5, "max_value": None},
        ],
        "total": 48.5,
        "max_total": 60,
    }
    assert subjects[1]["components"][0]["numeric_value"] is None
    assert subjects[1]["components"][2]["numeric_value"] == 0
    assert subjects[1]["total"] == 5
    assert subjects[1]["max_total"] == 30


def test_mid_exam_parsers_expose_exam_choices_marks_schedule_and_evaluator():
    exams = parse_exam_list(fixture("mid_exams.html"), kind="mid")
    detail = parse_mid_exam_detail(
        fixture("mid_exam_detail.html"),
        exam_id=exams[0]["id"],
    )

    assert [exam["title"] for exam in exams] == [
        "III B.TECH I SEM R22 MID II",
        "III B.TECH I SEM R22 MID I",
    ]
    assert detail["title"] == "III B.TECH I SEM R22 MID II"
    assert detail["hall_ticket_available"] is True
    assert detail["subjects"][0] == {
        "code": "CS301",
        "name": "Data Structures",
        "subject_code": "CS301",
        "subject_name": "Data Structures",
        "components": [
            {"name": "Mid Exam", "value": "24/30", "numeric_value": 24, "max_value": 30},
            {"name": "Assignment", "value": "8/10", "numeric_value": 8, "max_value": 10},
        ],
        "total": 32,
        "max_total": 40,
        "exam_date_time": "10 October, 2026 (Saturday) 10:00 AM-11:30 AM",
        "evaluator": "Evaluator One",
        "marks_published": True,
    }
    assert detail["subjects"][1]["marks_published"] is True
    assert detail["subjects"][1]["components"][0]["numeric_value"] is None


def test_calendar_parser_normalizes_status_schedule_and_missing_fields():
    events = parse_calendar(fixture("calendar.html"))

    assert len(events) == 6  # Exact portal duplicates are removed.
    assert events[0] == {
        "date": "2027-01-04",
        "subject": "DAA",
        "subject_abbr": "DAA",
        "code": "DAA",
        "faculty": "RAMANA REDDY",
        "room": "C-304",
        "status": "Present",
        "attended": True,
        "start": "2027-01-04T09:10:00",
        "end": "2027-01-04T10:10:00",
        "start_time": "09:10",
        "end_time": "10:10",
    }
    assert events[1]["status"] == "Absent"
    assert events[1]["attended"] is False
    assert events[2]["status"] == "Scheduled"
    assert events[2]["attended"] is None
    assert events[4]["faculty"] == "Nageswar Rao"
    assert events[4]["room"] is None
    assert events[4]["status"] == "Not Available"
    assert events[5]["subject"] == "Class"
    assert events[5]["room"] == "B-202"
    assert events[5]["status"] == "Status Not Available"


def test_feed_parser_normalizes_posts_and_keeps_only_safe_attachments():
    posts = parse_feed(fixture("feed.html"))
    tokens = parse_feed_document_tokens(fixture("feed.html"))

    assert len(posts) == 3
    assert posts[0] == {
        "id": posts[0]["id"],
        "author": "Exam Cell",
        "category": "Notification",
        "time_label": "3 hours ago",
        "body": "Hall tickets are available from Monday.",
        "images": [],
        "documents": [],
        "media": [],
    }
    assert posts[1]["category"] == "Events"
    assert posts[1]["images"] == [
        {"url": "https://fdn.dhondi.ai/feedLoad/test/annual-day.jpg", "name": "Annual day.jpg"}
    ]
    assert posts[2]["documents"] == [
        {"hash": "a" * 32, "name": "Academic_Circular.pdf"}
    ]
    assert tokens == {"a" * 32: "FEED_BEARER_TOKEN"}
    assert parse_feed_document_url(
        '<a href="https://fdn.dhondi.ai/feedLoad/test/Academic_Circular.pdf"></a>'
    ) == "https://fdn.dhondi.ai/feedLoad/test/Academic_Circular.pdf"
    with pytest.raises(ValueError, match="unsafe"):
        parse_feed_document_url('<a href="https://evil.example/file.pdf"></a>')


class StubAuthenticator:
    def authenticate(self, mobile, password):
        assert mobile == "9000000000"
        assert password == "test-password"
        return DhondiAuthenticationResult(
            app_base_url="https://app.dhondi.ai/",
            landing_html=fixture("dashboard.html"),
        )


def test_scraper_login_and_semester_switch_share_normalized_attendance_contract():
    session = ScriptedSession(
        gets=[FakeResponse(fixture("profile.html"), url="https://app.dhondi.ai/profile")],
        posts=[
            FakeResponse(
                fixture("semester_attendance.html"),
                url="https://app.dhondi.ai/helper.php?a=getStudentAttendanceForBatchYearTermOnProfile",
            )
        ],
    )
    scraper = CmrPortalScraper(session=session)
    scraper._authenticator = StubAuthenticator()
    authenticated = []
    scraper.on_authenticated = lambda: authenticated.append(True)

    login = scraper.login("9000000000", "test-password")

    assert authenticated == [True]
    assert login["college_id"] == "cmr"
    assert login["student_name"] == "Test Student"
    assert login["student_roll_number"] == "24CMR0001"
    assert len(login["attendance"]) == 2
    assert login["capabilities"]["attendance_history"] is True

    previous = scraper.fetch_attendance_for_semester("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")

    assert previous["selected_semester"] == "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    assert previous["attendance"] == [
        {
            "subject": "Engineering Mathematics",
            "course_abbr": "MA101",
            "attendance": "70%",
            "code": "MA101",
            "history_link": None,
            "section": "Theory",
            "type": "Theory",
            "sessions": "50",
            "attended": "35",
            "absent": 15,
        }
    ]
    post_url, post_call = session.post_calls[0]
    assert post_url == (
        "https://app.dhondi.ai/"
        "helper.php?a=getStudentAttendanceForBatchYearTermOnProfile"
    )
    assert post_call["headers"]["Authorization"] == "Bearer ATTENDANCE_BEARER_TOKEN_1234567890"
    assert decrypt_request_body(post_call["data"]) == {
        "batchYearTerm": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "gamaOne": "getStudentAttendanceForBatchYearTermOnProfile",
    }


def test_scraper_force_refresh_bypasses_cmr_attendance_and_profile_caches():
    initial_html = fixture("profile.html")
    updated_html = initial_html.replace(
        "<td>40</td><td>30</td><td>10</td><td>75%</td>",
        "<td>40</td><td>31</td><td>9</td><td>77.5%</td>",
        1,
    )
    session = ScriptedSession(
        gets=[
            FakeResponse(initial_html, url="https://app.dhondi.ai/profile"),
            FakeResponse(updated_html, url="https://app.dhondi.ai/profile"),
        ]
    )
    scraper = CmrPortalScraper(session=session)
    scraper._authenticator = StubAuthenticator()

    login = scraper.login("9000000000", "test-password")
    cached = scraper.fetch_attendance_for_semester()
    refreshed = scraper.fetch_attendance_for_semester(force_refresh=True)

    assert login["attendance"][0]["attended"] == "30"
    assert cached["attendance"][0]["attended"] == "30"
    assert refreshed["attendance"][0]["attended"] == "31"
    assert refreshed["attendance"][0]["attendance"] == "77.5%"
    assert len(session.get_calls) == 2


def test_scraper_fetches_and_caches_latest_mid_exam_marks():
    session = ScriptedSession(
        gets=[
            FakeResponse(fixture("profile.html"), url="https://app.dhondi.ai/profile"),
            FakeResponse(fixture("mid_exams.html"), url="https://app.dhondi.ai/mid-exams/"),
            FakeResponse(
                fixture("mid_exam_detail.html"),
                url="https://app.dhondi.ai/mid-exam-applied/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            ),
        ],
    )
    scraper = CmrPortalScraper(session=session)
    scraper._authenticator = StubAuthenticator()
    scraper.login("9000000000", "test-password")

    marks = scraper.fetch_consolidated_marks("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
    cached = scraper.fetch_consolidated_marks("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")

    assert marks == cached
    assert marks["college_id"] == "cmr"
    assert marks["exam_context"]["title"] == "III B.TECH I SEM R22 MID II"
    assert marks["exam_context"]["selected_exam"] == "a" * 32
    assert [subject["subject_code"] for subject in marks["subjects"]] == ["CS301", "CS302"]
    assert marks["subjects"][0]["evaluator"] == "Evaluator One"
    assert len(session.get_calls) == 3
    assert session.post_calls == []


def test_scraper_fetches_and_caches_calendar_history_for_all_dates_and_one_day():
    session = ScriptedSession(
        gets=[
            FakeResponse(fixture("profile.html"), url="https://app.dhondi.ai/profile"),
            FakeResponse(fixture("calendar.html"), url="https://app.dhondi.ai/calendar"),
        ],
    )
    scraper = CmrPortalScraper(session=session)
    scraper._authenticator = StubAuthenticator()
    scraper.login("9000000000", "test-password")

    history = scraper.fetch_subject_attendance_history()
    one_day = scraper.fetch_subject_attendance_history(date="2027-01-04")
    empty_day = scraper.fetch_subject_attendance_history(date="2027-01-03")

    assert history["college_id"] == "cmr"
    assert history["range_start"] == "2027-01-04"
    assert history["range_end"] == "2027-01-08"
    assert history["total_events"] == 6
    assert [entry["status"] for entry in one_day["entries"]] == ["Present", "Absent"]
    assert empty_day["entries"] == []
    assert [call[0] for call in session.get_calls] == [
        "https://app.dhondi.ai/profile",
        "https://app.dhondi.ai/calendar",
    ]


def test_scraper_fetches_caches_feed_and_resolves_listed_document():
    document_response = encrypted_response(
        '<a href="https://fdn.dhondi.ai/feedLoad/test/Academic_Circular.pdf"></a>'
    )
    session = ScriptedSession(
        gets=[
            FakeResponse(fixture("profile.html"), url="https://app.dhondi.ai/profile"),
            FakeResponse(fixture("feed.html"), url="https://app.dhondi.ai/feed"),
        ],
        posts=[FakeResponse(document_response, url="https://app.dhondi.ai/helper.php")],
    )
    scraper = CmrPortalScraper(session=session)
    scraper._authenticator = StubAuthenticator()
    scraper.login("9000000000", "test-password")

    feed = scraper.fetch_feed()
    cached = scraper.fetch_feed()
    document = scraper.fetch_feed_document("a" * 32)

    assert feed == cached
    assert feed["total"] == 3
    assert feed["categories"] == ["Circular", "Events", "Notification"]
    assert document["url"] == "https://fdn.dhondi.ai/feedLoad/test/Academic_Circular.pdf"
    assert [call[0] for call in session.get_calls] == [
        "https://app.dhondi.ai/profile",
        "https://app.dhondi.ai/feed",
    ]
    post_url, post_call = session.post_calls[0]
    assert post_url == "https://app.dhondi.ai/helper.php"
    assert post_call["headers"]["Authorization"] == "Bearer FEED_BEARER_TOKEN"
    assert decrypt_request_body(post_call["data"]) == {
        "hash": "a" * 32,
        "gamaOne": "downloadFeedPostDocument",
    }


def test_scraper_rejects_invalid_mobile_unknown_semester_and_unsupported_features():
    scraper = CmrPortalScraper(session=ScriptedSession())
    with pytest.raises(PortalAuthenticationError, match="registered mobile") as login_error:
        scraper.login("not-a-mobile", "password")
    assert login_error.value.code == "INVALID_USERNAME"

    session = ScriptedSession(
        gets=[FakeResponse(fixture("profile.html"), url="https://app.dhondi.ai/profile")]
    )
    scraper = CmrPortalScraper(session=session)
    scraper._authenticator = StubAuthenticator()
    scraper.login("9000000000", "test-password")

    with pytest.raises(PortalNetworkError) as semester_error:
        scraper.fetch_attendance_for_semester("not-a-real-semester")
    assert semester_error.value.code == "SEMESTER_SWITCH_MISMATCH"

    with pytest.raises(PortalFeatureNotSupportedError):
        scraper.fetch_faculty_contacts()


def test_cmr_adapter_has_no_dependency_on_icfai_implementation():
    cmr_root = Path(__file__).parents[1] / "colleges" / "cmr"
    sources = "\n".join(path.read_text() for path in cmr_root.rglob("*.py"))

    assert "colleges.icfai" not in sources
    assert "scrapers.portal_scraper" not in sources
