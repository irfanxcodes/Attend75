"""Parse the authenticated DHONDI feed into safe, normalized posts."""

from __future__ import annotations

import hashlib
import re
from urllib.parse import urlparse

from bs4 import BeautifulSoup


_DOCUMENT_HASH_PATTERN = re.compile(r"^[0-9a-f]{32}$")
_DOCUMENT_ACTION_PATTERN = re.compile(
    r"downloadFeedPostDocument\(\s*['\"](?P<token>[^'\"]+)['\"]\s*,\s*"
    r"['\"](?P<hash>[0-9a-f]{32})['\"]\s*\)",
    re.IGNORECASE,
)
_ALLOWED_MEDIA_HOSTS = {"fdn.dhondi.ai"}
_CATEGORY_LABELS = {
    "notification": "Notification",
    "circular": "Circular",
    "achievements": "Achievements",
    "events": "Events",
    "campus news": "Campus News",
    "class notes": "Class Notes",
    "question papers": "Question Papers",
}


def _text(element, *, limit: int | None = None) -> str:
    value = " ".join(element.get_text(" ", strip=True).split()) if element else ""
    return value[:limit] if limit is not None else value


def _safe_media_url(value: str | None) -> str | None:
    url = str(value or "").strip()
    if not url:
        return None
    parsed = urlparse(url)
    if (
        parsed.scheme != "https"
        or parsed.hostname not in _ALLOWED_MEDIA_HOSTS
        or parsed.username
        or parsed.password
    ):
        return None
    return parsed.geturl()


def _post_id(author: str, time_label: str, body: str, index: int) -> str:
    identity = f"{author}\0{time_label}\0{body}\0{index}".encode("utf-8", errors="replace")
    return hashlib.sha256(identity).hexdigest()[:20]


def parse_feed(page_html: str) -> list[dict]:
    """Return feed posts in the same newest-first order as DHONDI."""
    soup = BeautifulSoup(page_html or "", "html.parser")
    posts: list[dict] = []

    for index, element in enumerate(soup.select(".fd-post")):
        author = _text(element.select_one(".fd-post-name"), limit=200) or "CMR Engineering College"
        raw_category = _text(element.select_one(".fd-post-badge"), limit=80).lower()
        category = _CATEGORY_LABELS.get(raw_category, raw_category.title() or "General")
        time_label = _text(element.select_one(".fd-post-time"), limit=100)
        body = _text(element.select_one(".fd-post-body"), limit=20_000)
        if not body:
            continue

        images: list[dict[str, str]] = []
        seen_images: set[str] = set()
        for image in element.select(".fd-images-grid img")[:5]:
            url = _safe_media_url(image.get("data-original") or image.get("src"))
            if not url or url in seen_images:
                continue
            seen_images.add(url)
            images.append(
                {
                    "url": url,
                    "name": str(image.get("alt") or "Feed image").strip()[:255] or "Feed image",
                }
            )

        documents: list[dict[str, str]] = []
        seen_documents: set[str] = set()
        for form in element.select(".fd-docs-list form"):
            hash_input = form.find("input", attrs={"name": "hash"})
            document_hash = str(hash_input.get("value") or "").strip().lower() if hash_input else ""
            if not _DOCUMENT_HASH_PATTERN.fullmatch(document_hash) or document_hash in seen_documents:
                continue
            seen_documents.add(document_hash)
            documents.append(
                {
                    "hash": document_hash,
                    "name": _text(form.select_one(".fd-doc-card"), limit=255) or "Attachment",
                }
            )

        media: list[dict[str, str]] = []
        for media_type, selector in (("video", "video source[src], video[src]"), ("audio", "audio source[src], audio[src]")):
            for source in element.select(selector)[:2]:
                url = _safe_media_url(source.get("src"))
                if url:
                    media.append({"type": media_type, "url": url})

        posts.append(
            {
                "id": _post_id(author, time_label, body, index),
                "author": author,
                "category": category,
                "time_label": time_label or "Date unavailable",
                "body": body,
                "images": images,
                "documents": documents,
                "media": media,
            }
        )

    if not posts and soup.select_one(".fd-feed") is None:
        raise ValueError("DHONDI feed container was not found")
    return posts


def parse_feed_document_tokens(page_html: str) -> dict[str, str]:
    """Return server-only action tokens keyed by listed document hash."""
    soup = BeautifulSoup(page_html or "", "html.parser")
    tokens: dict[str, str] = {}
    for card in soup.select(".fd-doc-card[onclick]"):
        match = _DOCUMENT_ACTION_PATTERN.search(str(card.get("onclick") or ""))
        if match:
            tokens[match.group("hash").lower()] = match.group("token")
    return tokens


def parse_feed_document_url(response_html: str) -> str:
    """Extract and validate the CDN URL returned by DHONDI's download action."""
    soup = BeautifulSoup(response_html or "", "html.parser")
    link = soup.find("a", href=True)
    url = _safe_media_url(link.get("href") if link else None)
    if not url:
        raise ValueError("DHONDI feed document URL was missing or unsafe")
    return url
