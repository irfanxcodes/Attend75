"""Parse the DHONDI FullCalendar payload into normalized class events."""

from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any

from bs4 import BeautifulSoup


_EVENTS_MARKER = re.compile(r"\bevents\s*:\s*")
_STATUS_LABELS = {
    "PRESENT": "Present",
    "ABSENT": "Absent",
    "SCHEDULED": "Scheduled",
    "RUNNING": "Running",
    "STATUS NOT AVAILABLE": "Status Not Available",
}
_ROOM_PATTERN = re.compile(r"^[A-Z]+-?\d+[A-Z]?$", re.IGNORECASE)


def _decode_events(page_html: str) -> list[dict[str, Any]]:
    soup = BeautifulSoup(page_html or "", "html.parser")
    decoder = json.JSONDecoder()

    for script in soup.find_all("script"):
        source = script.get_text("\n")
        if "FullCalendar.Calendar" not in source:
            continue
        marker = _EVENTS_MARKER.search(source)
        if marker is None:
            continue
        try:
            value, _ = decoder.raw_decode(source[marker.end() :].lstrip())
        except (json.JSONDecodeError, TypeError) as exc:
            raise ValueError("DHONDI calendar events could not be decoded") from exc
        if not isinstance(value, list):
            raise ValueError("DHONDI calendar events are not a list")
        return [event for event in value if isinstance(event, dict)]

    raise ValueError("DHONDI calendar event payload was not found")


def _parse_datetime(value: Any) -> datetime | None:
    text = str(value or "").strip()
    if not text:
        return None
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None


def _title_fields(raw_title: Any) -> tuple[str, str | None, str | None, str]:
    soup = BeautifulSoup(str(raw_title or ""), "html.parser")
    status_element = soup.find("span")
    raw_status = status_element.get_text(" ", strip=True).upper() if status_element else ""
    if status_element is not None:
        status_element.decompose()

    # DHONDI normally emits "SUBJECT - FACULTY - ROOM". Older online
    # classes omit the room, and a few malformed portal rows contain only it.
    title = soup.get_text(" ", strip=True)
    if title.startswith("-"):
        # Malformed portal rows sometimes contain only " -  - ROOM".
        parts = ["", "", title.lstrip("- ").strip()]
    else:
        parts = [part.strip() for part in title.split(" - ", 2)]
    subject = parts[0] if parts else ""
    faculty = parts[1] if len(parts) > 1 else ""
    room = parts[2] if len(parts) > 2 else ""

    if len(parts) == 1 and _ROOM_PATTERN.fullmatch(subject):
        room = subject
        subject = ""

    return (
        subject or "Class",
        faculty or None,
        room or None,
        _STATUS_LABELS.get(raw_status, raw_status.title() if raw_status else "Not Available"),
    )


def parse_calendar(page_html: str) -> list[dict[str, Any]]:
    """Return de-duplicated calendar events ordered by their start time."""
    parsed: list[dict[str, Any]] = []
    seen: set[tuple[str, str, str, str | None, str | None, str]] = set()

    for raw_event in _decode_events(page_html):
        start = _parse_datetime(raw_event.get("start"))
        if start is None:
            continue
        end = _parse_datetime(raw_event.get("end"))
        subject, faculty, room, status = _title_fields(raw_event.get("title"))
        start_value = start.isoformat(timespec="seconds")
        end_value = end.isoformat(timespec="seconds") if end else ""
        identity = (start_value, end_value, subject, faculty, room, status)
        if identity in seen:
            continue
        seen.add(identity)

        attended: bool | None
        if status == "Present":
            attended = True
        elif status == "Absent":
            attended = False
        else:
            attended = None

        parsed.append(
            {
                "date": start.date().isoformat(),
                "subject": subject,
                "subject_abbr": subject,
                "code": subject if subject != "Class" else None,
                "faculty": faculty,
                "room": room,
                "status": status,
                "attended": attended,
                "start": start_value,
                "end": end_value or None,
                "start_time": start.strftime("%H:%M"),
                "end_time": end.strftime("%H:%M") if end else None,
            }
        )

    parsed.sort(key=lambda event: (event["start"], event["end"] or "", event["subject"]))
    return parsed
