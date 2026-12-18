"""Which college a row or an admin view belongs to."""

from colleges.registry import DEFAULT_COLLEGE_ID, normalize_college_id

ADMIN_COLLEGE_IDS = ("icfai", "cmr")


def college_of(value) -> str:
    """A safe college id for tagging rows. Unknown or missing values become ICFAI."""
    try:
        return normalize_college_id(value)
    except ValueError:
        return DEFAULT_COLLEGE_ID


def session_college(record) -> str:
    """The college of a session record (older records default to ICFAI)."""
    return college_of(getattr(record, "college_id", None))


def registry_model(college_id: str):
    """The student registry table for a college. Each college has its own."""
    if college_of(college_id) == "cmr":
        from colleges.cmr.models import CmrStudentRegistry
        return CmrStudentRegistry
    from db.models.student_registry import StudentRegistry
    return StudentRegistry


def same_college(record, row) -> bool:
    return session_college(record) == college_of(getattr(row, "college_id", None))


def can_access_chapter(record, upload) -> bool:
    return bool(record and upload and same_college(record, upload) and (upload.uploaded_by == record.roll_number or upload.is_public))


def empty_like(value):
    """
    The same shape with nothing in it. Used for sections a college does not
    have (for example StudyMe for CMR), so the admin pages render zeros instead
    of another college's numbers.
    """
    if isinstance(value, dict):
        return {key: empty_like(item) for key, item in value.items()}
    if isinstance(value, list):
        return []
    if isinstance(value, bool):
        return False
    if isinstance(value, (int, float)):
        return 0
    return None
