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


# ── Combined BBA/B.Com/B.Sc/BA notice (Semester 2/4/6/8) ─────────────────────
from datetime import date

from services import timetable_service as ts

_HEADER = (
    "| | Monday | | | Tuesday | | | Wednesday | | | Thursday | | | Friday | | | |\n"
    "| TIME | Course | Faculty Name | Sem | Course | Faculty Name | Sem | Course | Faculty Name | Sem "
    "| Course | Faculty Name | Sem | Course | Faculty Name | Sem | Room |\n"
)


def _row(*cells):
    return "| | " + " | ".join(cells) + " |\n"


def _notice_text(title, rows):
    return title + "\n" + _HEADER + "".join(_row(*r) for r in rows)


def test_overflowed_faculty_names_do_not_break_sem_course_or_room():
    # Real rows: long names spill into the next cell ("...Madhav|i L4ath|aDSP-I").
    text = _notice_text("Time Table", [
        ("IMLT-L", "Emmidi Mahender", "4", "IMLT-O", "Vani Sree Juluru", "4",
         "DSP-I", "Mangaraju Venkata Naga Madhav", "i L4ath",
         "aDSP-I", "Mangaraju Venkata Naga Madhav", "i L4ath",
         "aDSP-I", "Mangaraju Venkata Naga Madhav", "i L4ath", "aCR-21"),
        ("HSNE-C", "POTHIREDDY RAJASHEKAR RE", "DDY2", "Ipsy-M", "Manisha Badetia", "2",
         "IPsy2-S", "Prerna", "2", "HRM-S", "SAI LAVANYA KUMARI PEETHAL", "A6",
         "SPsy-S", "Prerna", "4", "BB-2"),
    ])
    rows = ts._parse_timetable_from_text(text)
    by_key = {}
    for r in rows:
        by_key.setdefault(r["course_key"], set()).add(r["semester"])
    assert by_key["DSP-I"] == {"4"}  # not Sem I from "i L4ath"
    assert sum(1 for r in rows if r["course_key"] == "DSP-I") == 3  # "aDSP-I" kept
    assert {r["room"] for r in rows if r["course_key"] == "DSP-I"} == {"CR-21"}
    assert by_key["HSNE-C"] == {"2"}
    assert by_key["HRM-S"] == {"6"}
    assert by_key["IPSY-M"] == {"2"} and by_key["IPSY2-S"] == {"2"} and by_key["SPSY-S"] == {"4"}


def test_unreadable_sem_is_filled_only_when_the_course_agrees():
    rows = [
        _cls("Monday", "00", "HSNE", "2", section="C"),
        _cls("Tuesday", "00", "HSNE", "", section="C"),
        _cls("Monday", "01", "DS", "2", section="A"),
        _cls("Monday", "02", "DS", "4", section="B"),
        _cls("Tuesday", "02", "DS", "", section="Z"),
    ]
    ts._fill_missing_semesters(rows)
    assert rows[1]["semester"] == "2"
    assert rows[4]["semester"] == ""  # DS is in two semesters: not guessed


def test_seven_column_subject_table_builds_semester_lookup():
    text = (
        "| Semester | Code | Course | Sname | Program | Stream | Course No |\n"
        "| 2 | SHEC411 | Principles of Economics | POE | BBA(IT) | HR & SS | 7 |\n"
        "| 2 | SHEC429 | Micro Economics-II | MIII | BA(Eco) | Economics | 7 |\n"
        "| 2 | SHEC429 | Principles of Economics | POE | B.Sc(Psy) | | 1 |\n"
        "| 2 | SHHR421 | Introduction to Psychology | Ipsy | BBA(IT) | HR & SS | 6 |\n"
        "| 4 | SHIS464 | Fundamentals of Machine Learning-I | FML1 | BBA(AI&DS) | Fin | 5 |\n"
        "| 4 | SHAE407 | Introduction to Modern Indian Language (HINDI) | IMLH | BBA (All) | GM | 7 |\n"
        "| 4 | SHAE407 | Introduction to Modern Indian Language (TELUGU) | IMLT | BBA (All) | GM | 7 |\n"
    )
    sem2 = ts._build_abbr_lookup(text, 2)
    assert sem2[ts._lookup_key("Principles of  Economics")] == "POE"
    assert sem2["INTRODUCTION TO PSYCHOLOGY"] == "IPSY"
    assert "SHEC429" not in sem2  # one code, two subjects: ambiguous
    assert "SHIS464" not in sem2  # Sem 4 row
    sem4 = ts._build_abbr_lookup(text, 4)
    assert sem4["SHIS464"] == "FML1"
    assert "SHAE407" not in sem4
    assert sem4["INTRODUCTION TO MODERN INDIAN LANGUAGE (TELUGU)"] == "IMLT"


