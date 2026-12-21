"""
Timetable Service — Parses timetable notices and returns personalized schedules.

Finds the latest timetable notice, parses the stored text into a structured
schedule, and filters rows matching the student's enrolled subjects.
"""

import io
import logging
import re
from datetime import datetime

import pdfplumber

from db.models.notice import Notice
from db.session import SessionLocal
from services.session_store import session_store

logger = logging.getLogger(__name__)

# Cache parsed timetables to avoid re-downloading PDFs on every request
_timetable_cache: dict[int, dict] = {}  # notice_id -> {parsed_at, schedule}

# Increment this whenever the parser or subject matching logic changes so stale
# cache entries are dropped.
_PARSER_VERSION = 14

_ROMAN_VALUES = {
    'I': 1, 'II': 2, 'III': 3, 'IV': 4, 'V': 5, 'VI': 6,
    'VII': 7, 'VIII': 8, 'IX': 9, 'X': 10, 'XI': 11, 'XII': 12,
}


def _clean_faculty(value) -> str:
    """Hide empty spreadsheet/PDF placeholders instead of naming them as faculty."""
    faculty = str(value or "").strip()
    return "" if faculty.upper() in {"0", "-", "—", "N/A", "NA"} else faculty


def _semester_number(value) -> int | None:
    """
    Parse a semester number from a label or timetable cell.

    Handles "5", "V", "Semester - V", "Sem 5", "5th Semester", "SEM-III".
    Returns None when no semester can be identified. Four-digit years such as
    "2025-26" are never treated as a semester.
    """
    if value is None:
        return None
    s = str(value).strip().upper()
    if not s:
        return None

    def _to_int(token: str) -> int | None:
        if token.isdigit():
            n = int(token)
            return n if 1 <= n <= 12 else None
        return _ROMAN_VALUES.get(token)

    # Whole value is a bare number or Roman numeral ("5", "V")
    n = _to_int(s)
    if n is not None:
        return n
    # "Semester - V", "Sem 5", "SEM-III"
    m = re.search(r'\bSEM(?:ESTER)?\b\.?\s*[-:]?\s*([IVX]+|\d{1,2})\b', s)
    if m:
        n = _to_int(m.group(1))
        if n is not None:
            return n
    # "5th Semester", "3rd Sem", "V Semester"
    m = re.search(r'\b(\d{1,2})(?:ST|ND|RD|TH)?\s*SEM', s) or re.search(r'\b([IVX]+)\s+SEM', s)
    if m:
        return _to_int(m.group(1))
    return None


def _resolve_student_semester(record, semester_id: str | None = None) -> int | None:
    """
    Return the student's semester number (e.g. 5), or None if unknown.

    semester_id is the portal's dropdown option value (e.g. "10" for
    "Semester - V"), NOT the semester number, so it is only used to look up
    the matching label from the semester list the scraper already fetched.
    """
    if semester_id:
        sid = str(semester_id).strip()
        scraper = getattr(record, 'scraper', None)
        cache = getattr(scraper, '_attendance_cache', None) or {}
        for entry in list(cache.values()):
            try:
                _expires, payload = entry
            except (TypeError, ValueError):
                continue
            for sem in (payload or {}).get('semesters') or []:
                if str(sem.get('id', '')).strip() == sid:
                    n = _semester_number(sem.get('label'))
                    if n is not None:
                        return n

    n = _semester_number(getattr(record, 'selected_semester_label', None))
    if n is not None:
        return n

    # Attendance rows rarely carry a semester, but use it when present
    from collections import Counter
    row_sems = Counter(
        _semester_number(r.get('semester') or r.get('sem'))
        for r in (getattr(record, 'cached_attendance_rows', None) or [])
    )
    row_sems.pop(None, None)
    if row_sems:
        return row_sems.most_common(1)[0][0]
    return None


def _registry_semester(roll_number: str | None) -> int | None:
    """Semester number stored for the student at their last login, or None."""
    if not roll_number:
        return None
    try:
        from db.models.student_registry import StudentRegistry
        with SessionLocal() as db:
            row = db.query(StudentRegistry.current_semester).filter(
                StudentRegistry.roll_number == str(roll_number).strip().upper()
            ).one_or_none()
        return _semester_number(row.current_semester) if row else None
    except Exception:
        logger.warning("Timetable: could not read registry semester for %s", roll_number, exc_info=True)
        return None


def _filter_to_semester(classes: list[dict], student_sem: int | None,
                        confirmed_courses: set[str] | None = None) -> list[dict]:
    """
    Keep classes for the student's semester.

    Entries with a blank semester cell are kept only for courses already
    confirmed from the student's own subjects. If the schedule has no
    semester data at all, or student_sem is unknown, classes are returned as-is.
    """
    if student_sem is None:
        return classes
    if not any(_semester_number(c.get('semester')) for c in classes):
        return classes
    confirmed = {c.upper() for c in (confirmed_courses or set())}
    return [
        c for c in classes
        if _semester_number(c.get('semester')) == student_sem
        or (not _semester_number(c.get('semester'))
            and c.get('course', '').upper() in confirmed)
    ]


def _match_coverage(my_classes: list[dict], student_subjects: list[dict]) -> float:
    """Fraction of the student's distinct subjects that appear in my_classes."""
    wanted = {s.get('abbr', '').upper() for s in student_subjects if s.get('abbr')}
    if not wanted:
        return 0.0
    got = {c.get('course', '').upper() for c in my_classes}
    return len(wanted & got) / len(wanted)


# Expand beyond the student's own subjects only when fewer than this fraction
# matched. Expanding when matching mostly worked pulls in other specializations'
# electives that share the same section (e.g. BBA Sem 5 section L).
_EXPANSION_COVERAGE_THRESHOLD = 0.5


def get_personalized_timetable(token: str, semester_id: str | None = None) -> dict | None:
    """
    Get the student's personalized timetable.
    Returns structured schedule data or None if no timetable available.
    """
    record = session_store.get(token)
    if record is None:
        raise PermissionError("Session expired")

    # Resolve student program for notice filtering.
    # Try student_registry first (persistent), then fall back to the in-session
    # program values set at login. This ensures BCA/BTech students never see
    # BBA timetables even if they haven't been stored in the registry yet.
    from services.notice_service import get_student_program as _get_program
    student_program = (
        _get_program(record.roll_number)
        or record.program_full
        or record.program_sn
    )

    # The student's actual semester number (e.g. 5), derived from the portal
    # semester label. Used to keep other semesters out of multi-semester notices.
    student_sem = _resolve_student_semester(record, semester_id)
    logger.info("Timetable: student semester=%s (semester_id=%s, label=%r)",
                student_sem, semester_id, getattr(record, 'selected_semester_label', None))

    # 1. First pass: resolve subjects using cached data (no portal needed).
    #    We try with whatever cached_subjects we have to find a matching notice.
    initial_subjects = record.cached_subjects or []

    # 2. Find the timetable notice that best matches the student.
    #    If we have no subjects yet, grab any timetable notice so we can build
    #    the lookup and then fetch attendance properly.
    matched_notice = (
        _find_latest_timetable_notice(
            initial_subjects,
            roll_number=record.roll_number,
            student_program=student_program,
            student_sem=student_sem,
        )
        if initial_subjects
        else _find_any_timetable_notice(student_program=student_program, student_sem=student_sem)
    )
    if not matched_notice:
        logger.warning("Timetable: no timetable notice found in DB")
        return None

    # 3. Build abbr lookup from the matched notice's embedded subject table.
    #    This maps course codes/full names → short timetable abbrs.
    abbr_lookup = _build_abbr_lookup(matched_notice.cleaned_text or "", student_sem)
    logger.info("Timetable: notice=%d lookup_size=%d semester_id=%s",
                matched_notice.notice_id, len(abbr_lookup), semester_id)

    # 4. Resolve student subjects — tries cached raw rows first, then portal fetch,
    #    then falls back to existing cached_subjects.
    student_subjects = _resolve_subjects(record, semester_id, abbr_lookup)
    logger.info("Timetable: resolved %d subjects: %s",
                len(student_subjects), [s['abbr'] for s in student_subjects])
    if not student_subjects:
        return None

    # 5. Re-find the best matching notice now that we have resolved subjects.
    #    This is important when the initial notice was a fallback (e.g. wrong semester).
    best_notice = _find_latest_timetable_notice(
        student_subjects,
        roll_number=record.roll_number,
        student_program=student_program,
        student_sem=student_sem,
    ) or matched_notice

    # If the best notice changed, rebuild the lookup with the correct notice.
    if best_notice.notice_id != matched_notice.notice_id:
        abbr_lookup = _build_abbr_lookup(best_notice.cleaned_text or "", student_sem)
        if abbr_lookup:
            resolved = _resolve_subjects(record, semester_id, abbr_lookup)
            if resolved:
                student_subjects = resolved

    # 6. Parse the timetable schedule from stored text (no network needed)
    schedule = _get_parsed_schedule(best_notice, record)
    if not schedule:
        logger.warning("Timetable: failed to parse schedule from notice %d", best_notice.notice_id)
        return None

    my_classes, student_subjects = _build_student_classes(schedule, student_subjects, student_sem)
    if not my_classes:
        return None

    # 7. Organise by day
    days_order = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    by_day = {day: [] for day in days_order}
    for cls in my_classes:
        day = cls.get("day", "")
        if day in by_day:
            by_day[day].append(cls)

    for day in by_day:
        by_day[day].sort(key=lambda c: c.get("time_sort", ""))

    by_day = {day: classes for day, classes in by_day.items() if classes}
    if not by_day:
        return None

    # Persist student's resolved subjects for background scheduler use
    try:
        import json
        from db.models.push_subscription import PushSubscription
        subjects_json = json.dumps(student_subjects)
        with SessionLocal() as db_sess:
            from sqlalchemy import func as _func
            db_sess.query(PushSubscription).filter(
                _func.upper(_func.trim(PushSubscription.roll_number)) == record.roll_number.strip().upper()
            ).update({"cached_subjects_json": subjects_json, "has_timetable": True}, synchronize_session=False)
            db_sess.commit()
    except Exception:
        pass  # Non-critical — don't fail timetable response

    return {
        "noticeTitle": best_notice.title,
        "noticeDate": best_notice.portal_date.isoformat() if best_notice.portal_date else None,
        "noticeId": best_notice.notice_id,
        "schedule": by_day,
        "totalClasses": len(my_classes),
        "subjects": [s["abbr"] for s in student_subjects],
    }



def _build_student_classes(
    schedule: list[dict],
    student_subjects: list[dict],
    student_sem: int | None,
) -> tuple[list[dict], list[dict]]:
    """
    Match the schedule to the student and return (classes, subjects).

    1. Match the student's own subjects, then drop other semesters.
    2. Only when fewer than half of the student's subjects matched, expand to
       every class in the student's section and semester. Expanding when
       matching mostly worked adds other groups' electives.
       Expansion also needs two matched subjects (or the student's only one),
       and never adds another student's language classes.
    3. Never guess a semester. If the notice has several semesters and the
       student's semester is unknown, the semester most of their subjects
       appear in is used; if that is unclear, nothing is returned.
    """
    from collections import Counter

    own_abbrs = {s.get('abbr', '').upper() for s in student_subjects if s.get('abbr')}

    # Sections A-M exist in every semester of a combined notice, so without a
    # semester the student's codes could pull classes from several semesters.
    # Use the semester their subjects point to; if they point nowhere or to
    # two semesters equally, show nothing rather than a mixed timetable.
    schedule_sems = {_semester_number(c.get('semester')) for c in schedule} - {None}
    if student_sem is None and len(schedule_sems) > 1:
        student_sem = _infer_student_semester(schedule, student_subjects)
        if student_sem is None:
            logger.info("Timetable: semester unknown in a multi-semester notice; not guessing")
            return [], student_subjects

    my_classes, batch_disambiguation_applied = _match_student_classes_with_flag(schedule, student_subjects)
    my_classes = _filter_to_semester(my_classes, student_sem, own_abbrs)

    # Portal and timetable sometimes use different codes for the same subject
    # (portal "IESE" vs timetable "ESE"). Resolve those before deciding
    # whether the match is complete.
    aliased = _resolve_abbr_aliases(schedule, student_subjects, my_classes, student_sem)
    if any(s.get("portal_abbr") for s in aliased):
        student_subjects = aliased
        own_abbrs = {s.get('abbr', '').upper() for s in student_subjects if s.get('abbr')}
        my_classes, batch_disambiguation_applied = _match_student_classes_with_flag(schedule, student_subjects)
        my_classes = _filter_to_semester(my_classes, student_sem, own_abbrs)

    logger.info("Timetable: matched %d classes from %d schedule entries (sem=%s)",
                len(my_classes), len(schedule), student_sem)

    if _match_coverage(my_classes, student_subjects) >= _EXPANSION_COVERAGE_THRESHOLD:
        return my_classes, student_subjects
    if batch_disambiguation_applied:
        return my_classes, student_subjects

    # Expanding to the whole section needs evidence that the student is in
    # that section this semester: at least two of their subjects matched (or
    # their only subject). Stale subjects from an earlier semester match
    # little or nothing and must not pull in a full section's timetable.
    matched_courses = {c.get('course', '').upper() for c in my_classes}
    if len(matched_courses) < min(2, len(own_abbrs)) or not matched_courses:
        return my_classes, student_subjects

    expand_sem = student_sem

    # 2a. Infer the full subject set from the matched classes' section.
    if my_classes:
        augmented = [
            s for s in _infer_full_subjects_from_schedule(schedule, my_classes)
            if not _is_language_course(s['abbr']) or s['abbr'].upper() in own_abbrs
        ]
        if len(augmented) > len(student_subjects):
            aug_classes = _match_student_classes(schedule, augmented)
            aug_classes = _filter_to_semester(aug_classes, expand_sem, own_abbrs)
            if len(aug_classes) > len(my_classes):
                logger.info("Timetable: augmented %d → %d classes via schedule inference",
                            len(my_classes), len(aug_classes))
                my_classes, student_subjects = aug_classes, augmented

    # 2b. Section fallback: every class for the student's section and semester.
    sections = Counter(s.get('section', '').upper() for s in student_subjects if s.get('section'))
    if not sections:
        return my_classes, student_subjects
    student_section = sections.most_common(1)[0][0]
    section_classes = [
        cls for cls in schedule
        if _btech_section_matches(cls.get('section', ''), student_section)
    ]
    confirmed = own_abbrs | {c.get('course', '').upper() for c in my_classes}
    section_classes = _filter_to_semester(section_classes, expand_sem, confirmed)
    # A section's language classes belong to whoever chose that language;
    # keep only the student's own.
    section_classes = [
        c for c in section_classes
        if not _is_language_course(c.get('course', ''))
        or c.get('course', '').upper() in confirmed
    ]

    if len(section_classes) > len(my_classes):
        logger.info("Timetable: section fallback expanded %d → %d classes for section=%s sem=%s",
                    len(my_classes), len(section_classes), student_section, expand_sem)
        my_classes = section_classes
        student_subjects = list({
            f"{c['course']}-{c['section']}": {'abbr': c['course'], 'section': c['section']}
            for c in my_classes
        }.values())
    return my_classes, student_subjects


