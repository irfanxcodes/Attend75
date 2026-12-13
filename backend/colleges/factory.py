"""Construct the correct isolated portal adapter for a login request."""

from __future__ import annotations

from colleges.cmr.scraper import CmrPortalScraper
from colleges.icfai.scraper import PortalScraper as IcfaiPortalScraper
from colleges.registry import resolve_login_college_id


def create_portal_scraper(
    college_id: str | None,
    *,
    session=None,
    base_url: str | None = None,
    db_session=None,
):
    resolved = resolve_login_college_id(college_id)
    if resolved == "cmr":
        return CmrPortalScraper(
            session=session,
            base_url=base_url,
            db_session=db_session,
        )
    return IcfaiPortalScraper(
        session=session,
        base_url=base_url,
        db_session=db_session,
    )
