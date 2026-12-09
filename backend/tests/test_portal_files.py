"""Notice PDFs fetched through the Lambda tier arrive base64-encoded."""
import base64
from types import SimpleNamespace

import fitz
import pytest
import requests

from services import portal_files
from services.portal_files import PortalPdfError, decode_proxied_body, download_notice_pdf


def _make_pdf(text: str) -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    data = doc.tobytes()
    doc.close()
    return data


class _Response:
    def __init__(self, status: int, content: bytes):
        self.status_code = status
        self.content = content

    def close(self):
        pass


def _scraper(handler, base_url="https://gw.example/proxy/sz"):
    return SimpleNamespace(base_url=base_url, session=SimpleNamespace(get=handler))


PDF = _make_pdf("Seating arrangement 24FMUCHH010101 Room 204")


def test_decode_proxied_body_unwraps_base64_pdf():
    assert decode_proxied_body(base64.b64encode(PDF)) == PDF


def test_decode_proxied_body_leaves_real_pdf_and_html_alone():
    html = b"<!DOCTYPE html><html>login</html>"
    assert decode_proxied_body(PDF) == PDF
    assert decode_proxied_body(html) == html


def test_download_decodes_lambda_base64_body():
    scraper = _scraper(lambda url, timeout: _Response(200, base64.b64encode(PDF)))
    assert download_notice_pdf(scraper, "Notice/42.pdf") == PDF


def test_download_falls_back_to_direct_portal_when_proxy_body_is_not_a_pdf(monkeypatch):
    monkeypatch.setenv("PORTAL_BASE_URL", "http://portal.example/sz")
    seen = []

    def direct_get(url, timeout):
        seen.append(url)
        return _Response(200, PDF)

    monkeypatch.setattr(portal_files.requests, "get", direct_get)
    scraper = _scraper(lambda url, timeout: _Response(200, b"<html>Login</html>"))
    assert download_notice_pdf(scraper, "Notice/42.pdf") == PDF
    assert seen == ["http://portal.example/sz/Notice/42.pdf"]


def test_download_404_is_not_found_without_fallback(monkeypatch):
    monkeypatch.setattr(portal_files.requests, "get", lambda *a, **k: pytest.fail("no fallback on 404"))
    scraper = _scraper(lambda url, timeout: _Response(404, b"<html>Not found</html>"))
    with pytest.raises(PortalPdfError) as info:
        download_notice_pdf(scraper, "Notice/42.pdf")
    assert info.value.reason == "not_found"


def test_download_raises_unavailable_when_every_source_fails(monkeypatch):
    def broken(url, timeout):
        raise requests.ConnectionError("down")

    monkeypatch.setattr(portal_files.requests, "get", broken)
    scraper = _scraper(lambda url, timeout: _Response(502, b"Bad gateway"))
    with pytest.raises(PortalPdfError) as info:
        download_notice_pdf(scraper, "Notice/42.pdf")
    assert info.value.reason == "unavailable"


def test_processor_extracts_text_from_base64_pdf(monkeypatch):
    """The original bug: base64 text reached pdfplumber, so no text was saved."""
    import services.notice_processor as processor

    stored = {}
    monkeypatch.setattr(processor, "_store_notice", lambda **kwargs: stored.update(kwargs))
    monkeypatch.setattr(processor, "_mark_failed", lambda *a: pytest.fail("should not fail"))
    scraper = _scraper(lambda url, timeout: _Response(200, base64.b64encode(PDF)))

    assert processor.process_notice(42, "Exam seating arrangement", None, "Notice/42.pdf", scraper, "BBA")
    assert "24FMUCHH010101" in stored["cleaned_text"]