_SEM4 = [
    _cls("Monday", "00", "BL", "4", section="I"),
    _cls("Monday", "01", "FM", "4", section="I"),
    _cls("Monday", "02", "OB", "4", section="I"),
    _cls("Tuesday", "00", "IMLS", "4", section="I"),
    _cls("Tuesday", "01", "IMLT", "4", section="O"),
    _cls("Tuesday", "02", "IMLH", "4", section="A"),
    _cls("Monday", "00", "BL", "2", section="I"),
]


def test_portal_language_subject_maps_to_its_sections_language():
    subjects = [
        {"abbr": "BL", "section": "I"}, {"abbr": "FM", "section": "I"},
        {"abbr": "OB", "section": "I"},
        {"abbr": "IMIL", "section": "O", "name": "Introduction to Modern Indian Language (SWAYAM)"},
    ]
    classes, _ = _build_student_classes(_SEM4, subjects, 4)
    assert {c["course_key"] for c in classes} == {"BL-I", "FM-I", "OB-I", "IMLT-O"}


def test_section_fallback_never_adds_another_language():
    subjects = [{"abbr": "BL", "section": "I"}, {"abbr": "FM", "section": "I"},
                {"abbr": "X1", "section": "I"}, {"abbr": "X2", "section": "I"},
                {"abbr": "X3", "section": "I"}]
    classes, _ = _build_student_classes(_SEM4, subjects, 4)
    courses = {c["course"] for c in classes}
    assert {"BL", "FM", "OB"} <= courses
    assert "IMLS" not in courses


def test_subjects_from_an_earlier_semester_show_nothing():
    # Registry says Sem 4 but cached subjects are Sem 1 codes for section I.
    subjects = [{"abbr": a, "section": "I"} for a in ("EEC", "FSS", "IPS", "UI")]
    classes, _ = _build_student_classes(_SEM4, subjects, 4)
    assert classes == []


def test_unknown_semester_uses_the_semester_of_the_subjects():
    subjects = [{"abbr": a, "section": "I"} for a in ("BL", "FM", "OB")]
    classes, _ = _build_student_classes(_SEM4, subjects, None)
    assert {c["semester"] for c in classes} == {"4"}


def test_stray_rows_do_not_add_a_semester_to_a_notice():
    rows = [_cls("Monday", "00", f"C{i}", "2", section="A") for i in range(10)]
    rows += [_cls("Monday", "01", "DSP", "1", section="F") for _ in range(3)]
    assert ts._covered_semesters(rows) == {2}
    assert ts._covered_semesters(rows, "Semester-1 and Semester-2 Time Table") == {1, 2}


# ── Notice selection ─────────────────────────────────────────────────────────
_COMBINED_TITLE = ("Revised BBA, B.Com, B.Sc (Psychology), BA(Economics) and B.Sc (Economics) "
                   "Semester-2, Semester-4, Semester-6 and Semester-8 Time Table")


def _even_text(title=_COMBINED_TITLE, faculty="Anand V"):
    rows = []
    for sem in ("2", "4", "6", "8"):
        for sec in "ABCD":
            rows.append((f"C{sem}X-{sec}", faculty, sem, f"C{sem}Y-{sec}", faculty, sem,
                         f"C{sem}Z-{sec}", faculty, sem, f"C{sem}X-{sec}", faculty, sem,
                         f"C{sem}Y-{sec}", faculty, sem, "BB-1"))
    return _notice_text(title, rows)


def _odd_text(title="BBA Semester-1, Semester-3, Semester-5 Time Table"):
    rows = []
    for sem in ("1", "3", "5"):
        for sec in "ABCD":
            rows.append((f"C{sem}X-{sec}", "Anand V", sem, f"C{sem}Y-{sec}", "Anand V", sem,
                         f"C{sem}Z-{sec}", "Anand V", sem, f"C{sem}X-{sec}", "Anand V", sem,
                         f"C{sem}Y-{sec}", "Anand V", sem, "BB-1"))
    return _notice_text(title, rows)


