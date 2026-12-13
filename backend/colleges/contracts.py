"""Shared contracts at the boundary between college portal adapters."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Protocol, runtime_checkable


class PortalAuthenticationError(Exception):
    def __init__(self, message: str, code: str = "AUTH_FAILED"):
        super().__init__(message)
        self.code = code


class PortalNetworkError(Exception):
    def __init__(
        self,
        message: str,
        code: str = "DATA_FETCH_FAILED",
        *,
        stage: str | None = None,
        retriable: bool = True,
        http_status: int | None = None,
    ):
        super().__init__(message)
        self.code = code
        self.stage = stage
        self.retriable = retriable
        self.http_status = http_status


class CollegeUnavailableError(ValueError):
    """Raised before login when a known college is not ready for users."""


class PortalFeatureNotSupportedError(PortalNetworkError):
    def __init__(self, feature: str):
        super().__init__(
            f"{feature} is not supported by this college portal",
            code="FEATURE_NOT_SUPPORTED",
            stage="COLLEGE_CAPABILITIES",
            retriable=False,
            http_status=400,
        )
        self.feature = feature


@dataclass(frozen=True)
class CollegeCapabilities:
    attendance: bool
    semesters: bool
    marks: bool
    attendance_history: bool
    streak: bool
    faculty_contacts: bool
    grades: bool
    calendar: bool
    notices: bool
    study_tools: bool
    friend_circle: bool
    arcade: bool
    push_notifications: bool
    google_linking: bool

    def as_dict(self) -> dict[str, bool]:
        return asdict(self)


@dataclass(frozen=True)
class CollegeDefinition:
    college_id: str
    display_name: str
    brand_label: str
    login_label: str
    login_enabled: bool
    capabilities: CollegeCapabilities
    release_env: str | None = None


@runtime_checkable
class CollegePortalAdapter(Protocol):
    """Normalized interface implemented independently by each college portal."""

    session: Any
    on_authenticated: Any

    def login(self, login_id: str, password: str) -> dict: ...

    def fetch_attendance_for_semester(
        self,
        semester_id: str | None = None,
        program_id: str | None = None,
        force_refresh: bool = False,
    ) -> dict: ...

    def fetch_subject_attendance_history(
        self,
        semester_id: str | None = None,
        date: str | None = None,
        program_id: str | None = None,
    ) -> dict: ...

    def fetch_consolidated_marks(
        self,
        semester_id: str | None = None,
        force_refresh: bool = False,
        program_id: str | None = None,
    ) -> dict: ...

    def fetch_grade_list(self, force_refresh: bool = False) -> dict: ...

    def fetch_faculty_contacts(
        self,
        semester_id: str | None = None,
        force_refresh: bool = False,
        program_id: str | None = None,
    ) -> dict: ...