def _infer_student_semester(schedule: list[dict], student_subjects: list[dict]) -> int | None:
    """
    The semester in which most of the student's subjects appear, or None when
    none match or two semesters tie.
    """
    from collections import defaultdict
    matched = _match_student_classes(schedule, student_subjects)
    aliased = _resolve_abbr_aliases(schedule, student_subjects, matched, None)
    if any(s.get("portal_abbr") for s in aliased):
        matched = _match_student_classes(schedule, aliased)
    per_sem: dict[int, set[str]] = defaultdict(set)
    for c in matched:
        n = _semester_number(c.get("semester"))
        if n is not None:
            per_sem[n].add(c.get("course", "").upper())
    if not per_sem:
        return None
    ranked = sorted(per_sem.items(), key=lambda kv: len(kv[1]), reverse=True)
    if len(ranked) > 1 and len(ranked[0][1]) == len(ranked[1][1]):
        return None
    return ranked[0][0]


def _resolve_subjects(record, semester_id: str | None, abbr_lookup: dict[str, str]) -> list[dict]:
    """
    Return the student's (abbr, section) pairs, applying abbr_lookup to resolve
    blank or code-based abbreviations.

    Resolution order:
    1. Re-resolve from cached raw attendance rows (no network — works even with stale session)
    2. Fetch fresh attendance from portal (catches semester switches, populates rows cache)
    3. Return existing cached_subjects as-is (last resort)
    """
    # Re-resolve from cached raw rows — fastest path, no network needed.
    # Uses getattr so old in-memory sessions (missing the field) degrade gracefully.
    cached_rows = getattr(record, "cached_attendance_rows", None) or []
    logger.info("Timetable _resolve_subjects: cached_rows=%d cached_subjects=%d semester_id=%s",
                len(cached_rows), len(record.cached_subjects), semester_id)
    if cached_rows:
        subjects = _extract_subjects(cached_rows, abbr_lookup)
        if subjects:
            record.cached_subjects = subjects
            return subjects

    # No cached rows (old session or first request) — fetch from portal.
    fetch_sem = semester_id  # try requested semester first, then default
    for sem in [fetch_sem, None] if fetch_sem else [None]:
        try:
            data = record.scraper.fetch_attendance_for_semester(semester_id=sem)
            rows = data.get("attendance", [])
            if rows:
                record.cached_attendance_rows = list(rows)
                subjects = _extract_subjects(rows, abbr_lookup)
                if subjects:
                    record.cached_subjects = subjects
                    return subjects
        except Exception:
            pass

    # Last resort: cached_subjects as-is (may have incomplete abbrs from login)
    if record.cached_subjects:
        return record.cached_subjects

    return []


def _infer_full_subjects_from_schedule(schedule: list[dict], matched_classes: list[dict]) -> list[dict]:
    """
    When the attendance data only gave us a partial subject list (e.g. only one subject),
    use the timetable itself to infer the full subject set.

    Strategy: from the matched classes, determine the student's section (and semester
    if available), then collect ALL unique courses for that section from the schedule.
    Works even when the semester field is blank (older PDF format).
    """
    if not matched_classes:
        return []

    from collections import Counter
    sem_counts = Counter(c['semester'] for c in matched_classes if c['semester'])
    section_counts = Counter(c['section'] for c in matched_classes if c['section'])

    if not section_counts:
        return []

    student_section = max(section_counts, key=section_counts.get)
    student_sem = max(sem_counts, key=sem_counts.get) if sem_counts else ""

    # Collect all unique courses for this section (+ semester if available)
    if student_sem:
        # Primary: exact semester match
        inferred = sorted(set(
            e['course'] for e in schedule
            if e['section'] == student_section and e['semester'] == student_sem
        ))
        # Also include entries with blank semester (garbled PDF cell) for this
        # section — but ONLY if the course is in the student's known subjects
        # (i.e. portal confirmed the student takes it) to avoid pulling in
        # unrelated courses whose semester was also garbled.
        known_abbrs = {e['course'].upper() for e in matched_classes}
        blank_sem_courses = sorted(set(
            e['course'] for e in schedule
            if e['section'] == student_section
            and not e['semester']
            and e['course'].upper() in known_abbrs
        ))
        if blank_sem_courses:
            inferred = sorted(set(inferred) | set(blank_sem_courses))
    else:
        # No semester info in this notice format — match by section alone.
        # Cap at 10 to avoid returning every course in the timetable for
        # multi-semester notices that don't have a semester column.
        all_for_section = sorted(set(
            e['course'] for e in schedule
            if e['section'] == student_section
        ))
        # If there are too many (>10), this notice likely combines multiple
        # semesters with the same section labels — skip inference to avoid
        # showing wrong classes. The user will need to have attendance data.
        if len(all_for_section) > 10:
            return []
        inferred = all_for_section

    if not inferred:
        return []

    return [{'abbr': course, 'section': student_section} for course in inferred]


def _match_student_classes(schedule: list[dict], student_subjects: list[dict]) -> list[dict]:
    """Match schedule entries to the student's enrolled subjects. Returns the matched classes."""
    return _match_student_classes_with_flag(schedule, student_subjects)[0]


