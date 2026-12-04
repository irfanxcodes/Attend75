"""Retired browser-HTML login endpoint.

The former implementation trusted caller-supplied identity and HTML and minted a
session token without portal authentication. It remains as an explicit tombstone
so an accidental router registration cannot restore that bypass.
"""

from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/parse", tags=["parse"])


@router.post("/login", include_in_schema=False)
async def parse_login():
    raise HTTPException(status_code=410, detail="Browser-side portal login is no longer supported")
