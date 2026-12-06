from __future__ import annotations

import builtins
from types import SimpleNamespace

from scrapers.portal_scraper import PortalScraper
from services import captcha_solver


class FakeResponse:
    def __init__(self, text=""):
        self.text = text

    def raise_for_status(self):
        return None


class RecordingSession:
    def __init__(self):
        self.urls = []

    def get(self, url, **_kwargs):
        self.urls.append(url)
        return FakeResponse("ok")


def test_post_login_navigation_does_not_fetch_unused_marks():
    scraper = PortalScraper.__new__(PortalScraper)
    scraper.session = RecordingSession()
    scraper._logger = SimpleNamespace(info=lambda *_a, **_k: None, warning=lambda *_a, **_k: None)
    scraper._build_url = lambda path: f"https://portal.example/{path}"
    scraper._decode_response_if_needed = lambda text: text
    scraper._extract_student_name = lambda _html: "Student"
    scraper._extract_student_photo = lambda _html: None
    scraper._extract_programs = lambda _html: ([], None)
    scraper._contains_attendance_cards = lambda _html: True

    result = scraper._run_post_login_navigation("https://portal.example/login.aspx")

    assert scraper.session.urls == [
        "https://portal.example/Index.aspx",
        "https://portal.example/SDB.aspx",
        "https://portal.example/AttendanceDashboard.aspx",
    ]
    assert result["attendance_response"] is not None
    assert "marks_response" not in result


def test_valid_ddddocr_result_skips_tesseract(monkeypatch):
    class ValidOcr:
        def classification(self, _image):
            return "a1b2c"

    monkeypatch.setattr(captcha_solver, "_get_dddd_ocr", lambda: ValidOcr())
    original_import = builtins.__import__

    def guarded_import(name, *args, **kwargs):
        if name == "pytesseract" or name == "numpy" or name.startswith("PIL"):
            raise AssertionError("Tesseract fallback should not load on a valid ddddocr result")
        return original_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", guarded_import)

    assert captcha_solver.extract_from_image(b"captcha") == "A1B2C"