def _match_student_classes_with_flag(schedule: list[dict], student_subjects: list[dict]) -> tuple[list[dict], bool]:
    """
    Match schedule entries to student's enrolled subjects.
    Returns: (matched_classes, batch_disambiguation_applied)
    """
    if not student_subjects:
        return [], False

    # Build lookup: exact ABBR-SECTION keys
    lookup = set()
    abbr_set = set()
    section_set = set()
    for subj in student_subjects:
        key = f"{subj['abbr']}-{subj['section']}".upper()
        lookup.add(key)
        abbr_set.add(subj['abbr'].upper())
        section_set.add(subj['section'].upper())

    # Primary match: exact ABBR-SECTION
    my_classes = [cls for cls in schedule if cls.get("course_key", "").upper() in lookup]

    # BATCH DISAMBIGUATION: a section split across rooms lists the same
    # subject twice in one slot (e.g. two groups of BBA Sem 5 Section L).
    # Only then keep one copy: the one in the room most of the student's
    # classes use. Different subjects in the same slot are a clash in the
    # published timetable and are all kept, so no real class is hidden.
    # (The old rule ran whenever a student had more than 1.5 classes per
    # subject per week, which is almost always, and dropped real classes.)
    from collections import Counter as _Counter, defaultdict as _defaultdict
    batch_disambiguation_applied = False
    slot_groups: dict[tuple, list[dict]] = _defaultdict(list)
    for cls in my_classes:
        # Same code and section in two semesters are different classes.
        slot_groups[(cls.get('day', ''), cls.get('time_sort', ''),
                     cls.get('course_key', '').upper(),
                     _semester_number(cls.get('semester')))].append(cls)
    if any(len(group) > 1 for group in slot_groups.values()):
        room_counts = _Counter(c.get('room', '') for c in my_classes if c.get('room'))
        my_classes = [
            group[0] if len(group) == 1
            else max(group, key=lambda c: room_counts.get(c.get('room', ''), 0))
            for group in slot_groups.values()
        ]
        batch_disambiguation_applied = True
        logger.info("Timetable: removed duplicate same-subject classes, kept %d", len(my_classes))

    # Secondary match: abbr matches + section fuzzy match using _btech_section_matches
    # This handles cases like student="ACC" vs timetable="A (G-16)"
    matched_abbrs = set(cls.get("course", "").upper() for cls in my_classes)
    unmatched_abbrs = abbr_set - matched_abbrs

    if unmatched_abbrs:
        for cls in schedule:
            course = cls.get("course", "").upper()
            if course not in unmatched_abbrs:
                continue
            cls_section = cls.get("section", "")
            # Use smart section matching — handles "ACC"→"A (G-16)", "CSE-A"→"A", etc.
            if any(_btech_section_matches(cls_section, s) for s in section_set):
                my_classes.append(cls)

    # If exact + smart section match fails, try abbr-only but ONLY if sections
    # also match across the full abbr_set (prevents cross-section contamination)
    if not my_classes:
        # Find which schedule sections contain ANY of the student's abbrs
        section_abbr_counts = {}
        for cls in schedule:
            course = cls.get("course", "").upper()
            sec = cls.get("section", "")
            if course in abbr_set:
                key = sec
                section_abbr_counts[key] = section_abbr_counts.get(key, 0) + 1

        if section_abbr_counts:
            # Pick the section with the most abbr matches (best candidate)
            best_section = max(section_abbr_counts, key=section_abbr_counts.get)
            best_count = section_abbr_counts[best_section]

            # Only use abbr-only if we matched at least half the student's abbrs
            # AND the best section matches via _btech_section_matches
            if (best_count >= max(1, len(abbr_set) // 2) and
                    any(_btech_section_matches(best_section, s) for s in section_set)):
                my_classes = [
                    cls for cls in schedule
                    if cls.get("course", "").upper() in abbr_set
                    and cls.get("section", "") == best_section
                ]

    # Language course matching (for BBA/B.Com — IMIL/FML → MLH/MLT/MLS etc.)
    if my_classes:
        sem_counts: dict[str, int] = {}
        for cls in my_classes:
            s = cls.get("semester", "").strip()
            if s:
                sem_counts[s] = sem_counts.get(s, 0) + 1
        student_sem = max(sem_counts, key=sem_counts.get) if sem_counts else ""

        GENERIC_LANGUAGE_CODES = {"IMIL", "FML"}
        SPECIFIC_LANGUAGE_PREFIXES = ("MLH", "MLT", "MLS", "MLK", "MLM", "MLE")

        student_language_section = None
        for subj in student_subjects:
            if subj["abbr"].upper() in GENERIC_LANGUAGE_CODES:
                student_language_section = subj["section"].upper()
                break

        if student_language_section and student_sem:
            for cls in schedule:
                if cls.get("course_key", "").upper() in lookup:
                    continue
                course = cls.get("course", "").upper()
                section = cls.get("section", "").upper()
                sem = cls.get("semester", "").strip()
                if (section == student_language_section
                        and sem == student_sem
                        and any(course.startswith(p) for p in SPECIFIC_LANGUAGE_PREFIXES)):
                    my_classes.append(cls)

    return my_classes, batch_disambiguation_applied


def _load_student_subjects(record, semester_id: str | None = None) -> list[dict]:
    """Return cached subjects, refreshing from the requested semester when provided."""
    if semester_id:
        try:
            data = record.scraper.fetch_attendance_for_semester(semester_id=semester_id)
            subjects = _extract_subjects(data.get("attendance", []))
            if subjects:
                record.cached_subjects = subjects
                return subjects
        except Exception:
            pass

    if record.cached_subjects:
        return record.cached_subjects

    # Subjects not cached yet (race condition on first load). Fetch inline.
    try:
        data = record.scraper.fetch_attendance_for_semester()
        subjects = _extract_subjects(data.get("attendance", []))
        if subjects:
            record.cached_subjects = subjects
            return subjects
    except Exception:
        pass

    return []


def _extract_subjects(attendance_rows: list[dict], abbr_lookup: dict[str, str] | None = None) -> list[dict]:
    """
    Extract (abbr, section) pairs from attendance rows.

    The portal's attendance table sometimes returns a course code (e.g. 'SHIS460')
    or full course name in the course_abbr column instead of the short timetable
    abbreviation (e.g. 'CSCL').  When abbr_lookup is provided (built from the
    timetable notice's subject table), it is used to resolve codes/names → abbrs.
    
    The section comes from the portal (the "Section" box on each attendance
    card, or the "Sec" column on the old table). A row without a section uses
    the student's most common section from their other rows. A section is
    never guessed: "L" used to be the default, but L is a real BBA section,
    so every student without a parsed section was shown section L's classes.
    """
    from collections import Counter
    known_sections = Counter(
        str(r.get("section", "")).strip().upper()
        for r in attendance_rows
        if str(r.get("section", "")).strip()
    )
    default_section = known_sections.most_common(1)[0][0] if known_sections else ""

    subjects = []
    for item in attendance_rows:
        raw_abbr = str(item.get("course_abbr", "")).strip().upper()
        section = str(item.get("section", "")).strip().upper() or default_section

        abbr = raw_abbr

        # Always attempt lookup resolution when abbr_lookup is available.
        # The portal may return abbreviations that differ from the timetable's
        # short names (e.g. attendance says "BE" but timetable uses "BEE", or
        # attendance returns a course code like "SHIS460" instead of "CSCL").
        if abbr_lookup:
            # Try raw_abbr as a key, then the full subject name, then the course code
            resolved = (
                abbr_lookup.get(abbr)
                or abbr_lookup.get(_lookup_key(item.get("subject")))
                or abbr_lookup.get(_lookup_key(item.get("code")))
            )
            if resolved:
                abbr = resolved

        if abbr and section:
            subject = {"abbr": abbr, "section": section}
            name = str(item.get("subject", "")).strip()
            if name:
                subject["name"] = name  # used to resolve abbreviation mismatches
            subjects.append(subject)
    return subjects


_NAME_STOPWORDS = {"OF", "AND", "TO", "THE", "IN", "FOR", "&", "-", "WITH", "ON", "A", "AN"}


def _abbr_alias_matches(student_abbr: str, student_name: str, course: str) -> bool:
    """
    True when a timetable course code is plausibly the same subject as the
    portal's abbreviation, e.g. portal "IESE" (Introduction to Entrepreneurship
    & Startup Ecosystem) vs timetable "ESE".
    """
    a, c = student_abbr.upper(), course.upper()
    if not a or not c or a == c:
        return False
    if len(c) >= 2 and len(a) >= 2 and (c in a or a in c):
        return True

    # Some BBA timetable codes insert one or two distinguishing letters while
    # preserving the portal abbreviation in order: BL -> BUL, LCM -> LSCM,
    # PM -> PJM. Accept that shape only when both ends agree and the candidate
    # is at most two letters longer. _resolve_abbr_aliases still requires this
    # to be the only candidate in the student's section and semester.
    candidate_chars = iter(c)
    is_ordered_subsequence = (
        len(a) >= 2
        and len(c) > len(a)
        and len(c) - len(a) <= 2
        and a[0] == c[0]
        and a[-1] == c[-1]
        and all(char in candidate_chars for char in a)
    )
    if is_ordered_subsequence:
        return True

    words = [w for w in re.split(r'[\s/,&\-]+', (student_name or "").upper()) if w]
    initials = "".join(w[0] for w in words if w not in _NAME_STOPWORDS and w[0].isalnum())
    return len(c) >= 2 and len(initials) >= 2 and (c == initials or (len(c) >= 3 and c in initials))


_LANGUAGE_LETTERS = {
    "HINDI": "H", "TELUGU": "T", "SANSKRIT": "S", "SANSCKRIT": "S",
    "KANNADA": "K", "MARATHI": "M", "MALAYALAM": "M",
}


def _is_language_course(course: str) -> bool:
    """Timetable code of one specific language: IMLH, IMLS, IMLT, MLH, ..."""
    return bool(re.fullmatch(r'I?ML[A-Z]', (course or '').upper()))


def _is_generic_language(abbr: str, name: str) -> bool:
    """Portal language subject that does not say which language ("IMIL", "... Language (SWAYAM)")."""
    return abbr.upper() == "IMIL" or "MODERN INDIAN LANGUAGE" in (name or "").upper()


def _language_candidates(name: str, pool: set[str]) -> list[str]:
    """
    Timetable language courses (IMLH, IMLS, IMLT, MLH, ...) the student's
    language section offers. If the portal name names the language, only that
    one is kept. The caller uses the result only when exactly one remains.
    """
    courses = sorted(c for c in pool if _is_language_course(c))
    named = {letter for word, letter in _LANGUAGE_LETTERS.items() if word in (name or "").upper()}
    if named:
        courses = [c for c in courses if c[-1] in named]
    return courses


def _resolve_abbr_aliases(
    schedule: list[dict],
    student_subjects: list[dict],
    matched_classes: list[dict],
    student_sem: int | None,
) -> list[dict]:
    """
    Map student subjects that matched no class to a timetable course with a
    different code in the same section and semester. A mapping is used only
    when exactly one course fits, so a wrong elective is never pulled in.
    """
    matched_courses = {c.get("course", "").upper() for c in matched_classes}
    # Aliases are guesses. Make them only when at least one subject matched
    # exactly, which confirms the student's section and semester. Subjects
    # from an earlier semester match nothing exactly, and a loose alias
    # (portal "IPS" Political Science -> timetable "IPSY2" Psychology) would
    # then show another course's classes.
    if not matched_courses:
        return student_subjects
    own_abbrs = {s.get("abbr", "").upper() for s in student_subjects}
    resolved = []
    taken: set[str] = set()
    for subj in student_subjects:
        abbr = subj.get("abbr", "").upper()
        section = subj.get("section", "")
        if abbr in matched_courses or not section:
            resolved.append(subj)
            continue
        pool = {
            c.get("course", "").upper()
            for c in schedule
            if _btech_section_matches(c.get("section", ""), section)
            and (student_sem is None
                 or _semester_number(c.get("semester")) in (None, student_sem))
        } - matched_courses - own_abbrs - taken
        if _is_generic_language(abbr, subj.get("name", "")):
            candidates = _language_candidates(subj.get("name", ""), pool)
        else:
            candidates = sorted(
                course for course in pool
                if _abbr_alias_matches(abbr, subj.get("name", ""), course)
            )
        if len(candidates) == 1:
            taken.add(candidates[0])
            logger.info("Timetable: resolved portal abbr %s -> timetable course %s (section %s)",
                        abbr, candidates[0], section)
            resolved.append({**subj, "abbr": candidates[0], "portal_abbr": abbr})
        else:
            resolved.append(subj)
    return resolved


def _lookup_key(value) -> str:
    """Normalise a course code or name for abbr_lookup ("Principles of  Economics")."""
    return re.sub(r'\s+', ' ', str(value or "")).strip().rstrip('~').strip().upper()


def _build_abbr_lookup(notice_text: str, student_sem: int | None = None) -> dict[str, str]:
    """
    Parse the subject lookup table embedded in timetable notice text.

    Two layouts are published:
      5 columns: Semester | Sname (abbr) | Code | Course name | Program
      7 columns: Semester | Code | Course | Sname | Program | Stream | Course No

    Returns a dict mapping both code and course name → abbr (uppercased) so
    attendance data (which may have a subject code or full name) can be
    resolved to the short timetable abbreviation. With student_sem, only that
    semester's rows are used. A key that names different abbrs (programs
    reuse course codes, e.g. SHAE407 is IMLH, IMLS and IMLT) is left out.
    """
    if "|" not in (notice_text or ""):
        return {}

    candidates: dict[str, set[str]] = {}
    for line in notice_text.split("\n"):
        if not line.startswith("|"):
            continue
        cells = [c.strip() for c in line.split("|")[1:-1]]
        if len(cells) == 5:
            sem, abbr, code, name, _program = cells
        elif len(cells) == 7:
            sem, code, name, abbr, _program, _stream, _course_no = cells
        else:
            continue
        if not sem.isdigit() or not abbr or not re.fullmatch(r'[A-Za-z][A-Za-z0-9]{1,7}', abbr):
            continue
        if student_sem is not None and int(sem) != student_sem:
            continue
        for key in (_lookup_key(code), _lookup_key(name)):
            if key:
                candidates.setdefault(key, set()).add(abbr.upper())
    return {key: next(iter(abbrs)) for key, abbrs in candidates.items() if len(abbrs) == 1}

def _load_student_subjects_with_lookup(record, semester_id: str | None, abbr_lookup: dict[str, str]) -> list[dict]:
    """
    Fetch attendance and resolve abbrs using the provided lookup.
    Always re-fetches from the portal (or attendance cache) — does not return
    stale cached_subjects as-is, because those may be incomplete.
    """
    # Try the specific requested semester first
    if semester_id:
        try:
            data = record.scraper.fetch_attendance_for_semester(semester_id=semester_id)
            subjects = _extract_subjects(data.get("attendance", []), abbr_lookup)
            if subjects:
                record.cached_subjects = subjects
                return subjects
        except Exception:
            pass

    # Fall back to default semester fetch with lookup applied
    try:
        data = record.scraper.fetch_attendance_for_semester()
        subjects = _extract_subjects(data.get("attendance", []), abbr_lookup)
        if subjects:
            record.cached_subjects = subjects
            return subjects
    except Exception:
        pass

    return []


def _parse_schedule_from_notice_text(text: str) -> list[dict]:
    """
    Parse a schedule from a notice's stored cleaned_text, trying all known formats.

    _parse_timetable_from_text handles BBA/B.Com pipe-delimited ASCII tables.
    _parse_btech_timetable handles B.Tech/BCA/B.Sc Section:-header + S1–S9 slot format.
    _parse_law_timetable handles Law/Session-based format.
    JSON array: student-uploaded schedules stored by _persist_uploaded_timetable_notice.

    This unified helper is used wherever we need to probe whether a notice contains
    a parseable class timetable (notice discovery, candidate listing, cache check).
    """
    # Fast path: student-uploaded schedule stored as JSON
    if text.lstrip().startswith('['):
        try:
            import json as _json
            parsed = _json.loads(text)
            if isinstance(parsed, list) and parsed and isinstance(parsed[0], dict) and 'day' in parsed[0]:
                return parsed
        except Exception:
            pass
    # Fast path: BBA/B.Com ASCII table format
    result = _parse_timetable_from_text(text)
    if result:
        return result

    # B.Tech / BCA / B.Sc: Section: headers + S1–S9 slot rows
    if re.search(r'\bSection\s*[:\-]', text, re.IGNORECASE) and re.search(r'\bS\s*1\b', text):
        result = _parse_btech_timetable([], text, student_section=None)
        if result:
            return result

    # Law / Session format: SESSION 1 column headers + (FacultyName) cells
    if re.search(r'\bSESSION\s*\d\b', text, re.IGNORECASE) and re.search(r'\([A-Z][a-z]', text):
        result = _parse_law_timetable([], text, student_section=None)
        if result:
            return result

    return []


_notice_parse_cache: dict[tuple[int, int], list[dict]] = {}


def _parse_notice_cached(notice: Notice) -> list[dict]:
    """Parse a notice's stored text once per (notice, text length, parser version)."""
    text = notice.cleaned_text or ""
    key = (notice.notice_id, len(text) * 1000 + _PARSER_VERSION)
    if key not in _notice_parse_cache:
        if len(_notice_parse_cache) > 2000:
            _notice_parse_cache.clear()
        _notice_parse_cache[key] = _parse_schedule_from_notice_text(text)
    return _notice_parse_cache[key]


def _find_any_timetable_notice(student_program: str | None = None,
                               student_sem: int | None = None) -> Notice | None:
    """Return the most recent regular class timetable notice without subject matching."""
    return _find_latest_timetable_notice(
        student_subjects=None, student_program=student_program, student_sem=student_sem,
    )


# A semester counts as covered by a notice only with this many class rows (or
# every row, for a small notice). One or two rows with an unreadable Sem cell
# must not make a notice look like it covers another semester.
_MIN_SEMESTER_ROWS = 6


def _covered_semesters(schedule: list[dict], title: str | None = None) -> set[int]:
    """
    Semester numbers a timetable notice is for.

    Read from the schedule's Sem column. A semester named in the title counts
    even with only a few rows. A schedule without a Sem column uses the title.
    Returns an empty set when neither says (the notice is then not filtered
    by semester).
    """
    from collections import Counter
    from services.notice_classifier import title_semester_numbers
    titled = title_semester_numbers(title or "")
    counts = Counter(_semester_number(c.get('semester')) for c in schedule)
    counts.pop(None, None)
    if not counts:
        return set(titled)
    needed = min(_MIN_SEMESTER_ROWS, max(counts.values()))
    return {sem for sem, n in counts.items() if n >= needed or sem in titled}


def _schedule_excludes_semester(schedule: list[dict], student_sem: int | None,
                                title: str | None = None) -> bool:
    """True when the notice is for known semesters and the student's is not among them."""
    if student_sem is None:
        return False
    sems = _covered_semesters(schedule, title)
    return bool(sems) and student_sem not in sems


# (student program, title wording) for programs that share one combined
# timetable notice, e.g. "BBA, B.Com, B.Sc (Psychology), BA(Economics) and
# B.Sc (Economics) Semester-2 ... Time Table". The portal posts that notice
# under one program only, so other programs are matched by the title.
_PROGRAM_TITLE_PATTERNS = [
    (re.compile(r'PSYCH'), re.compile(r'\bB\.?\s*SC\.?\s*\(?\s*PSYCH')),
    (re.compile(r'ECONOMICS\s*&\s*DATA|ECO\s*&\s*DS'), re.compile(r'\bB\.?\s*SC\.?\s*\(?\s*ECO')),
    (re.compile(r'^B\.?\s*A\.?\s*\(\s*ECO'), re.compile(r'\bB\.?\s*A\.?\s*\(\s*ECO')),
    (re.compile(r'^BACHELOR OF COMMERCE$|^B\.?\s*COM\b'), re.compile(r'\bB\.?\s*COM\b')),
    (re.compile(r'^BACHELOR OF BUSINESS ADMINISTRATION$|^BBA$'), re.compile(r'\bBBA\b(?![\s-]*LLB)')),
]
_ANY_PROGRAM_IN_TITLE = re.compile(
    r'\b(?:BBA|B\.?\s*COM|BCA|B\.?\s*TECH|B\.?\s*SC|B\.?\s*A\s*\(|LLB|B\.?\s*ARCH|MBA|M\.?\s*TECH)')


def _title_names_program(title: str | None, student_program: str | None) -> bool:
    """True when the notice title names the student's program (shared-notice programs only)."""
    program = re.sub(r'\s+', ' ', str(student_program or '')).strip().upper()
    title_upper = (title or '').upper()
    for program_re, title_re in _PROGRAM_TITLE_PATTERNS:
        if program_re.search(program):
            return bool(title_re.search(title_upper))
    return False


def _notice_serves_program(notice: Notice, student_program: str | None) -> bool:
    """
    Whether a notice can be the student's timetable.

    Notices scraped from the student's own program portal (or before program
    tracking) always qualify; another program's notice qualifies only when
    its title names the student's program.
    """
    if not student_program or not notice.source_program:
        return True
    if notice.source_program == student_program:
        return True
    return _title_names_program(notice.title, student_program)


def _is_class_timetable_title(title_upper: str) -> bool:
    """Regular class timetable title (not exam, special, summer or remedial)."""
    if not any(word in title_upper for word in ("TIMETABLE", "TIME TABLE", "TIME-TABLE")):
        return False
    blocked = ("EXAM TIMETABLE", "EXAM TIME TABLE", "EXAMINATION", "EXAM SCHEDULE",
               "MIDTERM", "MID-TERM", "MID TERM",
               "SPECIAL", "SUMMER", "REMEDIAL")
    return not any(word in title_upper for word in blocked)


def _find_latest_timetable_notice(
    student_subjects: list[dict] | None = None,
    roll_number: str | None = None,
    student_program: str | None = None,
    student_sem: int | None = None,
) -> Notice | None:
    """Find the most recent regular class timetable notice for the student.

    When student_sem is provided, a notice for other semesters is never
    returned, and neither is a notice from an earlier term: once a newer
    notice covers only semesters of the other parity (Sem 2/4/6/8 after
    Sem 1/3/5/7), the term has changed and older notices are out of date.

    When student_subjects are provided, prefer the newest timetable notice that
    actually matches the student's enrolled subjects in their semester.

    When roll_number is provided, student-uploaded notices are only considered
    if they belong to that specific student (source_program == roll_number).

    When student_program is provided, notices from another program's portal
    are skipped unless the title names the student's program (combined
    BBA/B.Com/B.Sc/BA notices). This keeps BBA timetables away from BCA/BTech
    students and vice versa.
    """
    with SessionLocal() as session:
        from sqlalchemy import or_
        base = (
            session.query(Notice)
            .filter(Notice.processing_status == "done")
            .filter(Notice.title.isnot(None))
            .order_by(Notice.portal_date.desc().nullslast(), Notice.notice_id.desc())
        )
        # Scan timetable-titled notices first. A plain "latest 300 notices"
        # window missed semester timetables published a few months earlier
        # (e.g. the Sem 1/3/5/7 timetable was the 692nd newest notice), so
        # Sem 3/5 students fell back to a newer Sem 1/7-only notice.
        notices = (
            base.filter(or_(
                Notice.title.ilike("%TIMETABLE%"),
                Notice.title.ilike("%TIME TABLE%"),
                Notice.title.ilike("%TIME-TABLE%"),
                Notice.title.ilike("[STUDENT_%"),
            ))
            .limit(300)
            .all()
        )
        # Then the newest notices of any title, for timetables posted under a
        # title without the word "timetable" (handled by the fallback below).
        seen_ids = {n.notice_id for n in notices}
        notices += [n for n in base.limit(100).all() if n.notice_id not in seen_ids]

        student_sections = {
            s.get('section', '').upper()
            for s in (student_subjects or []) if s.get('section')
        }
        own_abbrs = {s.get('abbr', '').upper() for s in (student_subjects or [])}
        # Date of the newest notice for the other term (see docstring).
        other_term_date = None
        fallback_candidate = None
        for notice in notices:
            title_upper = (notice.title or "").upper()
            # Student-uploaded timetables are stored with a special prefix.
            # Treat them as regular timetable notices for matching purposes.
            # Support both the current prefix and the legacy "[STUDENT_UPLOAD]" prefix.
            is_student_upload = (
                title_upper.startswith("[STUDENT_TIMETABLE]")
                or title_upper.startswith("[STUDENT_UPLOAD]")
            )
            # Student upload notices must only be used for their owner. With no
            # roll number there is no owner to check, so uploads are skipped.
            if is_student_upload and (
                not roll_number
                or (notice.source_program or "").strip().upper() != str(roll_number).strip().upper()
            ):
                continue
            if not is_student_upload and not _notice_serves_program(notice, student_program):
                continue
            titled = is_student_upload or _is_class_timetable_title(title_upper)
            if not titled and any(w in title_upper for w in ("TIMETABLE", "TIME TABLE", "TIME-TABLE")):
                continue  # exam / special / summer / remedial timetable
            if not notice.cleaned_text or len(notice.cleaned_text) <= 100:
                continue  # PDF not processed yet, or no content
            schedule = _parse_notice_cached(notice)
            if not schedule:
                continue

            covered = _covered_semesters(schedule, notice.title)
            if student_sem is not None and covered and student_sem not in covered:
                # A notice for other semesters only is never the student's
                # timetable. If it is a regular timetable for the other term
                # that names the student's program (or no program), every
                # older notice belongs to the previous term.
                other_term = all(sem % 2 != student_sem % 2 for sem in covered)
                names_program = (_title_names_program(notice.title, student_program)
                                 or not _ANY_PROGRAM_IN_TITLE.search(title_upper))
                if titled and not is_student_upload and other_term and names_program and notice.portal_date:
                    if other_term_date is None or notice.portal_date > other_term_date:
                        other_term_date = notice.portal_date
                continue
            if (other_term_date is not None and notice.portal_date
                    and notice.portal_date < other_term_date):
                continue  # from an earlier term

            if not titled:
                # A schedule posted without "timetable" in its title is only
                # used when no titled timetable fits.
                if fallback_candidate is None:
                    fallback_candidate = notice
                continue

            if not student_subjects:
                return notice

            # Primary: subject-based match in the student's semester
            matched_classes = _match_student_classes(schedule, student_subjects)
            matched_classes = _filter_to_semester(matched_classes, student_sem, own_abbrs)
            if matched_classes:
                return notice

            # Secondary: the notice has the student's section in their
            # semester even if the abbreviations don't align yet. This keeps
            # the latest timetable preferred over older ones.
            if student_sections:
                sem_rows = _filter_to_semester(schedule, student_sem, set())
                if any(
                    _btech_section_matches(cls.get('section', ''), sec)
                    for cls in sem_rows
                    for sec in student_sections
                ):
                    return notice

            # No match for this notice — remember as fallback
            if fallback_candidate is None:
                fallback_candidate = notice

        if fallback_candidate is not None:
            if (other_term_date is not None and fallback_candidate.portal_date
                    and fallback_candidate.portal_date < other_term_date):
                return None
            return fallback_candidate

    return None


def _get_parsed_schedule(notice: Notice, record) -> list[dict] | None:
    """Parse timetable into structured class list. Uses stored text first, falls back to PDF download."""
    notice_id = notice.notice_id

    # Check cache
    if notice_id in _timetable_cache:
        cached = _timetable_cache[notice_id]
        # Invalidate if the cached schedule has any old incorrect time strings,
        # or if it was built by an older parser version.
        OLD_WRONG_TIMES = {"3:10 – 4:00 PM", "3:50 – 4:40 PM", "12:15 – 1:05 PM",
                           "2:00 – 2:50 PM", "2:55 – 3:45 PM"}
        has_old_time = any(
            e.get("time") in OLD_WRONG_TIMES
            for e in cached.get("schedule", [])
        )
        is_stale_version = cached.get("parser_version", 1) < _PARSER_VERSION
        # Cache for 1 hour
        if (not has_old_time and not is_stale_version
                and (datetime.utcnow() - cached["parsed_at"]).total_seconds() < 3600):
            return cached["schedule"]

    # Try parsing from stored text (no network needed)
    if notice.cleaned_text and len(notice.cleaned_text) > 100:
        schedule = _parse_notice_cached(notice)
        if schedule:
            _timetable_cache[notice_id] = {
                "parsed_at": datetime.utcnow(),
                "schedule": schedule,
                "parser_version": _PARSER_VERSION,
            }
            return schedule

    # Fallback: download and parse PDF (requires live portal session)
    try:
        scraper = record.scraper
        pdf_url = f"{scraper.base_url.rstrip('/')}/{notice.pdf_url_path}"

        with record.scraper_lock:
            r = scraper.session.get(pdf_url, timeout=20)

        if r.status_code != 200:
            logger.warning("Timetable PDF download failed (notice %d): HTTP %d", notice_id, r.status_code)
            return None

        schedule = _parse_timetable_pdf(io.BytesIO(r.content))
        if schedule:
            _timetable_cache[notice_id] = {
                "parsed_at": datetime.utcnow(),
                "schedule": schedule,
                "parser_version": _PARSER_VERSION,
            }
        return schedule
    except Exception as exc:
        logger.warning("Failed to parse timetable PDF (notice %d): %s", notice_id, exc)
        return None


def _fill_missing_semesters(classes: list[dict]) -> None:
    """
    Give a class with an unreadable Sem cell the semester its other rows have.

    Uses the same COURSE-SECTION first, then the same course anywhere in the
    notice. A value is filled only when those rows agree on one semester, so a
    course taught in two semesters keeps its blank cell.
    """
    from collections import defaultdict
    by_key: dict[str, set[int]] = defaultdict(set)
    by_course: dict[str, set[int]] = defaultdict(set)
    for c in classes:
        n = _semester_number(c.get("semester"))
        if n is not None:
            by_key[c.get("course_key", "").upper()].add(n)
            by_course[c.get("course", "").upper()].add(n)
    for c in classes:
        if _semester_number(c.get("semester")) is not None:
            continue
        sems = by_key.get(c.get("course_key", "").upper()) or by_course.get(c.get("course", "").upper())
        if sems and len(sems) == 1:
            c["semester"] = str(next(iter(sems)))


def _parse_timetable_from_text(text: str) -> list[dict]:
    """
    Parse timetable from the stored ASCII-table text produced by notice_processor's
    _rows_to_ascii_table().

    Supports two layouts:

    Layout A — Old format (one combined table, TIME in first column):
      [0] TIME  [1..3] Mon(Course|Faculty|Sem) ... [16] Room

    Layout B — BBA/B.Com multi-page format (this is the current PDF format):
      Each PDF page = one time slot.  The page's non-table text contains the time
      string, e.g.  "09.30 AM to 10.20 AM".  The table itself has NO time column:
        [0] Course  [1] Faculty Name  [2] Sem  ... [15] Room
      Columns repeat: 3 data columns per day × 5 days = 15 data cols + 1 room col.
      The header row contains "Course" and "Faculty Name" but NOT "TIME".

    Subject-lookup lines (pages 8–10 of the PDF):
      | 1 | EEC | SHAE403 | Effective English... | BBA |
      These are NOT class entries — they're parsed by _build_abbr_lookup separately
      and must be skipped here to avoid polluting the schedule.
    """
    days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
    PAGE_TIME_SLOTS = [
        "9:30 – 10:20 AM",
        "10:25 – 11:15 AM",
        "11:20 AM – 12:10 PM",
        "12:20 – 1:10 PM",
        "1:15 – 2:05 PM",
        "2:10 – 3:00 PM",
        "3:10 – 4:00 PM",
    ]

    # Map raw time strings from non-table text → slot index
    # Handles "09.30 AM to 10.20 AM", "10.25 AM to 11.15 AM", etc.
    _TIME_TEXT_TO_SLOT = [
        (re.compile(r'9[.:]30', re.IGNORECASE), 0),
        (re.compile(r'10[.:]25', re.IGNORECASE), 1),
        (re.compile(r'11[.:]20', re.IGNORECASE), 2),
        (re.compile(r'12[.:]20', re.IGNORECASE), 3),
        (re.compile(r'(?:1[.:]15|13[.:]15)', re.IGNORECASE), 4),
        (re.compile(r'(?:2[.:]10|14[.:]10)', re.IGNORECASE), 5),
        (re.compile(r'(?:3[.:]10|15[.:]10)', re.IGNORECASE), 6),
    ]

    course_pattern = re.compile(r'^([A-Z][A-Z0-9]{1,6})-([A-Z0-9]{1,4})$')
    # Psychology codes are printed in mixed case ("Ipsy-M", "IPsy2-S").
    mixed_case_course_pattern = re.compile(r'^([A-Z][A-Za-z0-9]{1,6})-([A-Z0-9]{1,4})$')
    ROOM_PREFIXES = {'BB', 'CR', 'LT', 'LH', 'CL', 'SH', 'FR'}

    # Start time (24h) of each PAGE_TIME_SLOTS entry
    _SLOT_STARTS = [(9, 30), (10, 25), (11, 20), (12, 20), (13, 15), (14, 10), (15, 10)]
    _TIME_RANGE_RE = re.compile(
        r'(\d{1,2})[.:](\d{2})\s*([AP])\.?\s*M\.?\s*TO\s*(\d{1,2})[.:](\d{2})', re.IGNORECASE)

    def _slot_from_time_text(raw: str) -> int | None:
        """
        Map a TIME-column text such as "09.30 AM to 10.20 AM" to a slot index.
        The BBA PDFs print this text rotated, so it is extracted in reverse
        character order ("MA02.01 ot MA 03.90"); both orders are tried.
        """
        compact = re.sub(r'\s+', '', raw or '')
        for candidate in (compact, compact[::-1]):
            m = _TIME_RANGE_RE.search(candidate)
            if not m:
                continue
            hour, minute, ampm = int(m.group(1)), int(m.group(2)), m.group(3).upper()
            if ampm == 'P' and hour < 12:
                hour += 12
            if (hour, minute) in _SLOT_STARTS:
                return _SLOT_STARTS.index((hour, minute))
        return None

    def _decode_block_slots(all_lines: list[str]) -> list[int] | None:
        """
        Return the slot index of every TIME-header block, in order, decoded
        from the block's TIME column text. Returns None unless every block
        decodes, so a partly readable PDF keeps the page-order fallback.
        """
        blocks: list[str] = []
        current: list[str] | None = None
        for raw_line in all_lines:
            if not raw_line.startswith("|"):
                continue
            row = [c.strip() for c in raw_line.split("|")[1:-1]]
            if not row:
                continue
            row_upper = " ".join(row).upper()
            if sum(1 for c in row if any(d in c.upper() for d in DAY_NAME_MAP)) >= 3:
                continue  # date header row
            if "TIME" in row_upper and ("COURSE" in row_upper or "FACULTY" in row_upper):
                if current is not None:
                    blocks.append(" ".join(current))
                current = []
                continue
            if current is not None and row[0]:
                current.append(row[0])
        if current is not None:
            blocks.append(" ".join(current))
        if not blocks:
            return None
        slots = [_slot_from_time_text(b) for b in blocks]
        if any(s is None for s in slots):
            return None
        return slots

    def _clean_sem(sem_raw: str) -> str:
        """
        Extract the semester from a raw Sem cell.

        Long faculty names overflow into the Sem cell in the PDF text, e.g.
        "i L4ath" (…Madhav|i L|4|ath…), "DDY2" or "A6". The semester is then
        the only number in the cell. A Roman numeral is accepted only as the
        whole cell, so overflow text starting with "i" is never read as Sem I.
        """
        cell = (sem_raw or "").strip()
        if not cell:
            return ""
        digit_match = re.match(r'^(\d{1,2})\b', cell)
        if digit_match:
            return digit_match.group(1)
        if re.fullmatch(r'(?:VIII|VII|VI|IV|IX|V|III|II|I|X)', cell):
            return cell
        numbers = {n for n in re.findall(r'(?<!\d)(\d{1,2})(?!\d)', cell) if 1 <= int(n) <= 12}
        return numbers.pop() if len(numbers) == 1 else ""

    def _strip_overflow(cell: str) -> str:
        """Drop lowercase letters that overflowed from the previous cell ("aDSP-I", "aCR-21")."""
        return re.sub(r'^[a-z]{1,3}(?=[A-Z])', '', (cell or "").strip())

    def _extract_course(course_raw: str) -> tuple[str, str] | None:
        """
        Parse 'COURSE-SECTION' from a cell value.
        Returns (course, section) or None if it doesn't look like a class entry.
        Mixed-case codes such as "Ipsy-M" or "SPsy-S" are returned uppercased.
        """
        course_raw = _strip_overflow(course_raw)
        if not course_raw:
            return None
        m = course_pattern.match(course_raw) or mixed_case_course_pattern.match(course_raw)
        if not m:
            m = re.search(r'\b([A-Z][A-Z0-9]{1,6})-([A-Z0-9]{1,4})\b', course_raw)
        if not m:
            return None
        course, section = m.group(1).upper(), m.group(2)
        # Reject room codes masquerading as course-section (BB-4, CR-17, etc.)
        if course in ROOM_PREFIXES and re.match(r'^\d+$', section):
            return None
        return course, section

    # ── ASCII table parser ──────────────────────────────────────────────────────
    if "|" not in text:
        # No ASCII table — jump straight to plain-text fallback
        pass
    else:
        all_classes = []
        slot_idx = -1   # index into PAGE_TIME_SLOTS
        in_bba_mode = False   # True once we detect the BBA no-TIME-column format

        lines = text.split('\n')

        # ── Detect actual day order from the date header row ──────────────────
        # BBA timetables often start on Thursday (e.g. "Thursday, 24 September ...
        # Friday, 25 September ... Monday, 28 September ..."), not Monday.
        # Scan for a pipe row containing weekday names with dates and extract order.
        DAY_NAME_MAP = {
            'MONDAY': 'Monday', 'TUESDAY': 'Tuesday', 'WEDNESDAY': 'Wednesday',
            'THURSDAY': 'Thursday', 'FRIDAY': 'Friday', 'SATURDAY': 'Saturday',
        }
        detected_days = []
        for scan_line in lines[:30]:  # header is always in the first ~30 lines
            if not scan_line.startswith('|'):
                continue
            cells_scan = [c.strip() for c in scan_line.split('|')[1:-1]]
            found = []
            for cell in cells_scan:
                upper = cell.upper()
                for day_key, day_val in DAY_NAME_MAP.items():
                    if day_key in upper:
                        found.append(day_val)
                        break
            # Valid day-header: has at least 3 distinct day names
            if len(set(found)) >= 3:
                # Deduplicate while preserving order (Thu may appear twice for a week)
                seen_days = set()
                for d in found:
                    if d not in seen_days:
                        detected_days.append(d)
                        seen_days.add(d)
                break
        # Use detected day order if found, else fall back to Mon–Fri default
        if detected_days:
            # If the week PDF has 6 columns (Thu 24 Sep, Fri, Mon, Tue, Wed, Thu 1 Oct),
            # the detected_days will be [Thursday, Friday, Monday, Tuesday, Wednesday]
            # after dedup. We need to process 6 data columns but map them correctly:
            # col 1 (Thu 24) → skip (use col 16 as canonical Thursday)
            # col 4 (Fri) → Friday
            # col 7 (Mon) → Monday
            # col 10 (Tue) → Tuesday
            # col 13 (Wed) → Wednesday
            # col 16 (Thu 1 Oct) → Thursday (canonical, most recent)
            #
            # The parser processes cells positionally in groups of 3. With 6 columns
            # the mapping is day_idx 0→col1, 1→col4, 2→col7, 3→col10, 4→col13, (5→col16 if days has 6)
            # To skip col 1 (Thu 24 Sep) and use col 16 (Thu 1 Oct), we rearrange days:
            # Use sentinel None for col 1, then Fri, Mon, Tue, Wed, Thu for cols 4,7,10,13,16
            if detected_days[0] == "Thursday" and len(detected_days) >= 5:
                # Rescan header to count total columns
                raw_day_count = 0
                for scan_line in lines[:30]:
                    if not scan_line.startswith('|'):
                        continue
                    cells_scan = [c.strip() for c in scan_line.split('|')[1:-1]]
                    count_in_row = sum(1 for c in cells_scan if any(k in c.upper() for k in DAY_NAME_MAP))
                    if count_in_row >= 3:
                        raw_day_count = count_in_row
                        break
                if raw_day_count >= 6:
                    # 6-column week starting Thursday: skip col 1 (Thu 24), use col 16 (Thu 1 Oct)
                    # Map: [None, Friday, Monday, Tuesday, Wednesday, Thursday]
                    days = [None, "Friday", "Monday", "Tuesday", "Wednesday", "Thursday"]
                else:
                    days = detected_days
            else:
                days = detected_days
            logger.debug("Timetable parser: detected day order from header: %s", days)
        # else: days stays as the default ["Monday", ..., "Friday"]

        line_no = 0
        seen_date_headers = set()  # track which date-header groups we've seen
        pending_slot_advance = True   # True initially so the first TIME header always fires
        _accumulated_time_hint = ""   # collects garbled TIME column text for slot inference

        # Build a slot-jump map: when detected day order starts with non-Monday,
        # the BBA timetable skips certain standard slots (e.g. 11:20 AM, 1:15 PM).
        # Map: 4-page BBA timetable with 6 cols → actual slot indices are 0,1,3,6
        # (skipping 11:20 AM slot 2, 1:15 PM slot 4, and 2:10 PM slot 5).
        # PAGE_TIME_SLOTS: 0=9:30, 1=10:25, 2=11:20, 3=12:20, 4=1:15, 5=2:10, 6=3:10
        # BBA 4-page uses:    9:30,  10:25,          12:20,          2:10, 3:10
        # Wait — need to check: is last slot 2:10 or 3:10?
        # From PDF analysis: pages = 9:30, 10:25, 12:20, 3:10 (page 4 is 3:10, not 2:10)
        _bba_6col_slot_sequence = [0, 1, 3, 6]   # 9:30, 10:25, 12:20, 3:10
        _slot_advance_count = -1   # how many times slot has actually advanced (-1 = not started)

        # Real slot of each TIME block, read from the block's TIME column.
        # A BBA page holds two blocks (e.g. 9:30 and 10:25), so page order
        # alone mislabels every second block. Used only if every block decodes.
        _decoded_slots = _decode_block_slots(lines)
        _block_no = -1
        _block_has_time_col = False   # current block's first column is TIME
        if _decoded_slots is not None:
            logger.info("Timetable parser: slot times read from PDF: %s",
                        [PAGE_TIME_SLOTS[i] for i in _decoded_slots])
        while line_no < len(lines):
            line = lines[line_no]
            line_no += 1

            # ── Non-table text: look for time-slot labels (BBA format) ──────
            # The notice_processor writes non-table page text before the table.
            # For BBA PDFs this contains e.g. "09.30 AM to 10.20 AM".
            if not line.startswith("|"):
                for pat, idx in _TIME_TEXT_TO_SLOT:
                    if pat.search(line):
                        slot_idx = idx
                        in_bba_mode = True
                        break
                continue

            # ── Pipe-delimited table row ─────────────────────────────────────
            cells = [c.strip() for c in line.split("|")[1:-1]]
            if not cells:
                continue

            joined = " ".join(cells).upper()

            # Detect page-boundary date rows (e.g. "Thursday, 24 September | | | Friday, 25...")
            # These signal that a new time slot page is starting — set pending advance flag.
            date_cell_count = sum(1 for c in cells if any(d in c.upper() for d in DAY_NAME_MAP))
            if date_cell_count >= 3:
                pending_slot_advance = True
                continue

            # ── Header detection ─────────────────────────────────────────────
            # Layout A header: contains "TIME" AND ("COURSE" OR "FACULTY")
            # Layout B header: contains "COURSE" AND "FACULTY NAME" but NOT "TIME"
            has_time_col = "TIME" in joined
            has_course_col = "COURSE" in joined
            has_faculty_col = "FACULTY" in joined or "FACULTY NAME" in joined

            # Skip the subject-lookup table rows (Sem | Sname | Code | Course | Program)
            # These appear on pages 8-10 and look like: | 1 | EEC | SHAE403 | ... | BBA |
            # Detect: first cell is a pure number (semester), second cell is a short abbr (2-5 chars)
            if (len(cells) >= 5
                    and re.match(r'^\d{1,2}$', cells[0])
                    and re.match(r'^[A-Z][A-Z0-9]{1,6}$', cells[1])
                    and len(cells[2]) >= 6  # course code like SHAE403
                    and not re.search(r'-[A-Z]$', cells[1])):  # not a COURSE-SECTION
                continue

            if has_time_col and (has_course_col or has_faculty_col):
                _block_has_time_col = bool(cells) and cells[0].strip().upper() == "TIME"
                if _decoded_slots is not None:
                    _block_no += 1
                    slot_idx = (_decoded_slots[_block_no] if _block_no < len(_decoded_slots)
                                else slot_idx + 1)
                    pending_slot_advance = False
                    in_bba_mode = False
                    continue
                # Layout A: TIME header row — advance slot ONLY if a fresh page
                # date-header was seen since the last advance.
                # This prevents duplicate TIME rows on the same page from double-counting.
                if in_bba_mode:
                    in_bba_mode = False
                elif pending_slot_advance:
                    _slot_advance_count += 1
                    # If days were detected and don't start on Monday, this is a BBA
                    # 6-column weekly timetable — use the known slot sequence instead
                    # of sequential slot_idx (which would hit 11:20 AM incorrectly).
                    if detected_days and detected_days[0] != "Monday" and len(detected_days) >= 5:
                        if _slot_advance_count < len(_bba_6col_slot_sequence):
                            slot_idx = _bba_6col_slot_sequence[_slot_advance_count]
                        else:
                            slot_idx += 1  # fallback for extra pages
                    else:
                        slot_idx += 1
                    pending_slot_advance = False
                    _accumulated_time_hint = ""
                continue

            if (not has_time_col) and has_course_col and has_faculty_col:
                # Layout B: BBA format header — slot_idx already set from non-table text
                # If we haven't seen a time label yet, increment as fallback counter
                if not in_bba_mode:
                    slot_idx += 1
                continue  # skip header row — don't parse it as data

            # ── Data row ─────────────────────────────────────────────────────
            if slot_idx < 0:
                continue  # no slot established yet

            time_slot = PAGE_TIME_SLOTS[slot_idx] if slot_idx < len(PAGE_TIME_SLOTS) else f"Period {slot_idx + 1}"
            time_sort = f"{slot_idx:02d}"

            # Detect Layout A (first cell is a time value or blank) vs Layout B
            first_cell = cells[0] if cells else ""
            time_in_first = re.search(r'\d{1,2}[:.]\d{2}', first_cell)

            if _block_has_time_col:
                # The header's first column is TIME, so cells[0] is always the
                # TIME cell. In BBA PDFs it holds fragments of rotated text
                # ("MA", "02.", "t M") that must not be read as class data.
                data_cells = cells[1:]
            elif time_in_first:
                # Layout A, time-keyed row: first cell IS the time
                raw_time = first_cell
                for pat, idx in _TIME_TEXT_TO_SLOT:
                    if pat.search(raw_time):
                        slot_idx = idx
                        break
                time_slot = PAGE_TIME_SLOTS[slot_idx] if slot_idx < len(PAGE_TIME_SLOTS) else first_cell
                time_sort = f"{slot_idx:02d}"
                data_cells = cells[1:]
            elif not first_cell:
                # Layout A, blank TIME cell — data starts at cell[1]
                data_cells = cells[1:]
            else:
                # Layout B: no TIME column at all — all cells are data
                data_cells = list(cells)

            # Room is the last cell if it matches a room code pattern (BB-1, CR-13, LH-2)
            # Room codes: 1–4 alpha chars, hyphen, digits only.
            room = ""
            if data_cells:
                last = _strip_overflow(data_cells[-1])
                if last and re.match(r'^[A-Z]{1,4}-\d+$', last):
                    room = last
                    data_cells = data_cells[:-1]

            # Pad to a multiple of 3 (5 days × 3 cols = 15 expected)
            while len(data_cells) % 3 != 0:
                data_cells.append("")

            # Parse groups of 3 per day: (course-section, faculty, sem)
            day_idx = 0
            i = 0
            while i < len(data_cells) and day_idx < len(days):
                course_raw = data_cells[i].strip()
                faculty    = _clean_faculty(data_cells[i + 1] if i + 1 < len(data_cells) else "")
                sem_raw    = data_cells[i + 2].strip() if i + 2 < len(data_cells) else ""
                sem        = _clean_sem(sem_raw)

                # Skip columns mapped to None (e.g. first Thursday in a Thu-Fri-Mon-...-Thu week)
                if days[day_idx] is not None:
                    parsed = _extract_course(course_raw)
                    if parsed:
                        course, section = parsed
                        all_classes.append({
                            "day":        days[day_idx],
                            "time":       time_slot,
                            "time_sort":  time_sort,
                            "course_key": f"{course}-{section}",
                            "course":     course,
                            "section":    section,
                            "faculty":    faculty,
                            "semester":   sem,
                            "room":       room,
                        })

                day_idx += 1
                i += 3

        if all_classes:
            _fill_missing_semesters(all_classes)
            logger.info("Timetable ASCII parser: extracted %d entries (bba_mode=%s)",
                        len(all_classes), in_bba_mode)
            return all_classes

    # ── Plain-text fallback (when ASCII table not present) ─────────────────────
    # Some notices may store timetable as plain multi-space-aligned text.
    all_classes = []
    slot_idx = -1
    broad_course_pat = re.compile(r'\b([A-Z][A-Z0-9]{1,6})-([A-Z0-9]{1,4})\b')
    room_prefixes = ('LT', 'CR', 'BB', 'CL', 'SH', 'FR', 'SR', 'FEC', 'BEC', 'LH')

    for line in text.split('\n'):
        line = line.strip()
        if not line:
            continue
        line_upper = line.upper()

        if ("TIME" in line_upper or "PERIOD" in line_upper) and ("COURSE" in line_upper or "FACULTY" in line_upper):
            slot_idx += 1
            continue

        if slot_idx < 0:
            continue
        if "TIMETABLE" in line_upper or "TIME TABLE" in line_upper:
            continue

        matches = broad_course_pat.findall(line)
        course_matches = [(c, s) for c, s in matches
                          if not (c in room_prefixes and (s.isdigit() or len(s) <= 2))]
        if len(course_matches) < 2:
            continue

        room = ""
        if matches:
            last_c, last_s = matches[-1]
            if last_c in room_prefixes:
                room = f"{last_c}-{last_s}"

        time_slot = PAGE_TIME_SLOTS[slot_idx] if slot_idx < len(PAGE_TIME_SLOTS) else f"Period {slot_idx + 1}"
        time_sort = f"{slot_idx:02d}"

        for day_idx, (course, section) in enumerate(course_matches[:5]):
            if day_idx >= len(days):
                break
            all_classes.append({
                "day": days[day_idx],
                "time": time_slot,
                "time_sort": time_sort,
                "course_key": f"{course}-{section}",
                "course": course,
                "section": section,
                "faculty": "",
                "semester": "",
                "room": room,
            })

    logger.info("Timetable plain-text fallback: extracted %d entries across %d slots", len(all_classes), slot_idx + 1)
    return all_classes


def _parse_timetable_pdf(pdf_bytes: io.BytesIO, student_section: str | None = None, student_year: str = "", student_dept: str = "") -> list[dict]:
    """
    Parse a timetable PDF and return a flat list of class entries.

    Auto-detects format by inspecting the first parseable table:
      - B.Tech/BCA/B.Sc: "Section: X" header + S1-S9 slot row → _parse_btech_pdf_tables
      - Law/Session: "SESSION 1" column headers → _parse_law_timetable
      - BBA/B.Com: page-per-slot, groups of 3 cols per day → _parse_bba_timetable_pdf

    student_section: portal attendance section (e.g. "A", "ACC", "BCA-A") used to
    filter to only the student's section block.
    """
    with pdfplumber.open(pdf_bytes) as pdf:
        all_tables = []
        all_text_parts = []
        for page in pdf.pages:
            tbls = page.extract_tables()
            all_tables.extend(tbls or [])
            try:
                all_text_parts.append(page.extract_text() or "")
            except Exception:
                pass

    full_text = "\n".join(all_text_parts)

    # ── Format detection ────────────────────────────────────────────────────
    # Law: "SESSION 1" column + "(FacultyName)" in cells
    has_session = bool(re.search(r'\bSESSION\s*\d\b', full_text, re.IGNORECASE))
    has_paren_fac = bool(re.search(r'\([A-Z][a-z]', full_text))

    # B.Tech: "Section:" headers + "S1 S2 S3" slot row
    has_section_header = bool(re.search(r'\bSection\s*[:\-]', full_text, re.IGNORECASE))
    has_slot_row = bool(re.search(r'\bS1\b.*\bS2\b', full_text[:2000]))

    if has_session and has_paren_fac and not has_section_header:
        logger.info("Timetable PDF: Law/Session format")
        return _parse_law_timetable(all_tables, full_text, student_section)

    if has_section_header and (has_slot_row or all_tables):
        logger.info("Timetable PDF: B.Tech/Grid format")
        result = _parse_btech_pdf_tables(all_tables, student_section, student_year=student_year, student_dept=student_dept)
        if result:
            return result

    # BBA-style fallback
    logger.info("Timetable PDF: BBA/legacy format")
    pdf_bytes.seek(0)
    return _parse_bba_timetable_pdf(pdf_bytes, student_section)


def _parse_btech_pdf_tables(
    all_tables: list,
    student_section: str | None = None,
    student_year: str = "",
    student_dept: str = "",
) -> list[dict]:
    """
    Parse B.Tech / BCA / B.Sc timetable from pdfplumber-extracted tables.

    Fixed layout (confirmed from actual PDF inspection):
      Row 0 or 1: Section header in col 0 or col 1
      Slot row:   col 0=blank, col 1=S1, col 2=S2, col 3=S3, col 4=S4,
                  col 5=S5, col 6=S6, col 7=S7, col 8=S8, col 9=S9,
                  col 10=S#, col 11=Course, col 12=Faculty
      Day rows:   col 0=Day, col 1=S1, col 2=S2, col 3=S3, col 4=S4,
                  col 5=LUNCH(L/U/N/C/H), col 6=S5, col 7=S6, col 8=S7, col 9=S8,
                  col 10=S#, col 11=Course, col 12=Faculty
      Faculty:    always at col 10 (S#), col 11 (Course), col 12 (Faculty name)
    """
    # Day slot column → time string (col 5 = LUNCH, skipped)
    COL_TIME: dict[int, tuple[str, str]] = {
        1: ("9:30 – 10:20 AM",     "01"),
        2: ("10:20 – 11:10 AM",    "02"),
        3: ("11:25 AM – 12:15 PM", "03"),
        4: ("12:15 – 1:05 PM",     "04"),
        # col 5 = LUNCH — always skipped
        6: ("1:45 – 2:35 PM",      "05"),
        7: ("2:35 – 3:25 PM",      "06"),
        8: ("3:25 – 4:15 PM",      "07"),
        9: ("4:15 – 5:05 PM",      "08"),
    }

    DAYS_MAP = {
        "MON": "Monday", "TUE": "Tuesday", "WED": "Wednesday",
        "THU": "Thursday", "FRI": "Friday", "SAT": "Saturday",
    }

    NON_CLASS = {
        "", "L", "U", "N", "C", "H", "LUNCH", "BREAK", "TEA",
        "LIBRARY", "PS-1", "PS-2", "PS-III", "PS1", "PS2",
        "-", "—", "ACTIVITY",
    }

    def c(v) -> str:
        return (v or "").strip() if isinstance(v, str) else ("" if v is None else str(v).strip())

    def extract_section(text: str) -> str:
        m = re.search(
            r'Section\s*[:\-]?\s*([A-Z][A-Z0-9.()\-\s]*?)(?:\s+Year|\s+Dept|\s+Room|\s*$)',
            text, re.IGNORECASE
        )
        return m.group(1).strip() if m else ""

    def extract_room(text: str) -> str:
        m = re.search(r'\(([A-Z][A-Z0-9\-]+)\)', text)
        return m.group(1) if m else ""

    def clean_course(raw: str) -> str:
        if not raw:
            return ""
        r = raw.strip()
        if r.startswith('<') or r.endswith('->'):
            return ""
        # Remove lab suffixes first (before any other cleanup):
        # "IMP_BCA B_Lab(213)" → "IMP", "ADBM_LAB(215)" → "ADBM"
        # "ML(R319)" → "ML", "C Project(R317)" → "C PROJECT"
        # Strip lab/room suffixes: "IMP_BCA B_Lab(213)"→"IMP", "ML(R319)"→"ML"
        c_val = re.sub(r'[_\-][A-Z0-9\s]*(?:Lab|LAB|lab|L\d)[^A-Z]*$', '', r, flags=re.IGNORECASE)
        c_val = re.sub(r'_[A-Z].*$', '', c_val)  # strip any remaining _WORD suffix
        c_val = re.sub(r'\([^)]*\)', '', c_val).strip()
        c_val = re.sub(r'\s+\d.*$', '', c_val).strip()  # remove trailing room numbers
        c_val = c_val.upper().strip()
        # Allow valid course chars including & and /
        c_val = re.sub(r'[^A-Z0-9&/\- ]', '', c_val).strip('- ')
        # Collapse spaces (e.g. "C PROJECT" might be a valid subject abbreviation)
        c_val = re.sub(r'\s+', ' ', c_val).strip()
        # Reject multi-word strings that look like room labels
        if len(c_val.split()) > 2:
            return ""
        return c_val

    all_classes: list[dict] = []

    for table in all_tables:
        if not table or len(table) < 3:
            continue

        # ── Find section header row (row 0 or row 1) ────────────────────
        header_text = ""
        for ri in range(min(3, len(table))):
            row = table[ri]
            if not row:
                continue
            # Header can be in col 0 or col 1
            for ci in (0, 1):
                if ci < len(row):
                    v = c(row[ci])
                    if "Section" in v:
                        header_text = v
                        break
            if header_text:
                break

        if not header_text:
            continue

        section_id = extract_section(header_text)
        if not section_id:
            continue
        room = extract_room(header_text)
        # Extract year from header: "Year: II" → "II"
        pdf_year = _extract_pdf_year(header_text)
        # Extract dept: "Dept.:CSE,AI" → "CSE,AI", "Dept:AI&DS" → "AI&DS"
        pdf_dept = _extract_pdf_dept(header_text)

        # ── Apply section filter ─────────────────────────────────────────
        if student_section and not _btech_section_matches(
                section_id, student_section,
                pdf_year=pdf_year, student_year=student_year):
            continue
        # Dept filter — only applied when caller passes student_dept
        if student_dept and not _dept_matches(pdf_dept, student_dept):
            continue

        # ── Find slot header row (first row with S1 in col 1) ───────────
        slot_row_idx = None
        for ri, row in enumerate(table):
            if not row or len(row) < 3:
                continue
            if c(row[1] if len(row) > 1 else "").upper() in ("S1", "S 1"):
                slot_row_idx = ri
                break

        if slot_row_idx is None:
            continue

        # ── Build faculty lookup from col 10/11/12 of each row ──────────
        # Faculty columns are always at fixed positions 10, 11, 12
        FAC_S_COL = 10   # S# column
        FAC_C_COL = 11   # Course column
        FAC_N_COL = 12   # Faculty name column

        faculty_lookup: dict[str, str] = {}
        for row in table:
            if not row or len(row) <= FAC_N_COL:
                continue
            s_num = c(row[FAC_S_COL])
            course_name = c(row[FAC_C_COL]).upper()
            fac_name = c(row[FAC_N_COL])
            if s_num.isdigit() and course_name and fac_name:
                # Clean course name (remove lab noise)
                course_clean = re.sub(r'[^A-Z0-9&/\-]', '', course_name).strip('- ')
                if course_clean:
                    faculty_lookup[course_clean] = fac_name

        # ── Determine column time map based on actual slot count ─────────
        slot_row = table[slot_row_idx]
        slot_col_count = sum(
            1 for ci in range(1, min(10, len(slot_row)))
            if re.match(r'^[Ss]\s*\d+$', c(slot_row[ci]))
        )

        if slot_col_count >= 8:
            # Full format: 9 slots with lunch at col 5
            col_time_map = dict(COL_TIME)
        else:
            # Short format (ECE/ME/some special sections): no fixed lunch col
            times = list(COL_TIME.values())
            col_time_map = {}
            t_i = 0
            for ci in range(1, min(10, len(slot_row))):
                if re.match(r'^[Ss]\s*\d+$', c(slot_row[ci])) and t_i < len(times):
                    col_time_map[ci] = times[t_i]
                    t_i += 1

        # ── Parse day rows ───────────────────────────────────────────────
        for row in table[slot_row_idx + 1:]:
            if not row:
                continue

            day_key = c(row[0]).upper()[:3]
            day_name = DAYS_MAP.get(day_key)
            if not day_name:
                continue

            for col_idx, (time_str, time_sort) in col_time_map.items():
                if col_idx >= len(row):
                    continue

                raw = c(row[col_idx])
                if not raw or raw.upper() in NON_CLASS:
                    continue

                course = clean_course(raw)
                if not course or course in NON_CLASS or len(course) < 2:
                    continue

                fac = faculty_lookup.get(course, "")

                all_classes.append({
                    "day": day_name,
                    "time": time_str,
                    "time_sort": time_sort,
                    "course_key": f"{course}-{section_id.upper()}",
                    "course": course,
                    "section": section_id.upper(),
                    "faculty": fac,
                    "semester": "",
                    "room": room,
                    "pdf_year": pdf_year,
                    "pdf_dept": pdf_dept,
                })

    logger.info(
        "B.Tech PDF parser: %d entries, section_filter=%r",
        len(all_classes), student_section
    )
    return all_classes


def _normalize_pdf_section(raw: str) -> str:
    """
    Extract core section letters from a raw PDF header cell.
    "A (G-16)"  → "A",  "B R-202" → "B",  "BCA-A(AIDS)" → "BCA-A"
    "B.SC (DA)" → "B.SC",  "C (" → "C",  "BSc(Honours)..." → "BSC"
    Also extracts year if present: returns (section, year_roman) via _extract_pdf_section_year.
    """
    s = raw.strip().upper()
    sec_m = re.search(
        r'Section\s*[:\-]?\s*([A-Z][A-Z0-9.()\-\s]*?)(?:\s+Year|\s+Dept|\s+Room|\s*$)',
        s, re.IGNORECASE
    )
    if sec_m:
        s = sec_m.group(1).strip()
    s = re.sub(r'\s*\(.*', '', s).strip()
    s = re.sub(r'\s+[A-Z][-\s]?\d[\w\-]*$', '', s).strip()
    return s.rstrip('.')


def _extract_pdf_year(header_text: str) -> str:
    """Extract Year from header: "Year: II" → "II", "Year:III" → "III"."""
    m = re.search(r'Year\s*[:\-]?\s*(I{1,3}V?|IV|[1-4])', header_text, re.IGNORECASE)
    return m.group(1).strip().upper() if m else ""



def _extract_pdf_dept(header_text: str) -> str:
    """
    Extract and normalize department from timetable header.
    "Dept.:CSE,AI" → "CSE", "Dept:AI&DS" → "AI&DS", "Dept: AI&ML" → "AI&ML"
    Returns the primary department abbreviation (first token before comma/space).
    """
    m = re.search(r'Dept\s*[.:]\s*(.+?)(?:\s*$)', header_text, re.IGNORECASE)
    if not m:
        return ""
    raw = m.group(1).strip().lstrip(':()').strip()
    # Take first meaningful token (before comma, space, or extra chars)
    # e.g. "CSE,AI" → "CSE", "AI&DS" → "AI&DS", "(:R113A))" → ""
    raw = re.sub(r'[^A-Z0-9&,\s]', '', raw, flags=re.IGNORECASE).strip()
    # Split on comma, take all tokens to form a sorted key
    tokens = [t.strip().upper() for t in re.split(r'[,\s]+', raw) if t.strip() and t.strip().isalpha() or '&' in t]
    return ",".join(tokens) if tokens else ""


# Map of user-friendly dept labels → normalized dept strings found in PDFs
_DEPT_LABEL_MAP = {
    # B.Tech departments
    "CSE":          ["CSE"],
    "CSE/AI":       ["CSE,AI", "AI,CSE"],
    "AI":           ["AI"],
    "AI&ML":        ["AI&ML", "AIML"],
    "AI&DS":        ["AI&DS", "AIDS"],
    "ECE":          ["ECE"],
    "ME":           ["ECE,ME", "ME"],
    # B.Sc programs
    "B.Sc DA":      ["B.SC"],
    "B.Sc CS":      ["B.SC"],
    "BSc":          ["B.SC", "BSC"],
    # BCA
    "BCA":          ["BCA"],
    # Generic fallback
    "All":          [],
}


def _dept_matches(pdf_dept: str, student_dept: str) -> bool:
    """
    Check if a PDF dept string matches a student-chosen dept label.
    Strict: "CSE,AI" does NOT match "AI&ML" even though both contain "AI".
    Empty student_dept = match all (no filter).
    """
    if not student_dept or student_dept.upper() == "ALL":
        return True
    if not pdf_dept:
        return True  # unknown dept — don't filter

    pd = re.sub(r'[^A-Z0-9&,]', '', pdf_dept.upper())
    sd = re.sub(r'[^A-Z0-9&,]', '', student_dept.upper())

    if pd == sd:
        return True

    # Check label map first (user-friendly names)
    variants = _DEPT_LABEL_MAP.get(student_dept, [])
    for v in variants:
        vu = re.sub(r'[^A-Z0-9&,]', '', v.upper())
        if vu == pd:
            return True

    # AIML == AI&ML, AIDS == AI&DS (common abbreviation variants)
    pd_norm = pd.replace("&","").replace(",","")
    sd_norm = sd.replace("&","").replace(",","")
    if pd_norm == sd_norm:
        return True

    # Exact token match: student picked "CSE" and PDF has "CSE,AI"
    # Allow if student dept is a subset of PDF dept (not the other way round)
    pd_tokens = set(re.split(r'[,&]+', pd))
    sd_tokens = set(re.split(r'[,&]+', sd))
    # Only match if ALL student tokens exist in PDF tokens (subset match)
    if sd_tokens and sd_tokens.issubset(pd_tokens):
        return True

    return False


def _semester_to_year(semester: str) -> str:
    """Convert a semester label to a Roman year.

    "3", "III", "Semester - III" → "II"; "Semester - V" → "III".
    The input is always a semester (callers pass the portal semester label),
    so Roman numerals are read as semesters, not years.
    """
    n = _semester_number(semester)
    if n is None:
        return ""
    year_num = (n + 1) // 2  # sem 1-2→1, 3-4→2, 5-6→3, 7-8→4
    return ["I", "II", "III", "IV"][min(year_num - 1, 3)]


def _btech_section_matches(pdf_section: str, student_section: str,
                            pdf_year: str = "", student_year: str = "") -> bool:
    """
    Match PDF section against student portal section.

    Key rules:
    - Strips room codes from PDF section first
    - "BCA-A" NEVER matches plain "A" (different programs in both directions)
    - "ACC" matches "A" (portal dept-code suffix pattern)
    - "CSE-A" matches "A" (portal program-prefix pattern)
    - Year filtering: if both years known and they differ, no match
    """
    ps = _normalize_pdf_section(pdf_section)
    ss = re.sub(r'\s*\(.*', '', student_section).strip().upper()

    if not ps or not ss:
        return False

    # Year filter — if both provided and they differ, never match
    if pdf_year and student_year and pdf_year.upper() != student_year.upper():
        return False

    if ps == ss:
        return True

    def split(s):
        m = re.match(r'^([A-Z]{2,})[.\-_]([A-Z0-9]+)$', s)
        return (m.group(1), m.group(2)) if m else ("", s)

    ps_prog, ps_sec = split(ps)
    ss_prog, ss_sec = split(ss)

    # Both have program prefix → must match exactly
    if ps_prog and ss_prog:
        return ps_prog == ss_prog and ps_sec == ss_sec

    # Either has a program prefix but the other doesn't → different program, no match
    # This correctly handles "BCA-A" (student) vs "A" (PDF) and vice versa
    if ps_prog or ss_prog:
        return False

    # No program prefix on either side — compare directly
    if ps == ss:
        return True

    # "ACC" = section "A" + all-alpha dept suffix ("CC")
    if len(ps) == 1 and ss.startswith(ps) and len(ss) > 1 and ss[1:].isalpha():
        return True
    if len(ss) == 1 and ps.startswith(ss) and len(ps) > 1 and ps[1:].isalpha():
        return True

    # "A1" / "A2" = subsection of section "A" (BBA batch divisions)
    # e.g. timetable has "ETFM-A1" for Section A batch 1, portal returns "A"
    if len(ss) == 1 and len(ps) == 2 and ps[0] == ss[0] and ps[1].isdigit():
        return True
    if len(ps) == 1 and len(ss) == 2 and ss[0] == ps[0] and ss[1].isdigit():
        return True

    return False



# ── BBA legacy parser (original logic, preserved) ──────────────────────────
def _parse_bba_timetable_pdf(pdf_bytes: io.BytesIO, student_section: str | None = None) -> list[dict]:
    """Original BBA timetable parser — one page per time slot, groups of 3 cols per day."""
    all_classes = []
    days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]

    PAGE_TIME_SLOTS = [
        "9:30 – 10:20 AM",
        "10:25 – 11:15 AM",
        "11:20 AM – 12:10 PM",
        "12:20 – 1:10 PM",
        "1:15 – 2:05 PM",
        "2:10 – 3:00 PM",
        "3:10 – 4:00 PM",
    ]

    with pdfplumber.open(pdf_bytes) as pdf:
        for page_idx, page in enumerate(pdf.pages):
            tables = page.extract_tables()
            if not tables:
                continue
            table = tables[0]
            if len(table) < 3 or len(table[0]) < 10:
                continue

            time_slot = PAGE_TIME_SLOTS[page_idx] if page_idx < len(PAGE_TIME_SLOTS) else f"Period {page_idx + 1}"
            time_sort = f"{page_idx:02d}"

            for row in table[2:]:
                if not row or len(row) < 10:
                    continue
                room = (row[-1] or "").strip() if row[-1] else ""
                for day_idx, day_name in enumerate(days):
                    col_offset = 1 + (day_idx * 3)
                    if col_offset + 2 >= len(row):
                        continue
                    course_raw = (row[col_offset] or "").strip()
                    faculty = (row[col_offset + 1] or "").strip()
                    sem = (row[col_offset + 2] or "").strip()
                    if not course_raw:
                        continue
                    course = course_raw.split("-")[0] if "-" in course_raw else course_raw
                    section = course_raw.split("-")[1] if "-" in course_raw else ""
                    if student_section and section and not _btech_section_matches(section, student_section):
                        continue
                    all_classes.append({
                        "day": day_name,
                        "time": time_slot,
                        "time_sort": time_sort,
                        "course_key": course_raw.upper(),
                        "course": course,
                        "section": section,
                        "faculty": faculty,
                        "semester": sem,
                        "room": room,
                    })
    return all_classes