def _notice(notice_id, title, text, when, program="Bachelor of Business Administration"):
    return SimpleNamespace(notice_id=notice_id, title=title, cleaned_text=text,
                           portal_date=when, source_program=program, processing_status="done")


class _FakeQuery:
    def __init__(self, notices):
        self._notices = notices

    def filter(self, *_args, **_kwargs):
        return self

    def order_by(self, *_args, **_kwargs):
        return self

    def limit(self, *_args, **_kwargs):
        return self

    def all(self):
        return sorted(self._notices, key=lambda n: (n.portal_date, n.notice_id), reverse=True)


class _FakeSession:
    def __init__(self, notices):
        self._notices = notices

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False

    def query(self, *_args, **_kwargs):
        return _FakeQuery(self._notices)


@pytest.fixture
def notices_db(monkeypatch):
    stored: list = []
    monkeypatch.setattr(ts, "SessionLocal", lambda: _FakeSession(stored))
    return stored


def _subjects(sem, section="A"):
    return [{"abbr": f"C{sem}{x}", "section": section} for x in "XYZ"]


def test_odd_semester_student_never_gets_the_even_semester_notice(notices_db):
    notices_db.append(_notice(1, _COMBINED_TITLE, _even_text(), date(2026, 12, 19)))
    for sem in (1, 3, 5):
        assert ts._find_latest_timetable_notice(
            _subjects(sem), student_program="Bachelor of Business Administration", student_sem=sem,
        ) is None
        assert ts._find_any_timetable_notice("Bachelor of Business Administration", sem) is None


def test_combined_notice_reaches_programs_named_in_its_title(notices_db):
    notices_db.append(_notice(1, _COMBINED_TITLE, _even_text(), date(2026, 12, 19)))
    for program in ("B.Sc Psychology", "BA(Economics)", "BSc(Economics & Data Science)",
                    "Bachelor of Commerce"):
        found = ts._find_latest_timetable_notice(_subjects(4), student_program=program, student_sem=4)
        assert found is not None and found.notice_id == 1, program
    for program in ("BCA", "BBA-LLB (Hons)", "Faculty of Science & Technology", "B.Sc"):
        assert ts._find_latest_timetable_notice(
            _subjects(4), student_program=program, student_sem=4) is None, program


def test_previous_term_notice_is_not_used_after_the_term_changes(notices_db):
    notices_db.append(_notice(1, "BBA Semester-1, Semester-3, Semester-5 Time Table",
                              _odd_text(), date(2026, 7, 10)))
    notices_db.append(_notice(2, _COMBINED_TITLE, _even_text(), date(2026, 12, 19)))
    program = "Bachelor of Business Administration"
    # Registry still says Sem 5 (last login was last term): show nothing.
    assert ts._find_latest_timetable_notice(_subjects(5), student_program=program, student_sem=5) is None
    found = ts._find_latest_timetable_notice(_subjects(6), student_program=program, student_sem=6)
    assert found.notice_id == 2


def test_odd_term_notice_is_used_before_the_term_changes(notices_db):
    notices_db.append(_notice(1, "BBA Semester-1, Semester-3, Semester-5 Time Table",
                              _odd_text(), date(2026, 7, 10)))
    found = ts._find_latest_timetable_notice(
        _subjects(5), student_program="Bachelor of Business Administration", student_sem=5)
    assert found.notice_id == 1


def test_latest_revision_for_the_students_semester_wins(notices_db):
    notices_db.append(_notice(1, _COMBINED_TITLE.replace("Revised ", ""), _even_text(), date(2026, 12, 14)))
    notices_db.append(_notice(2, _COMBINED_TITLE, _even_text(faculty="New Faculty"), date(2026, 12, 19)))
    # A newer notice for Semester-6 only must not hide the Sem 4 timetable.
    sem6_rows = [r for r in _even_text().split("\n") if "| 6 |" in r]
    notices_db.append(_notice(3, "BBA Semester-6 Revised Time Table",
                              "BBA Semester-6 Revised Time Table\n" + _HEADER + "\n".join(sem6_rows),
                              date(2026, 12, 21)))
    program = "Bachelor of Business Administration"
    assert ts._find_latest_timetable_notice(_subjects(4), student_program=program, student_sem=4).notice_id == 2
    assert ts._find_latest_timetable_notice(_subjects(6), student_program=program, student_sem=6).notice_id == 3
