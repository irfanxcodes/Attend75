"""Opaque ids for people in Friend Circle search.

Search covers the whole college, so its results carry an id instead of the
roll number: the roll number sealed with a key only this server has. Sending
or answering a friend request with the id works the same as with the roll
number. An id is tied to its college, so a CMR id never opens an ICFAI roll
number, and the other way round.
"""
import base64
import hashlib
import hmac
import os
import secrets
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken

_PREFIX = "p_"
# Without a server secret (local dev, tests) ids last until the process restarts.
_FALLBACK_KEY = base64.urlsafe_b64encode(secrets.token_bytes(32))


@lru_cache(maxsize=4)
def _fernet_for(secret: str) -> Fernet:
    if not secret:
        return Fernet(_FALLBACK_KEY)
    # A key of its own, derived from the server secret, so these ids can never
    # open anything the secret itself protects.
    key = hmac.new(secret.encode("utf-8"), b"attend75:circle-person-id", hashlib.sha256).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def _fernet() -> Fernet:
    return _fernet_for(os.getenv("CREDENTIAL_ENCRYPTION_KEY", "").strip())


def person_id(college_id: str, roll: str) -> str:
    """An opaque id for a student, for search results."""
    return _PREFIX + _fernet().encrypt(f"{college_id}:{roll}".encode("utf-8")).decode("ascii")


def roll_from_person_id(college_id: str, value) -> str | None:
    """The roll number inside an id made by person_id for this college, or None."""
    text = str(value or "").strip()
    if not text.startswith(_PREFIX):
        return None
    try:
        plain = _fernet().decrypt(text[len(_PREFIX):].encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError, UnicodeError):
        return None
    owner, _, roll = plain.partition(":")
    return roll if owner == college_id and roll else None


def resolve_person(college_id: str, value) -> str:
    """A roll number from a search id, or the value itself (lists of friends and
    requests still use roll numbers)."""
    return roll_from_person_id(college_id, value) or str(value or "").strip()