# ── B.Tech / BCA / B.Sc parser ──────────────────────────────────────────────
def _parse_btech_timetable(all_tables: list, full_text: str, student_section: str | None = None) -> list[dict]:
    """
    Parse B.Tech / BCA / B.Sc timetable PDFs.

    Format: multiple mini-tables per page.
    Each mini-table:
      - Header row: "Section: X (Room) Year: Y Dept.: Z"  (above the grid)
      - Slot row:    S1  S2  S3  S4  L  S5  S6  S7  S8  S9
      - Day rows:    Mon | course | course | ...
      - Side table:  S# | Course | Faculty

    The slot columns are time slots (S1=9:30, S2=10:20, ...).
    Column 5 (index 4) is the LUNCH break — skip it.
    """
    DAYS_FULL = {
        "MON": "Monday", "TUE": "Tuesday", "WED": "Wednesday",
        "THU": "Thursday", "FRI": "Friday", "SAT": "Saturday",
    }
    # Slot index → time string (S1..S4 morning, S5..S9 afternoon, lunch at col index 4)
    SLOT_TIMES = [
        "9:30 – 10:20 AM",    # S1
        "10:20 – 11:10 AM",   # S2
        "11:25 AM – 12:15 PM", # S3
        "12:15 – 1:05 PM",    # S4
        # index 4 = LUNCH — skipped
        "1:45 – 2:35 PM",     # S5
        "2:35 – 3:25 PM",     # S6
        "3:25 – 4:15 PM",     # S7
    ]
    # Words that indicate a cell is NOT a real class
    NON_CLASS = {"L", "U", "N", "C", "H", "LUNCH", "BREAK", "TEA", "LIBRARY", "PS-1", "PS-2",
                 "PS-III", "", "-", "—", "SP1", "SP-1"}

    all_classes = []

    # We parse the full_text line by line to find "Section:" blocks,
    # then extract the grid for each section.
    # Each section block looks like:
    #   Section: A (G-16)  Year: II  Dept.:CSE,AI
    #   S1 S2 S3 S4 S5 S6 S7 S8 S9   <- slot header
    #   Mon  ICP  AI  ...             <- day rows
    #   ...
    #   S# Course  Name of Faculty    <- faculty table header
    #   1  ICP   Dr. Rohini
    #   ...

    lines = [l.strip() for l in full_text.split("\n")]

    i = 0
    while i < len(lines):
        line = lines[i]

        # Detect section header
        sec_match = re.search(r'Section\s*:\s*([A-Z0-9\-]+)', line, re.IGNORECASE)
        if not sec_match:
            i += 1
            continue

        section_id = sec_match.group(1).strip().upper()

        # If student_section provided, skip sections that don't match
        if student_section:
            # Normalize: "A", "B", "BCA-A" etc.
            if not (section_id == student_section.upper()
                    or section_id.startswith(student_section.upper())
                    or student_section.upper().startswith(section_id)):
                i += 1
                continue

        # Scan forward to find slot header row (contains S1 S2 or Slot-1)
        slot_header_idx = None
        for j in range(i + 1, min(i + 8, len(lines))):
            if re.search(r'\bS\s*1\b|\bSlot.?1\b', lines[j], re.IGNORECASE):
                slot_header_idx = j
                break
        if slot_header_idx is None:
            i += 1
            continue

        # Parse slot columns from header row — count actual slot columns
        slot_row = lines[slot_header_idx]
        # Extract slot names in order: S1, S2, ... (skip L/U/N/C/H)
        slot_tokens = re.findall(r'\bS\s*\d+\b|\bSlot-?\s*\d+\b', slot_row, re.IGNORECASE)
        num_slots = len(slot_tokens)

        # Determine lunch column position by looking for L/U/N/C/H in slot row
        # In most PDFs the slot row text has "L U N C H" between S4 and S5
        lunch_col_offset = None
        slot_row_upper = slot_row.upper()
        # Find position of "L" that's surrounded by slot names
        lunch_match = re.search(r'\b(L|LUNCH)\b', slot_row_upper)
        if lunch_match:
            # Estimate column index by character position ratio
            # We'll handle this differently — just skip column at index 4 when parsing
            lunch_col_offset = 4  # always column index 4 in this timetable format

        # Collect day rows (Mon, Tue, Wed, Thu, Fri, Sat)
        day_rows = {}  # day_name -> list of slot cell values
        faculty_lookup = {}  # course_abbr.upper() -> faculty_name

        j = slot_header_idx + 1
        in_faculty_table = False
        while j < min(slot_header_idx + 20, len(lines)):
            row_line = lines[j].strip()

            # Detect faculty table header: "S# Course Name of the Faculty"
            if re.search(r'S#\s*Course', row_line, re.IGNORECASE):
                in_faculty_table = True
                j += 1
                continue

            if in_faculty_table:
                # Faculty rows: "1  ICP  Dr. Rohini" or "2  DBMS  Dr T Bharat Kumar"
                fac_match = re.match(r'^\d+\s+([A-Z][A-Z0-9&/\-]{0,8})\s+(.+)$', row_line)
                if fac_match:
                    course_abbr = fac_match.group(1).strip().upper()
                    faculty_name = fac_match.group(2).strip()
                    # Clean trailing noise
                    faculty_name = re.sub(r'\s{2,}.*$', '', faculty_name).strip()
                    faculty_lookup[course_abbr] = faculty_name
                j += 1
                continue

            # Check if this is a day row
            day_key = None
            for abbr, full_day in DAYS_FULL.items():
                if row_line.upper().startswith(abbr):
                    day_key = full_day
                    break

            if day_key:
                # Extract slot cells from this row
                # Remove the day prefix, then split on whitespace
                row_content = re.sub(r'^(Mon|Tue|Wed|Thu|Fri|Sat)\b', '', row_line, flags=re.IGNORECASE).strip()
                # Split into tokens — each token is a course abbr or special marker
                tokens = row_content.split()
                day_rows[day_key] = tokens

            j += 1

        # Build class entries for this section
        for day_name, tokens in day_rows.items():
            # Map token index → slot index (skipping the lunch marker)
            slot_idx = 0  # logical slot index (0-based, skipping lunch)
            physical_idx = 0  # position in tokens list

            for token in tokens:
                token_upper = token.strip().upper()

                # Skip lab span markers like <-OOPS-A_a_L1->
                if token.startswith('<') or token.startswith('->'):
                    continue

                # Skip known non-class markers
                if token_upper in NON_CLASS:
                    # Advance physical index but check if this is the lunch column
                    physical_idx += 1
                    slot_idx += 1
                    continue

                # Map slot_idx → time (account for lunch gap at physical position 4)
                # After S4 (physical index 3), physical index 4 is LUNCH which we skip
                if slot_idx >= 4:
                    time_idx = slot_idx  # maps to SLOT_TIMES index directly (lunch already skipped)
                else:
                    time_idx = slot_idx

                if time_idx < len(SLOT_TIMES):
                    time_str = SLOT_TIMES[time_idx]
                    time_sort = f"{time_idx:02d}"
                else:
                    time_str = f"Period {time_idx + 1}"
                    time_sort = f"{time_idx:02d}"

                # Clean lab notation: <-OOPS-A_a_L1-> → OOPS
                course_clean = re.sub(r'[-_][A-Z0-9_]+$', '', token_upper)
                course_clean = re.sub(r'[^A-Z0-9&/]', '', course_clean)

                if course_clean and course_clean not in NON_CLASS and len(course_clean) >= 2:
                    faculty = faculty_lookup.get(course_clean, "")
                    all_classes.append({
                        "day": day_name,
                        "time": time_str,
                        "time_sort": time_sort,
                        "course_key": f"{course_clean}-{section_id}",
                        "course": course_clean,
                        "section": section_id,
                        "faculty": faculty,
                        "semester": "",
                        "room": "",
                    })

                slot_idx += 1
                physical_idx += 1

        i = slot_header_idx + 1

    if all_classes:
        logger.info("B.Tech parser: extracted %d entries for section=%s", len(all_classes), student_section or "all")
    return all_classes


