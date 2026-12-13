from colleges.cmr.parsers.attendance import (
    ParsedProfile,
    parse_attendance,
    parse_cumulative,
    parse_profile,
    parse_profile_identity,
    parse_semesters,
)
from colleges.cmr.parsers.calendar import parse_calendar
from colleges.cmr.parsers.marks import parse_marks
from colleges.cmr.parsers.exams import parse_exam_list, parse_mid_exam_detail

__all__ = [
    "ParsedProfile",
    "parse_attendance",
    "parse_cumulative",
    "parse_profile",
    "parse_profile_identity",
    "parse_semesters",
    "parse_calendar",
    "parse_marks",
    "parse_exam_list",
    "parse_mid_exam_detail",
]
