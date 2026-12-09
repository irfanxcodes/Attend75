"""
Download notice PDFs from the portal and return real PDF bytes.

When portal traffic goes through the AWS Lambda tier, API Gateway hands
binary bodies back as base64 text (it has no binary media types set up).
A notice PDF therefore arrives as ``JVBERi0...`` instead of ``%PDF-...``.
Storing or streaming that text broke two things:

- pdfplumber could not open it, so the notice was saved with no text and
  the app showed "This notice contains an image-based PDF".
- /notices/{id}/pdf streamed the base64 text as application/pdf, so the
  browser's viewer showed "Failed to load PDF document".

``download_notice_pdf`` decodes that base64, checks the result really is a
PDF, and falls back to the portal's direct URL (notice PDFs are public
static files) when the proxied copy is unusable or too large for Lambda.
"""
from __future__ import annotations

import base64
import binascii
import logging
import os
import re

import requests

logger = logging.getLogger(__name__)

PDF_MAGIC = b"%PDF-"
_DEFAULT_PORTAL_BASE_URL = "http://111.93.16.209/sz"
_WHITESPACE = re.compile(rb"\s+")
_BASE64_CHARS = re.compile(rb"^[A-Za-z0-9+/=]+$")


class PortalPdfError(Exception):
    """The portal did not return a usable PDF. ``reason`` is "not_found" or "unavailable"."""

    def __init__(self, reason: str, detail: str = ""):
        super().__init__(f"{reason}: {detail}" if detail else reason)
        self.reason = reason


def is_pdf(data: bytes | None) -> bool:
    # The PDF spec allows a few junk bytes before the header.
    return bool(data) and PDF_MAGIC in data[:1024]


def decode_proxied_body(content: bytes | None) -> bytes:
    """Undo API Gateway's base64 wrapping of a binary body; leave anything else as is."""
    if not content or is_pdf(content):
        return content or b""
    compact = _WHITESPACE.sub(b"", content)
    if not compact or len(compact) % 4 or not _BASE64_CHARS.match(compact[:4096]):
        return content
    try:
        return base64.b64decode(compact, validate=True)
    except (binascii.Error, ValueError):
        return content


def _fetch(get, url: str, timeout: float) -> tuple[int, bytes]:
    response = get(url, timeout=timeout)
    try:
        return response.status_code, response.content
    finally:
        response.close()


def download_notice_pdf(scraper, pdf_url_path: str, *, timeout: float = 30) -> bytes:
    """Return the notice's PDF bytes or raise PortalPdfError.

    Uses the student's scraper session first (whatever egress tier it is on),
    then the portal's direct URL. Callers that share the scraper across
    threads must hold its lock.
    """
    path = (pdf_url_path or "").lstrip("/")
    if not path:
        raise PortalPdfError("not_found", "notice has no PDF path")

    attempts = [(scraper.session.get, f"{scraper.base_url.rstrip('/')}/{path}")]
    direct_base = os.getenv("PORTAL_BASE_URL") or _DEFAULT_PORTAL_BASE_URL
    direct_url = f"{direct_base.rstrip('/')}/{path}"
    if direct_url != attempts[0][1]:
        attempts.append((requests.get, direct_url))

    last_detail = ""
    for get, url in attempts:
        try:
            status, content = _fetch(get, url, timeout)
        except requests.RequestException as exc:
            last_detail = f"request failed: {exc.__class__.__name__}"
            logger.warning("Notice PDF fetch failed (%s): %s", path, last_detail)
            continue
        if status == 404:
            raise PortalPdfError("not_found", f"portal returned 404 for {path}")
        if status != 200:
            last_detail = f"HTTP {status}"
            logger.warning("Notice PDF fetch for %s returned %s", path, last_detail)
            continue
        data = decode_proxied_body(content)
        if is_pdf(data):
            return data
        last_detail = f"response was not a PDF (starts {content[:16]!r})"
        logger.warning("Notice PDF fetch for %s: %s", path, last_detail)

    raise PortalPdfError("unavailable", last_detail)