# ── Law / Session-based parser ──────────────────────────────────────────────
def _parse_law_timetable(all_tables: list, full_text: str, student_section: str | None = None) -> list[dict]:
    """
    Parse Law / BBA LL.B timetable PDFs.

    Format:
      - Title row: "B.B.A.LL.B. SEMESTER V"
      - Section row: "SECTION A"
      - Header row: DAY | SESSION 1 | SESSION 2 | ... | LUNCH | SESSION 4 | ...
      - Time row: (optional) 9:40-10:30 | 10:40-11:30 | ...
      - Day rows: MONDAY | CPC (Ms.Barkha) | IHC (Dr.Arpita) | LIBRARY | BREAK | ...

    Each cell contains "COURSE_CODE\n(Faculty Name)" or just the course code.
    LUNCH, LIBRARY, ACTIVITY, BREAK cells are non-class and skipped.
    """
    DAYS_MAP = {
        "MONDAY": "Monday", "TUESDAY": "Tuesday", "WEDNESDAY": "Wednesday",
        "THURSDAY": "Thursday", "FRIDAY": "Friday", "SATURDAY": "Saturday",
    }
    NON_CLASS = {"LUNCH", "LIBRARY", "BREAK", "ACTIVITY", "", "-", "—",
                 "PRAYER", "ASSEMBLY", "SPORTS", "FREE"}

    # Session time slots — try to extract from PDF, fallback to these
    DEFAULT_SESSION_TIMES = [
        "9:40 – 10:30 AM",
        "10:40 – 11:30 AM",
        "11:40 AM – 12:30 PM",
        # LUNCH
        "1:20 – 2:10 PM",
        "2:20 – 3:10 PM",
        "3:20 – 4:10 PM",
    ]

    all_classes = []

    # Parse each table extracted from the PDF
    for table in all_tables:
        if not table or len(table) < 3:
            continue

        # Detect if this table has session-based headers
        header_row = None
        time_row = None
        day_start_row = None

        for row_idx, row in enumerate(table):
            row_text = " ".join((cell or "").upper() for cell in row)
            if "SESSION" in row_text and "DAY" in row_text:
                header_row = row_idx
            elif header_row is not None and re.search(r'\d{1,2}[:.]\d{2}', row_text):
                time_row = row_idx
            elif header_row is not None and any(
                (cell or "").upper().strip() in DAYS_MAP
                for cell in row
            ):
                day_start_row = row_idx
                break

        if header_row is None or day_start_row is None:
            continue

        # Extract session column indices (skip DAY col, skip LUNCH col)
        header = table[header_row]
        session_cols = []  # list of (col_index, session_label, time_string)

        # Extract times from time_row if present
        time_strings = []
        if time_row is not None:
            time_strings = [
                re.sub(r'\s+', ' ', (cell or "").strip())
                for cell in table[time_row]
            ]

        for col_idx, cell in enumerate(header):
            cell_upper = (cell or "").strip().upper()
            if cell_upper in ("DAY", ""):
                continue
            if cell_upper in ("LUNCH", "BREAK", ""):
                continue
            if re.search(r'SESSION\s*\d+', cell_upper):
                # Get time from time_row if available
                t = ""
                if time_strings and col_idx < len(time_strings):
                    raw_t = time_strings[col_idx]
                    # Format like "9:40 - 10:30" → "9:40 – 10:30 AM/PM"
                    t = _format_law_time(raw_t)
                if not t and len(session_cols) < len(DEFAULT_SESSION_TIMES):
                    t = DEFAULT_SESSION_TIMES[len(session_cols)]
                session_cols.append((col_idx, cell_upper, t, len(session_cols)))

        if not session_cols:
            continue

        # Detect section from table context (look above the table in full_text)
        # For now use student_section as-is since Law has one section per table usually
        section_id = student_section or "A"

        # Parse day rows
        for row_idx in range(day_start_row, len(table)):
            row = table[row_idx]
            if not row:
                continue

            # First cell is the day
            day_raw = (row[0] or "").strip().upper()
            day_name = DAYS_MAP.get(day_raw)
            if not day_name:
                continue

            for col_idx, session_label, time_str, slot_order in session_cols:
                if col_idx >= len(row):
                    continue
                cell_raw = (row[col_idx] or "").strip()
                if not cell_raw:
                    continue

                cell_upper = cell_raw.upper()
                # Skip non-class cells
                if cell_upper in NON_CLASS or cell_upper.startswith("BREAK"):
                    continue

                # Parse "COURSE CODE\n(Faculty Name)" or "COURSE (Faculty)"
                # Law cells look like: "CPC\n(Ms.Barkha)" or "CPC (Ms.Barkha)"
                course_code = cell_raw
                faculty = ""

                # Try newline split first
                parts = cell_raw.split("\n")
                if len(parts) >= 2:
                    course_code = parts[0].strip()
                    # Faculty is in parentheses in subsequent parts
                    fac_parts = " ".join(parts[1:])
                    fac_match = re.search(r'\((.+?)\)', fac_parts)
                    if fac_match:
                        faculty = fac_match.group(1).strip()
                    else:
                        faculty = fac_parts.strip("() ")
                else:
                    # Try inline parentheses: "CPC (Ms.Barkha)"
                    inline_match = re.match(r'^([A-Z][A-Z0-9\s\-/&]{0,20}?)\s*\((.+?)\)\s*$', cell_raw.strip())
                    if inline_match:
                        course_code = inline_match.group(1).strip()
                        faculty = inline_match.group(2).strip()

                # Clean up course code
                course_code = re.sub(r'\s+', ' ', course_code).strip()
                # Remove any lingering faculty info that leaked into course
                course_code = re.sub(r'\([^)]*\)', '', course_code).strip()

                # Skip if still non-class after cleaning
                if not course_code or course_code.upper() in NON_CLASS:
                    continue
                # Skip pure noise
                if re.match(r'^[\s\-—]+$', course_code):
                    continue

                all_classes.append({
                    "day": day_name,
                    "time": time_str,
                    "time_sort": f"{slot_order:02d}",
                    "course_key": f"{course_code.upper()}-{section_id.upper()}",
                    "course": course_code.upper(),
                    "section": section_id.upper(),
                    "faculty": faculty,
                    "semester": "",
                    "room": "",
                })

    if all_classes:
        logger.info("Law parser: extracted %d entries for section=%s", len(all_classes), student_section or "all")
    return all_classes


