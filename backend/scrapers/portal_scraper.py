"""Backward-compatible ICFAI scraper import.

Existing code and deployed clients continue to use this module path. New
college-specific code belongs under ``colleges/<college_id>``.
"""

from colleges.icfai.scraper import (
    PortalAuthenticationError,
    PortalNetworkError,
    PortalScraper,
    _student_name_from_cookie,
)

__all__ = [
    "PortalAuthenticationError",
    "PortalNetworkError",
    "PortalScraper",
    "_student_name_from_cookie",
]
