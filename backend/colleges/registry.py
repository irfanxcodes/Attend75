"""College definitions and safe legacy defaults."""

from __future__ import annotations

import os

from colleges.cmr.config import DEFINITION as CMR
from colleges.contracts import CollegeDefinition, CollegeUnavailableError
from colleges.icfai.config import DEFINITION as ICFAI


DEFAULT_COLLEGE_ID = ICFAI.college_id

_COLLEGES: dict[str, CollegeDefinition] = {
    ICFAI.college_id: ICFAI,
    CMR.college_id: CMR,
}


def normalize_college_id(value: str | None) -> str:
    """Default a missing legacy value to ICFAI and reject unknown colleges."""
    college_id = str(value or DEFAULT_COLLEGE_ID).strip().lower()
    if not college_id:
        college_id = DEFAULT_COLLEGE_ID
    if college_id not in _COLLEGES:
        raise ValueError(f"Unknown college_id: {college_id}")
    return college_id


def get_college_definition(value: str | None = None) -> CollegeDefinition:
    return _COLLEGES[normalize_college_id(value)]


def is_college_login_enabled(value: str | None = None) -> bool:
    definition = get_college_definition(value)
    if not definition.login_enabled:
        return False
    if not definition.release_env:
        return True
    return os.getenv(definition.release_env, "false").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }


def resolve_login_college_id(value: str | None = None) -> str:
    """Resolve a login target, respecting default-off release flags."""
    definition = get_college_definition(value)
    if not is_college_login_enabled(definition.college_id):
        raise CollegeUnavailableError(
            f"{definition.display_name} login is not enabled yet"
        )
    return definition.college_id


def list_colleges() -> tuple[CollegeDefinition, ...]:
    return tuple(_COLLEGES.values())
