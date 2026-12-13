"""Parser for CMR mid-exam and assignment marks tables."""

from __future__ import annotations

import re

from bs4 import BeautifulSoup, Tag


_SPACE_PATTERN = re.compile(r"\s+")


def _text(value: str | None) -> str:
    return _SPACE_PATTERN.sub(" ", str(value or "").replace("\xa0", " ")).strip()


def _header(value: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", " ", _text(value).lower()).strip()


def _number(value: str | None) -> int | float | None:
    match = re.search(r"-?\d+(?:\.\d+)?", _text(value))
    if not match:
        return None
    parsed = float(match.group(0))
    return int(parsed) if parsed.is_integer() else parsed


def _component_numbers(value: str) -> tuple[int | float | None, int | float | None]:
    cleaned = _text(value)
    if "/" not in cleaned:
        return _number(cleaned), None
    obtained, maximum = cleaned.split("/", 1)
    return _number(obtained), _number(maximum)


def _marks_table(soup: BeautifulSoup) -> Tag | None:
    required = {"subject code", "subject name"}
    for table in soup.find_all("table"):
        headers = {_header(th.get_text(" ", strip=True)) for th in table.find_all("th")}
        if required.issubset(headers) and any(header.startswith("mid") for header in headers):
            return table
    return None


def parse_marks(html: str) -> list[dict]:
    soup = BeautifulSoup(html or "", "html.parser")
    table = _marks_table(soup)
    if table is None:
        return []

    headers = [_text(th.get_text(" ", strip=True)) for th in table.find_all("th")]
    normalized = [_header(header) for header in headers]
    try:
        code_index = normalized.index("subject code")
        name_index = normalized.index("subject name")
    except ValueError:
        return []

    ignored_headers = {"sl no", "s no", "serial no", "subject code", "subject name"}
    component_indexes = [
        index for index, header in enumerate(normalized) if header and header not in ignored_headers
    ]
    body = table.find("tbody")
    rows = body.find_all("tr") if body else table.find_all("tr")
    subjects: list[dict] = []
    for row in rows:
        cells = row.find_all("td")
        values = [_text(cell.get_text(" ", strip=True)) for cell in cells]
        if len(values) <= max(code_index, name_index):
            continue
        code = re.sub(r"[^A-Za-z0-9]", "", values[code_index]).upper()
        name = values[name_index]
        if not code or not name:
            continue

        components = []
        total = 0.0
        total_max = 0.0
        has_numeric = False
        has_maximum = False
        for index in component_indexes:
            raw_value = values[index] if index < len(values) else ""
            obtained, maximum = _component_numbers(raw_value)
            components.append(
                {
                    "name": headers[index],
                    "value": raw_value or "-",
                    "numeric_value": obtained,
                    "max_value": maximum,
                }
            )
            if obtained is not None:
                total += float(obtained)
                has_numeric = True
            if maximum is not None:
                total_max += float(maximum)
                has_maximum = True

        def compact(number: float) -> int | float:
            return int(number) if number.is_integer() else number

        subjects.append(
            {
                "code": code,
                "name": name,
                "subject_code": code,
                "subject_name": name,
                "units": None,
                "components": components,
                "total": compact(total) if has_numeric else 0,
                "max_total": compact(total_max) if has_maximum else 60,
            }
        )
    return subjects
