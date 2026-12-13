from colleges.contracts import (
    CollegeCapabilities,
    CollegeDefinition,
    CollegePortalAdapter,
    CollegeUnavailableError,
    PortalAuthenticationError,
    PortalFeatureNotSupportedError,
    PortalNetworkError,
)
from colleges.registry import DEFAULT_COLLEGE_ID, get_college_definition

__all__ = [
    "CollegeCapabilities",
    "CollegeDefinition",
    "CollegePortalAdapter",
    "CollegeUnavailableError",
    "DEFAULT_COLLEGE_ID",
    "PortalAuthenticationError",
    "PortalFeatureNotSupportedError",
    "PortalNetworkError",
    "get_college_definition",
]
