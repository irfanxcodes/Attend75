"""
Semester handling in timetable matching.

Uses a synthetic multi-semester notice (Sem 1, 3 and 5 all in section L),
which is how BBA/B.Com timetable PDFs are published.
"""
from types import SimpleNamespace

import pytest

from services.timetable_service import (
    _build_student_classes,
    _clean_faculty,
    _match_student_classes,
    _resolve_student_semester,
    _schedule_excludes_semester,
    _semester_number,
    _semester_to_year,
)


def _cls(day, time_sort, course, sem, section="L", room="CR-1"):
    return {
        "day": day, "time": time_sort, "time_sort": time_sort,
        "course_key": f"{course}-{section}", "course": course,
        "section": section, "faculty": "", "semester": sem, "room": room,
    }


# Sem 1: BE, EEC   Sem 3: OB, CCFA   Sem 5: FM, QBM, BPR (elective), DSP (other elective)
SCHEDULE = [
    _cls("Monday", "09:30", "BE", "1"),
    _cls("Monday", "10:25", "EEC", "1"),
    _cls("Tuesday", "09:30", "OB", "3"),
    _cls("Tuesday", "10:25", "CCFA", "3"),
    _cls("Monday", "12:20", "FM", "5"),
    _cls("Tuesday", "12:20", "QBM", "5"),
    _cls("Wednesday", "09:30", "BPR", "5"),
    _cls("Wednesday", "09:30", "DSP", "5", room="CR-2"),
]


@pytest.mark.parametrize("value,expected", [
    ("5", 5), ("V", 5), ("Semester - V", 5), ("Semester - III", 3),
    ("Sem 5", 5), ("SEM-III", 3), ("5th Semester", 5), ("3rd Sem", 3),
    ("", None), (None, None), ("2025-26", None), ("Compre", None),
])
def test_semester_number(value, expected):
    assert _semester_number(value) == expected


@pytest.mark.parametrize("label,year", [
    ("Semester - V", "III"), ("Semester - III", "II"), ("Semester - I", "I"),
    ("Sem 8", "IV"), ("", ""),
])
def test_semester_to_year(label, year):
    assert _semester_to_year(label) == year


def _record(label=None, semesters=None, rows=None):
    cache = {}
    if semesters:
        cache["__active__:__active__"] = (0, {"semesters": semesters})
    return SimpleNamespace(
        selected_semester_label=label,
        scraper=SimpleNamespace(_attendance_cache=cache),
        cached_attendance_rows=rows or [],
    )


def test_portal_option_id_is_not_treated_as_semester_number():
    # Real portal: option value 10 is "Semester - V"
    semesters = [{"id": "1", "label": "Semester - I"}, {"id": "10", "label": "Semester - V"}]
    rec = _record(label="Semester - V", semesters=semesters)
    assert _resolve_student_semester(rec, "10") == 5


def test_semester_falls_back_to_session_label():
    assert _resolve_student_semester(_record(label="Semester - V"), "10") == 5
    assert _resolve_student_semester(_record(), None) is None


def test_sem5_student_sees_only_own_subjects():
    subjects = [{"abbr": a, "section": "L"} for a in ("FM", "QBM", "BPR")]
    classes, _ = _build_student_classes(SCHEDULE, subjects, 5)
    courses = {c["course"] for c in classes}
    assert courses == {"FM", "QBM", "BPR"}  # no Sem 1/3, no other elective


def test_partial_match_expands_within_own_semester_only():
    # Only one of three subjects resolved -> section fallback, but Sem 5 only
    subjects = [{"abbr": a, "section": "L"} for a in ("FM", "XX1", "XX2")]
    classes, _ = _build_student_classes(SCHEDULE, subjects, 5)
    assert {c["semester"] for c in classes} == {"5"}
    assert "FM" in {c["course"] for c in classes}


def test_faculty_placeholders_are_not_displayed_as_names():
    assert _clean_faculty("0") == ""
    assert _clean_faculty(" N/A ") == ""
    assert _clean_faculty("Saubhagya Bhalla") == "Saubhagya Bhalla"


def test_sem6_bba_inserted_letter_aliases_resolve_full_timetable():
    # Live revised timetable uses BUL/LSCM/PJM while attendance uses
    # BL/LCM/PM for the same Section L subjects.
    revised = [
        _cls("Monday", "09:30", "BUL", "6"),
        _cls("Monday", "10:25", "BS", "6"),
        _cls("Tuesday", "09:30", "CCL", "6"),
        _cls("Tuesday", "10:25", "IBDA", "6"),
        _cls("Wednesday", "09:30", "LSCM", "6"),
        _cls("Wednesday", "10:25", "PJM", "6"),
    ]
    subjects = [
        {"abbr": "BL", "section": "L", "name": "Business Laws"},
        {"abbr": "BS", "section": "L", "name": "Business Strategy"},
        {"abbr": "CCL", "section": "L", "name": "Cryptography for Cyber Laws"},
        {"abbr": "IBDA", "section": "L", "name": "Industrial and Business Domain Analysis"},
        {"abbr": "LCM", "section": "L", "name": "Leadership and Change Management"},
        {"abbr": "PM", "section": "L", "name": "Project Management"},
    ]

    classes, resolved = _build_student_classes(revised, subjects, 6)

    assert {item["course"] for item in classes} == {"BUL", "BS", "CCL", "IBDA", "LSCM", "PJM"}
    aliases = {item.get("portal_abbr"): item["abbr"] for item in resolved if item.get("portal_abbr")}
    assert aliases == {"BL": "BUL", "LCM": "LSCM", "PM": "PJM"}


def test_unknown_semester_never_picks_lowest():
    # Nothing matched and semester unknown: must not show Sem 1 classes
    subjects = [{"abbr": "ZZZ", "section": "L"}]
    classes, _ = _build_student_classes(SCHEDULE, subjects, None)
    assert all(c["semester"] != "1" for c in classes)


def test_notice_without_student_semester_is_excluded():
    sem_1_3_only = [c for c in SCHEDULE if c["semester"] in ("1", "3")]
    assert _schedule_excludes_semester(sem_1_3_only, 5)
    assert not _schedule_excludes_semester(SCHEDULE, 5)
    assert not _schedule_excludes_semester(sem_1_3_only, None)


def test_match_student_classes_returns_list():
    # Reminder engine, push router and subject resolver iterate this directly
    result = _match_student_classes(SCHEDULE, [{"abbr": "FM", "section": "L"}])
    assert isinstance(result, list)
    assert [c["course"] for c in result] == ["FM"]
