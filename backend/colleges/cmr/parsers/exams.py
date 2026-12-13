"""Parsers for DHONDI mid-examination list and detail pages."""

from __future__ import annotations

import re
from urllib.parse import urlparse

from bs4 import BeautifulSoup, Tag


_SPACE = re.compile(r"\s+")
_EXAM_ID = re.compile(r"^[a-f0-9]{32}$", re.IGNORECASE)


def _text(value) -> str:
    return _SPACE.sub(" ", str(value or "").replace("\xa0", " ")).strip()


def _key(value) -> str:
    return re.sub(r"[^a-z0-9]+", " ", _text(value).lower()).strip()


def _direct_cells(row: Tag) -> list[Tag]:
    cells = []
    for child in row.find_all(recursive=False):
        classes = set(child.get("class", []))
        if "cell" in classes:
            cells.append(child)
    return cells


def _number_pair(value: str) -> tuple[int | float | None, int | float | None]:
    raw = _text(value)
    if not raw or raw in {"-", "--", "NA", "N/A"}:
        return None, None
    parts = raw.split("/", 1)

    def number(part: str):
        match = re.search(r"-?\d+(?:\.\d+)?", part)
        if not match:
            return None
        parsed = float(match.group(0))
        return int(parsed) if parsed.is_integer() else parsed

    return number(parts[0]), number(parts[1]) if len(parts) > 1 else None


def parse_exam_list(html: str, *, kind: str = "mid") -> list[dict]:
    soup = BeautifulSoup(html or "", "html.parser")
    exams = []
    for row in soup.select(".row"):
        cells = _direct_cells(row)
        values = [_text(cell.get_text(" ", strip=True)) for cell in cells]
        view = row.find("a", href=True, string=lambda value: _text(value).lower() == "view")
        if view is None or len(values) < 4 or not values[0].isdigit():
            continue
        path = urlparse(view.get("href") or "").path
        exam_id = path.rstrip("/").rsplit("/", 1)[-1]
        if not _EXAM_ID.fullmatch(exam_id):
            continue
        status = values[-2] if len(values) >= 5 else None
        exams.append({
            "id": exam_id.lower(),
            "kind": kind,
            "title": values[1],
            "added_on": values[2],
            "status": status,
        })
    return exams


def _find_subject_rows(soup: BeautifulSoup) -> tuple[list[str], list[list[str]]]:
    required = {"subject code", "subject name", "exam date and time"}
    for header_row in soup.select(".row"):
        header_cells = _direct_cells(header_row)
        headers = [_text(cell.get_text(" ", strip=True)) for cell in header_cells]
        normalized = {_key(header) for header in headers}
        if not required.issubset(normalized):
            continue

        container = header_row
        while isinstance(container.parent, Tag):
            container = container.parent
            classes = set(container.get("class", []))
            if "Table" in classes or "table" in classes:
                break
        rows = []
        for row in container.select(".row"):
            if row is header_row:
                continue
            values = [_text(cell.get_text(" ", strip=True)) for cell in _direct_cells(row)]
            if values and values[0].isdigit():
                rows.append(values)
        return headers, rows
    return [], []


def parse_mid_exam_detail(html: str, *, exam_id: str | None = None) -> dict:
    soup = BeautifulSoup(html or "", "html.parser")
    page_title = _text(soup.title.get_text(" ", strip=True) if soup.title else "")
    title = page_title
    if title.lower().startswith("mid exam - "):
        title = title[11:]
    marker = " - CMR Engineering College"
    if marker in title:
        title = title.split(marker, 1)[0]

    headers, rows = _find_subject_rows(soup)
    indexes = {_key(header): index for index, header in enumerate(headers)}

    def column(values: list[str], *names: str) -> str:
        for name in names:
            index = indexes.get(_key(name))
            if index is not None and index < len(values):
                return values[index]
        return ""

    subjects = []
    for values in rows:
        code = re.sub(r"[^A-Za-z0-9]", "", column(values, "Subject Code")).upper()
        name = column(values, "Subject Name")
        if not code or not name:
            continue
        mark_raw = column(values, "Marks")
        assignment_raw = column(values, "Assign. Marks", "Assignment Marks")
        mark, mark_max = _number_pair(mark_raw)
        assignment, assignment_max = _number_pair(assignment_raw)
        components = [
            {
                "name": "Mid Exam",
                "value": mark_raw or "-",
                "numeric_value": mark,
                "max_value": mark_max,
            },
            {
                "name": "Assignment",
                "value": assignment_raw or "-",
                "numeric_value": assignment,
                "max_value": assignment_max,
            },
        ]
        numeric_values = [value for value in (mark, assignment) if value is not None]
        maximum_values = [value for value in (mark_max, assignment_max) if value is not None]
        evaluator = column(values, "Evaluator")
        if evaluator in {"-", "--", "N/A", "NA"}:
            evaluator = ""
        subjects.append({
            "code": code,
            "name": name,
            "subject_code": code,
            "subject_name": name,
            "components": components,
            "total": sum(numeric_values) if numeric_values else 0,
            "max_total": sum(maximum_values) if maximum_values else 0,
            "exam_date_time": column(values, "Exam Date and Time"),
            "evaluator": evaluator or None,
            "marks_published": bool(numeric_values),
        })

    return {
        "id": exam_id,
        "title": title,
        "subjects": subjects,
        "hall_ticket_available": bool(soup.find(string=re.compile(r"HallTicket Download", re.IGNORECASE))),
    }