def _format_law_time(raw: str) -> str:
    """
    Convert raw time string like '1:20 - 2:10' or '9:40 - 10:30' to
    '1:20 PM – 2:10 PM' or '9:40 AM – 10:30 AM'.

    Rule: hours 1–7 are treated as PM (afternoon), 8–11 as AM, 12 as PM.
    This matches how a typical school/college timetable works — no class at 1 AM.
    """
    if not raw:
        return ""
    if "AM" in raw.upper() or "PM" in raw.upper():
        return raw.strip()

    times = re.findall(r'(\d{1,2})[:.:](\d{2})', raw)
    if len(times) >= 2:
        h1, m1 = int(times[0][0]), int(times[0][1])
        h2, m2 = int(times[1][0]), int(times[1][1])

        def fmt(h: int, m: int) -> str:
            # 1–7 → PM (afternoon), 8–11 → AM, 12 → PM, 0 → 12 AM
            if h == 0:
                return f"12:{m:02d} AM"
            elif 1 <= h <= 7:
                return f"{h}:{m:02d} PM"
            elif h < 12:
                return f"{h}:{m:02d} AM"
            elif h == 12:
                return f"12:{m:02d} PM"
            else:
                return f"{h - 12}:{m:02d} PM"

        return f"{fmt(h1, m1)} – {fmt(h2, m2)}"
    return raw.strip()


