"""
Save Attend75 sessions in the database so they survive server restarts.

services/session_store.py keeps live sessions in memory and calls this
module to save, refresh, load back and delete them. Every function here is
best effort: a database problem is logged and never breaks a login or a
request, the session then simply works from memory as before.

Stored per session (db/models/app_session.py):
- a SHA-256 hash of the token, never the token,
- the student's profile fields the session needs,
- the portal cookies, encrypted,
- for "Keep me signed in", the portal password, encrypted, so the server can
  log in to the portal again when the portal ends its own session.
"""
import hashlib
import json
import logging
from datetime import datetime, timezone

from services.crypto_service import CredentialCryptoError, credential_crypto_service

logger = logging.getLogger(__name__)


def token_hash(token: str) -> str:
    return hashlib.sha256((token or "").strip().encode("utf-8")).hexdigest()


def _utc(ts: float) -> datetime:
    """Naive UTC datetime, matching the DateTime columns."""
    return datetime.fromtimestamp(ts, timezone.utc).replace(tzinfo=None)


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _dump_cookies(scraper) -> str | None:
    """The scraper's portal cookies as encrypted JSON, or None."""
    try:
        jar = scraper.session.cookies
        cookies = [
            {
                "name": c.name,
                "value": c.value,
                "domain": c.domain or "",
                "path": c.path or "/",
                "secure": bool(c.secure),
                "expires": c.expires,
            }
            for c in jar
            if c.name and c.value is not None
        ]
    except Exception:
        return None
    if not cookies:
        return None
    try:
        return credential_crypto_service.encrypt(json.dumps(cookies))
    except Exception:
        logger.warning("Saved session: could not encrypt portal cookies")
        return None


def _load_cookies(scraper, encrypted: str | None) -> int:
    if not encrypted:
        return 0
    try:
        cookies = json.loads(credential_crypto_service.decrypt(encrypted))
    except (CredentialCryptoError, ValueError):
        logger.warning("Saved session: portal cookies could not be decrypted; the portal login will be renewed")
        return 0
    count = 0
    for c in cookies:
        try:
            scraper.session.cookies.set(
                c["name"], c["value"],
                domain=c.get("domain") or "", path=c.get("path") or "/",
                secure=bool(c.get("secure")), expires=c.get("expires"),
            )
            count += 1
        except Exception:
            continue
    return count


def save_session(record, password_to_save: str | None) -> None:
    """Insert the session row. password_to_save is already encrypted, or None."""
    from db.models.app_session import AppSession
    from db.session import SessionLocal
    try:
        with SessionLocal() as db:
            db.merge(AppSession(
                token_hash=token_hash(record.token),
                roll_number=record.roll_number,
                college_id=record.college_id,
                portal_login_id=record.portal_login_id,
                user_name=record.user_name,
                photo_url=record.photo_url,
                program_sn=record.program_sn,
                program_full=record.program_full,
                selected_semester_label=record.selected_semester_label,
                user_agent=(record.user_agent or "")[:1000] or None,
                keep_signed_in=bool(record.keep_signed_in),
                encrypted_portal_cookies=_dump_cookies(record.scraper),
                encrypted_portal_password=password_to_save,
                created_at=_utc(record.created_at),
                last_used_at=_utc(record.last_accessed_at),
                expires_at=_utc(record.expires_at),
            ))
            db.commit()
    except Exception:
        logger.warning("Saved session: could not save session for %s", record.roll_number, exc_info=True)


def refresh_session(record, *, save_cookies: bool = True) -> None:
    """Update last use, expiry and (optionally) the portal cookies."""
    from db.models.app_session import AppSession
    from db.session import SessionLocal
    try:
        with SessionLocal() as db:
            row = db.get(AppSession, token_hash(record.token))
            if row is None:
                return
            row.last_used_at = _utc(record.last_accessed_at)
            row.expires_at = _utc(record.expires_at)
            row.selected_semester_label = record.selected_semester_label
            if save_cookies:
                cookies = _dump_cookies(record.scraper)
                if cookies:
                    row.encrypted_portal_cookies = cookies
            db.commit()
    except Exception:
        logger.warning("Saved session: could not refresh session for %s", record.roll_number, exc_info=True)


