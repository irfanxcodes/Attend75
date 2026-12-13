"""Parsers for CMR attendance and profile HTML returned by DHONDI."""

from __future__ import annotations

import re
from dataclasses import dataclass

from bs4 import BeautifulSoup, Tag


_SPACE_PATTERN = re.compile(r"\s+")
_PROFILE_ID_PATTERN = re.compile(
    r"^(?P<name>.+?)\s+(?P<roll>[A-Z0-9][A-Z0-9._/-]{5,31})$",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class ParsedProfile:
    student_name: str | None
    roll_number: str | None
    attendance: list[dict]
    semesters: list[dict[str, str]]
    selected_semester: str | None
    cumulative: dict[str, int | float | None]
    program: str | None
    current_term: str | None
    section: str | None


def _text(value: str | None) -> str:
    return _SPACE_PATTERN.sub(" ", str(value or "")).strip()


def _header(value: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", " ", _text(value).lower()).strip()


def _integer(value: str | None) -> int | None:
    cleaned = re.sub(r"[^0-9-]", "", _text(value))
    if not cleaned or cleaned == "-":
        return None
    try:
        return int(cleaned)
    except ValueError:
        return None


def _percentage(value: str | None) -> float | None:
    match = re.search(r"-?\d+(?:\.\d+)?", _text(value))
    if not match:
        return None
    try:
        return float(match.group(0))
    except ValueError:
        return None


def _display_percentage(value: float | None) -> str:
    if value is None:
        return ""
    return f"{value:.2f}".rstrip("0").rstrip(".") + "%"


def _smart_abbreviation(subject: str) -> str:
    words = re.findall(r"[A-Za-z0-9]+", subject)
    if not words:
        return ""
    if len(words) == 1:
        return words[0][:8].upper()
    ignored = {"and", "of", "the", "for", "to", "in"}
    initials = "".join(word[0] for word in words if word.lower() not in ignored)
    return (initials or "".join(word[0] for word in words))[:8].upper()


def _split_subject(raw_subject: str) -> tuple[str, str]:
    subject = _text(raw_subject)
    for pattern in (
        re.compile(r"^(?P<code>[A-Z0-9][A-Z0-9._/]{2,15})\s*[-:]\s*(?P<name>.+)$", re.I),
        re.compile(r"^(?P<name>.+?)\s*\((?P<code>[A-Z0-9][A-Z0-9._/-]{2,15})\)$", re.I),
    ):
        match = pattern.match(subject)
        if match:
            return _text(match.group("code")).upper(), _text(match.group("name"))
    return _smart_abbreviation(subject), subject


def _table_headers(table: Tag) -> list[str]:
    return [_header(cell.get_text(" ", strip=True)) for cell in table.find_all("th")]


def _column_index(headers: list[str], *names: str) -> int | None:
    wanted = {_header(name) for name in names}
    for index, header in enumerate(headers):
        if header in wanted:
            return index
    return None


def _attendance_table(soup: BeautifulSoup) -> Tag | None:
    required = {"subject", "total classes", "attended", "absent", "percentage"}
    for table in soup.find_all("table"):
        headers = set(_table_headers(table))
        if required.issubset(headers):
            return table
    return None


def _cumulative_table(soup: BeautifulSoup) -> Tag | None:
    required = {"total classes", "attended", "absent", "percentage"}
    for table in soup.find_all("table"):
        headers = set(_table_headers(table))
        if required.issubset(headers) and "subject" not in headers:
            return table
    return None


def parse_semesters(soup: BeautifulSoup) -> tuple[list[dict[str, str]], str | None]:
    select = soup.find("select", attrs={"name": "batchYearTerm"})
    if select is None:
        return [], None

    semesters: list[dict[str, str]] = []
    selected: str | None = None
    for option in select.find_all("option"):
        value = _text(option.get("value"))
        label = _text(option.get_text(" ", strip=True))
        if not value or not label:
            continue
        semesters.append({"id": value, "label": label})
        if option.has_attr("selected"):
            selected = value
    if selected is None and semesters:
        selected = semesters[0]["id"]
    return semesters, selected


def parse_attendance(html: str) -> list[dict]:
    soup = BeautifulSoup(html or "", "html.parser")
    table = _attendance_table(soup)
    if table is None:
        return []

    headers = _table_headers(table)
    subject_index = _column_index(headers, "subject", "subject name")
    type_index = _column_index(headers, "type", "subject type")
    total_index = _column_index(headers, "total classes", "classes")
    attended_index = _column_index(headers, "attended")
    absent_index = _column_index(headers, "absent")
    percentage_index = _column_index(headers, "percentage", "%")
    required_indexes = (subject_index, total_index, attended_index)
    if any(index is None for index in required_indexes):
        return []

    body = table.find("tbody")
    rows = body.find_all("tr") if body else table.find_all("tr")
    attendance: list[dict] = []
    for row in rows:
        cells = row.find_all("td")
        if not cells:
            continue
        values = [_text(cell.get_text(" ", strip=True)) for cell in cells]

        def cell(index: int | None) -> str:
            return values[index] if index is not None and index < len(values) else ""

        raw_subject = cell(subject_index)
        sessions = _integer(cell(total_index))
        attended = _integer(cell(attended_index))
        absent = _integer(cell(absent_index))
        percentage = _percentage(cell(percentage_index))
        if not raw_subject or sessions is None or attended is None:
            continue
        if percentage is None and sessions > 0:
            percentage = round(attended / sessions * 100, 2)
        code, subject = _split_subject(raw_subject)
        subject_type = cell(type_index)
        attendance.append(
            {
                "subject": subject,
                "course_abbr": code or _smart_abbreviation(subject),
                "attendance": _display_percentage(percentage),
                "code": code or _smart_abbreviation(subject),
                "history_link": None,
                "section": subject_type,
                "type": subject_type,
                "sessions": str(sessions),
                "attended": str(attended),
                "absent": absent,
            }
        )
    return attendance


def parse_cumulative(html: str) -> dict[str, int | float | None]:
    soup = BeautifulSoup(html or "", "html.parser")
    table = _cumulative_table(soup)
    if table is None:
        return {"sessions": None, "attended": None, "absent": None, "percentage": None}

    headers = _table_headers(table)
    body = table.find("tbody")
    row = (body.find("tr") if body else table.find("tr", recursive=False))
    cells = row.find_all("td") if row else []
    values = [_text(cell.get_text(" ", strip=True)) for cell in cells]

    def value(*names: str) -> str:
        index = _column_index(headers, *names)
        return values[index] if index is not None and index < len(values) else ""

    return {
        "sessions": _integer(value("total classes", "classes")),
        "attended": _integer(value("attended")),
        "absent": _integer(value("absent")),
        "percentage": _percentage(value("percentage", "%")),
    }


def parse_profile_identity(html: str) -> tuple[str | None, str | None]:
    soup = BeautifulSoup(html or "", "html.parser")

    # The live profile renders the name as direct text and puts the roll number
    # and DOB in separate spans inside .pageTitleProfile.
    title = soup.select_one(".pageTitleProfile")
    if title is not None:
        direct_name = _text(
            " ".join(str(value) for value in title.find_all(string=True, recursive=False))
        ).strip(" |")
        roll_number = None
        for span in title.select(".smallProfileHtno"):
            value = _text(span.get_text(" ", strip=True))
            if re.search(r"\bDOB\s*:", value, re.IGNORECASE):
                continue
            if re.fullmatch(r"[A-Z0-9][A-Z0-9._/-]{5,31}", value, re.IGNORECASE):
                roll_number = value.upper()
                break
        if direct_name and roll_number:
            return direct_name, roll_number

    # Older/simpler themes put the complete identity in one heading.
    marker = soup.find(string=re.compile(r"\bDOB\s*:", re.IGNORECASE))
    if marker is None:
        return None, None
    container = marker.parent if isinstance(marker.parent, Tag) else None
    raw = _text(container.get_text(" ", strip=True) if container else str(marker))
    identity = re.split(r"\|?\s*DOB\s*:", raw, maxsplit=1, flags=re.IGNORECASE)[0].strip(" |")
    match = _PROFILE_ID_PATTERN.match(identity)
    if not match:
        return None, None
    return _text(match.group("name")), _text(match.group("roll")).upper()


def parse_academic_identity(soup: BeautifulSoup) -> tuple[str | None, str | None, str | None]:
    fields: dict[str, str] = {}
    for title in soup.select(".mainProfileContainerBlockContentItemTitle"):
        label = _text(title.get_text(" ", strip=True)).lower()
        if label not in {"batch", "current term", "section"}:
            continue
        value = title.find_next_sibling(class_="mainProfileContainerBlockContentItemContent")
        if value is None and isinstance(title.parent, Tag):
            value = title.parent.select_one(".mainProfileContainerBlockContentItemContent")
        cleaned = _text(value.get_text(" ", strip=True)) if value is not None else ""
        if cleaned:
            fields[label] = cleaned
    return fields.get("batch"), fields.get("current term"), fields.get("section")


def parse_profile(html: str) -> ParsedProfile:
    soup = BeautifulSoup(html or "", "html.parser")
    semesters, selected_semester = parse_semesters(soup)
    student_name, roll_number = parse_profile_identity(html)
    program, current_term, section = parse_academic_identity(soup)
    return ParsedProfile(
        student_name=student_name,
        roll_number=roll_number,
        attendance=parse_attendance(html),
        semesters=semesters,
        selected_semester=selected_semester,
        cumulative=parse_cumulative(html),
        program=program,
        current_term=current_term,
        section=section,
    )