def _clean_time(raw: str) -> str:
    """Clean time string from PDF parsing artifacts."""
    # Remove newlines
    cleaned = re.sub(r'\n', ' ', raw)
    # Remove common artifacts
    cleaned = re.sub(r'\b(MP|MA|ot|not|to)\b', '', cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r'\s+', ' ', cleaned).strip()

    # Try to extract actual time patterns like "09.30" "10.20"
    times = re.findall(r'(\d{1,2})\.(\d{2})', cleaned)
    if len(times) >= 2:
        start_h, start_m = int(times[0][0]), int(times[0][1])
        end_h, end_m = int(times[1][0]), int(times[1][1])
        return f"{_fmt_clock(start_h, start_m)} – {_fmt_clock(end_h, end_m)}"
    elif len(times) == 1:
        h, m = int(times[0][0]), int(times[0][1])
        return _fmt_clock(h, m)

    # Try alternate patterns like "09:30" or "9.30 AM"
    am_pm = re.findall(r'(\d{1,2})[.:](\d{2})\s*(AM|PM)?', cleaned, re.IGNORECASE)
    if len(am_pm) >= 2:
        s = am_pm[0]
        e = am_pm[1]
        start_str = f"{int(s[0])}:{s[1]} {s[2]}".strip() if s[2] else _fmt_clock(int(s[0]), int(s[1]))
        end_str = f"{int(e[0])}:{e[1]} {e[2]}".strip() if e[2] else _fmt_clock(int(e[0]), int(e[1]))
        return f"{start_str} – {end_str}"

    return cleaned if cleaned else ""


def _fmt_clock(h: int, m: int) -> str:
    """Format hour and minute into 12h clock string."""
    if h == 0:
        return f"12:{m:02d} AM"
    elif h < 12:
        return f"{h}:{m:02d} AM"
    elif h == 12:
        return f"12:{m:02d} PM"
    else:
        return f"{h - 12}:{m:02d} PM"


def _time_sort_key(raw: str) -> str:
    """Extract sortable time key from raw time string."""
    times = re.findall(r'(\d{1,2}\.\d{2})', raw.replace('\n', ' '))
    if times:
        return times[0].zfill(5)
    return "99.99"