def forget_password(token: str) -> None:
    """Remove the saved password (the portal rejected it, e.g. after a password change)."""
    from db.models.app_session import AppSession
    from db.session import SessionLocal
    try:
        with SessionLocal() as db:
            row = db.get(AppSession, token_hash(token))
            if row is not None:
                row.encrypted_portal_password = None
                db.commit()
    except Exception:
        logger.warning("Saved session: could not remove saved password", exc_info=True)


def delete_session(token: str) -> None:
    from db.models.app_session import AppSession
    from db.session import SessionLocal
    try:
        with SessionLocal() as db:
            db.query(AppSession).filter(AppSession.token_hash == token_hash(token)).delete()
            db.commit()
    except Exception:
        logger.warning("Saved session: could not delete session", exc_info=True)


def delete_sessions_for_student(roll_number: str) -> int:
    """Delete every saved session of a student (account deletion)."""
    from db.models.app_session import AppSession
    from db.session import SessionLocal
    try:
        with SessionLocal() as db:
            deleted = db.query(AppSession).filter(
                AppSession.roll_number == str(roll_number or "").strip().upper()
            ).delete()
            db.commit()
            return int(deleted or 0)
    except Exception:
        logger.warning("Saved session: could not delete sessions for %s", roll_number, exc_info=True)
        return 0


def delete_expired_sessions() -> int:
    from db.models.app_session import AppSession
    from db.session import SessionLocal
    try:
        with SessionLocal() as db:
            deleted = db.query(AppSession).filter(AppSession.expires_at < _now()).delete()
            db.commit()
            return int(deleted or 0)
    except Exception:
        logger.warning("Saved session: could not delete expired sessions", exc_info=True)
        return 0


def _build_scraper(college_id: str):
    """A new portal client for the college, set up the way a login sets it up."""
    from colleges.factory import create_portal_scraper
    from colleges.registry import DEFAULT_COLLEGE_ID
    if college_id == DEFAULT_COLLEGE_ID:
        from services.stage_preserving_session import StagePreservingSession
        from services.tier_selector import get_scraper_config
        base_url, stage_prefix = get_scraper_config()
        scraper = create_portal_scraper(
            college_id, session=StagePreservingSession(stage_prefix=stage_prefix), base_url=base_url,
        )
        # Same as IcfaiPortalScraper.login: no Cloudflare Worker tier, which
        # keeps portal cookies on the worker instead of in this client.
        scraper._worker_base = None
        scraper._apply_fallback_tiers()
        return scraper
    return create_portal_scraper(college_id, session=None, base_url=None)


def load_session(token: str, record_class):
    """
    Build a SessionRecord for a saved, unexpired session, or None.

    The portal cookies are put back on a new portal client. If the portal has
    ended that login meanwhile, the first request renews it with the saved
    password (services/auth_service.py _try_refresh_portal_session).
    """
    from db.models.app_session import AppSession
    from db.session import SessionLocal
    try:
        with SessionLocal() as db:
            row = db.get(AppSession, token_hash(token))
            if row is None:
                return None
            if row.expires_at <= _now():
                db.delete(row)
                db.commit()
                return None
            data = {c.name: getattr(row, c.name) for c in AppSession.__table__.columns}
    except Exception:
        logger.warning("Saved session: could not load session", exc_info=True)
        return None
    try:
        scraper = _build_scraper(data["college_id"])
    except Exception:
        logger.warning("Saved session: could not create portal client for %s", data["roll_number"], exc_info=True)
        return None
    restored = _load_cookies(scraper, data["encrypted_portal_cookies"])
    epoch = datetime(1970, 1, 1)
    record = record_class(
        token=token,
        roll_number=data["roll_number"],
        user_name=data["user_name"],
        photo_url=data["photo_url"],
        scraper=scraper,
        created_at=(data["created_at"] - epoch).total_seconds(),
        last_accessed_at=(data["last_used_at"] - epoch).total_seconds(),
        expires_at=(data["expires_at"] - epoch).total_seconds(),
        college_id=data["college_id"],
        portal_login_id=data["portal_login_id"],
        encrypted_portal_password=data["encrypted_portal_password"],
        user_agent=data["user_agent"],
        program_sn=data["program_sn"],
        program_full=data["program_full"],
        selected_semester_label=data["selected_semester_label"],
        keep_signed_in=bool(data["keep_signed_in"]),
    )
    logger.info("Saved session: restored session for %s (%d portal cookies)", record.roll_number, restored)
    return record
