import time
import os
import logging
import threading
from concurrent.futures import CancelledError

from colleges.contracts import (
    CollegeUnavailableError,
    PortalAuthenticationError,
    PortalFeatureNotSupportedError,
    PortalNetworkError,
)
from colleges.factory import create_portal_scraper
from colleges.registry import DEFAULT_COLLEGE_ID, resolve_login_college_id

_logger = logging.getLogger(__name__)
from services.feature_usage_event_service import get_user_mails_sent_count, record_feature_usage_event
from services.feature_usage_metrics import observe_history_open, observe_marks_open, observe_sync_attendance
from services.scraper_metrics import observe_scrape
from services import portal_health
from services.session_store import session_store
from services.student_registry_service import get_known_display_name, main_section, refresh_student_snapshot, register_student_login
from services.crypto_service import credential_crypto_service
from db.models.portal_credential import PortalCredential
from db.session import SessionLocal


def _portal_operation_retry_attempts() -> int:
    raw = os.getenv("PORTAL_OPERATION_RETRY_ATTEMPTS", "2").strip()
    try:
        return max(int(raw), 1)
    except ValueError:
        return 2


def _portal_operation_retry_backoff_seconds() -> float:
    raw = os.getenv("PORTAL_OPERATION_RETRY_BACKOFF_SECONDS", "0.6").strip()
    try:
        return max(float(raw), 0.0)
    except ValueError:
        return 0.6


def _prefetch_marks_after_login_enabled() -> bool:
    raw = str(os.getenv("PORTAL_PREFETCH_MARKS_AFTER_LOGIN", "false")).strip().lower()
    return raw not in {"0", "false", "no", "off"}


def _prefetch_marks_after_login_delay_seconds() -> float:
    raw = str(os.getenv("PORTAL_PREFETCH_MARKS_AFTER_LOGIN_DELAY_SECONDS", "1.5")).strip()
    try:
        return max(float(raw), 0.0)
    except ValueError:
        return 1.5


def _run_with_session_lock(record, operation):
    with record.scraper_lock:
        return operation()


# After a failed automatic portal login, wait this long before trying again,
# so a busy portal isn't hit with a login (and captcha) on every request.
_RELOGIN_RETRY_SECONDS = 60
# Portal answers that mean the saved password itself is wrong.
_PASSWORD_REJECTED_CODES = {"INCORRECT_PASSWORD", "INVALID_USERNAME"}


def _relogin_with_session_password(record, encrypted_password: str) -> bool:
    """
    Log in to the portal again with the session's saved password.

    Returns True when the portal accepted it, False when it rejected the
    password (the saved password is then removed and the student logs in
    once more). A failure that is not about the password (portal down,
    captcha, timeouts) raises PortalNetworkError, so the student stays
    signed in and the login is tried again later.
    """
    from services.credential_key_guard import credential_key_status

    login_id = getattr(record, "portal_login_id", None) or record.roll_number
    if time.time() < getattr(record, "portal_relogin_retry_after", 0.0):
        raise PortalNetworkError(
            "Portal login renewal is waiting before retrying",
            code="PORTAL_RELOGIN_RETRY_LATER",
            stage="SESSION_RENEWAL",
            retriable=True,
        )
    try:
        password = credential_crypto_service.decrypt(encrypted_password)
    except Exception:
        # The key in the server settings can't read it: never delete it.
        _logger.error(
            "[auth_service] Saved password for %s cannot be decrypted (key check: %s); left untouched",
            record.roll_number, credential_key_status(),
        )
        return False

    callback = getattr(record.scraper, "on_authenticated", None)
    record.scraper.on_authenticated = None
    # Start from a clean slate, as a normal login does. Old cookies can make
    # the portal skip its login form (DHONDI shows the dashboard instead).
    try:
        record.scraper.session.cookies.clear()
    except Exception:
        pass
    try:
        record.scraper.login(roll_number=login_id, password=password)
    except PortalAuthenticationError as exc:
        code = str(getattr(exc, "code", "") or "").upper()
        if code in _PASSWORD_REJECTED_CODES:
            _logger.info(
                "[auth_service] Portal rejected the saved password for %s [%s]; asking for a new login",
                record.roll_number, code,
            )
            session_store.forget_saved_password(record)
            return False
        record.portal_relogin_retry_after = time.time() + _RELOGIN_RETRY_SECONDS
        _logger.warning("[auth_service] Portal login renewal failed for %s [%s]; will retry",
                        record.roll_number, code or "LOGIN_FAILED")
        raise PortalNetworkError(
            f"Portal login renewal failed [{code or 'LOGIN_FAILED'}]",
            code="PORTAL_RELOGIN_FAILED",
            stage="SESSION_RENEWAL",
            retriable=True,
        ) from exc
    except PortalNetworkError as exc:
        record.portal_relogin_retry_after = time.time() + _RELOGIN_RETRY_SECONDS
        _logger.warning("[auth_service] Portal login renewal failed for %s [%s]; will retry",
                        record.roll_number, getattr(exc, "code", None) or type(exc).__name__)
        raise
    except Exception as exc:
        record.portal_relogin_retry_after = time.time() + _RELOGIN_RETRY_SECONDS
        _logger.warning("[auth_service] Portal login renewal failed for %s [%s]; will retry",
                        record.roll_number, type(exc).__name__)
        raise PortalNetworkError(
            "Portal login renewal failed",
            code="PORTAL_RELOGIN_FAILED",
            stage="SESSION_RENEWAL",
            retriable=True,
        ) from exc
    finally:
        record.scraper.on_authenticated = callback
    record.portal_relogin_retry_after = 0.0
    session_store.save_portal_cookies(record)
    _logger.info("[auth_service] Portal session renewed with the saved password for %s", record.roll_number)
    return True


def _try_refresh_portal_session(record):
    """
    Attempt to re-authenticate with the portal when session cookies have expired.
    Returns True if re-login succeeded, False otherwise.
    
    This happens when:
    - Portal cookies expire (20-60 min) but backend session is still valid (12 hours)
    - User clicks date/marks after being idle for 20+ minutes
    """
    college_id = getattr(record, "college_id", DEFAULT_COLLEGE_ID)
    encrypted_password = getattr(record, "encrypted_portal_password", None)
    if encrypted_password:
        # "Keep me signed in" (any college), or CMR's in-memory session credential.
        return _relogin_with_session_password(record, encrypted_password)
    if college_id == "cmr":
        _logger.warning(
            "[auth_service] Cannot refresh CMR portal session for %s: session credential unavailable",
            record.roll_number,
        )
        return False

    # ICFAI credentials are persisted only for linked accounts. Never look up
    # another college's credential by roll number.
    if college_id != DEFAULT_COLLEGE_ID:
        return False

    try:
        with SessionLocal() as db_session:
            credential = (
                db_session.query(PortalCredential)
                .filter(PortalCredential.roll_number == record.roll_number)
                .first()
            )
            
            if not credential or credential.status != "valid":
                _logger.warning(
                    "[auth_service] Cannot refresh portal session for %s: no valid credentials stored",
                    record.roll_number
                )
                return False
            
            # Decrypt the stored password. If the server's key can't read it,
            # the key in the settings changed: leave the row untouched so it
            # works again once the right key is back (credential_key_guard).
            try:
                password = credential_crypto_service.decrypt(credential.encrypted_password)
            except Exception:
                _logger.error(
                    "[auth_service] Stored password for %s cannot be decrypted; left untouched",
                    record.roll_number,
                )
                return False
            
            # Re-authenticate with portal to get fresh cookies
            _logger.info(
                "[auth_service] Portal session expired for %s, re-authenticating...",
                record.roll_number
            )
            
            # Ensure scraper has db_session for cookie storage
            if not record.scraper._db_session:
                from services.cookie_manager import CookieManager
                record.scraper._db_session = db_session
                record.scraper._cookie_manager = CookieManager(db_session)
            
            login_result = record.scraper.login(
                roll_number=record.roll_number,
                password=password
            )
            
            _logger.info(
                "[auth_service] Portal session refreshed successfully for %s",
                record.roll_number
            )
            return True
            
    except PortalAuthenticationError as exc:
        error_code = getattr(exc, "code", "UNKNOWN")
        _logger.warning(
            "[auth_service] Portal session refresh failed for %s [code=%s]: %s",
            record.roll_number, error_code, str(exc)
        )
        # If credentials are invalid, mark them in DB
        if error_code in ("INCORRECT_PASSWORD", "INVALID_USERNAME", "LOGIN_FAILED"):
            try:
                with SessionLocal() as db_session:
                    credential = (
                        db_session.query(PortalCredential)
                        .filter(PortalCredential.roll_number == record.roll_number)
                        .first()
                    )
                    if credential:
                        credential.status = "invalid"
                        db_session.commit()
            except Exception:
                pass
        return False
    except Exception as exc:
        _logger.warning(
            "[auth_service] Portal session refresh failed for %s: %s",
            record.roll_number, str(exc)
        )
        return False


def _run_with_portal_session_refresh(record, operation, operation_name="operation"):
    """
    Run an operation that may fail due to expired portal cookies.
    If SESSION_EXPIRED is caught, attempt to refresh portal session and retry once.
    """
    try:
        return operation()
    except PortalAuthenticationError as exc:
        error_code = getattr(exc, "code", "")
        
        # Only retry if it's a portal session expiry (not backend token missing)
        if not error_code.upper().startswith("SESSION_EXPIRED"):
            raise
        
        # Don't retry if it's backend session token not found
        error_msg = str(exc).lower()
        if "token not found" in error_msg:
            raise
        
        # Portal session expired - try to refresh cookies
        _logger.info(
            "[auth_service] %s failed with SESSION_EXPIRED for %s, attempting to refresh portal session",
            operation_name, record.roll_number
        )
        
        if not _try_refresh_portal_session(record):
            # Re-authentication failed, propagate original error
            raise
        
        # Re-authentication succeeded, retry the operation once
        _logger.info(
            "[auth_service] Retrying %s after portal session refresh for %s",
            operation_name, record.roll_number
        )
        return operation()


def _prefetch_marks_after_login(record, semester_id: str | None) -> None:
    delay = _prefetch_marks_after_login_delay_seconds()
    try:
        if delay > 0:
            time.sleep(delay)
        _run_with_session_lock(
            record,
            lambda: record.scraper.fetch_consolidated_marks(semester_id=semester_id, force_refresh=True),
        )
    except Exception:
        return


# A portal that can't be reached at all gets one retry (through the next
# proxy) instead of the full count: each try waits out a ~10 s connect timeout.
_UNREACHABLE_RETRY_ATTEMPTS = 2


def _run_with_network_retry(operation, on_unreachable=None):
    attempts = _portal_operation_retry_attempts()
    backoff = _portal_operation_retry_backoff_seconds()
    last_error = None

    for attempt in range(1, attempts + 1):
        try:
            return operation()
        except PortalNetworkError as exc:
            last_error = exc
            if not getattr(exc, "retriable", True):
                raise
            unreachable = portal_health.is_unreachable_error(exc)
            if unreachable and on_unreachable is not None:
                on_unreachable()
            if attempt >= attempts or (unreachable and attempt >= _UNREACHABLE_RETRY_ATTEMPTS):
                raise
            _logger.warning(
                "[retry] Network error on attempt %d/%d [%s] — retrying with next proxy/worker",
                attempt, attempts, getattr(exc, "code", exc),
            )
            if backoff > 0:
                time.sleep(backoff * attempt)

    if last_error is not None:
        raise last_error


def _resolve_semester_usage_context(payload: dict | None, fallback_semester_id: str | None = None) -> tuple[str | None, str | None]:
    payload = payload or {}
    resolved_id = str(payload.get("selected_semester") or fallback_semester_id or "").strip() or None

    resolved_label = None
    semesters = payload.get("semesters")
    if resolved_id and isinstance(semesters, list):
        for item in semesters:
            item_id = str((item or {}).get("id") or "").strip()
            if item_id == resolved_id:
                label = str((item or {}).get("label") or "").strip()
                if label:
                    resolved_label = label
                break

    return resolved_id, resolved_label


def _resolve_semester_label(data: dict) -> str | None:
    selected_id = str(data.get("selected_semester") or "").strip()
    semesters = data.get("semesters") or []
    for sem in semesters:
        if str(sem.get("id") or "").strip() == selected_id:
            return str(sem.get("label") or "").strip() or None
    return None


def _persist_subjects_from_login(roll_number: str, attendance_rows: list[dict]) -> None:
    try:
        from db.models.push_subscription import PushSubscription
        from db.session import SessionLocal as _SessionLocal
        with _SessionLocal() as session:
            has_sub = session.query(PushSubscription).filter(
                PushSubscription.roll_number == roll_number
            ).first()
        if not has_sub:
            return
        from services.timetable_subject_resolver import resolve_and_cache_subjects_for_student
        resolve_and_cache_subjects_for_student(roll_number, attendance_rows)
    except Exception:
        pass


def _raise_if_cancelled(cancel_event: threading.Event | None) -> None:
    if cancel_event is not None and cancel_event.is_set():
        raise CancelledError("Login was cancelled")


_login_concurrency_limit = max(1, int(os.getenv("LOGIN_MAX_WORKERS", "4")))
_login_concurrency = threading.BoundedSemaphore(_login_concurrency_limit)


def login_user(
    roll_number: str,
    password: str,
    user_agent: str | None = None,
    cancel_event: threading.Event | None = None,
    on_authenticated=None,
    college_id: str | None = None,
    keep_signed_in: bool = False,
) -> dict:
    """Run one portal login within the process-wide concurrency bound.

    on_authenticated, if given, is called once the portal accepts the credentials.
    keep_signed_in keeps the session until logout and saves the portal
    password, encrypted, so the portal login can be renewed automatically.
    """
    try:
        resolved_college_id = resolve_login_college_id(college_id)
    except CollegeUnavailableError as exc:
        raise PortalAuthenticationError(str(exc), code="COLLEGE_NOT_ENABLED") from exc
    except ValueError as exc:
        raise PortalAuthenticationError("Unknown college", code="INVALID_COLLEGE") from exc

    if not _login_concurrency.acquire(blocking=False):
        raise PortalNetworkError(
            "Login capacity is currently full",
            code="LOGIN_QUEUE_FULL",
            stage="LOGIN_ADMISSION",
            retriable=False,
            http_status=503,
        )
    try:
        return _login_user_impl(
            roll_number,
            password,
            user_agent,
            cancel_event,
            on_authenticated,
            resolved_college_id,
            keep_signed_in,
        )
    finally:
        _login_concurrency.release()


def _login_user_impl(
    roll_number: str,
    password: str,
    user_agent: str | None = None,
    cancel_event: threading.Event | None = None,
    on_authenticated=None,
    college_id: str = DEFAULT_COLLEGE_ID,
    keep_signed_in: bool = False,
) -> dict:
    started = time.perf_counter()
    data = None
    scraper = None
    last_retryable_exc = None

    max_ip_attempts = _portal_operation_retry_attempts()
    backoff = _portal_operation_retry_backoff_seconds()

    from services.tier_selector import get_scraper_config, mark_current_tier_failed
    from services.stage_preserving_session import StagePreservingSession
    from db.session import SessionLocal

    if college_id == DEFAULT_COLLEGE_ID:
        for attempt in range(1, max_ip_attempts + 1):
            _raise_if_cancelled(cancel_event)
            base_url, stage_prefix = get_scraper_config()
            session = StagePreservingSession(stage_prefix=stage_prefix)
            db = SessionLocal()
            try:
                candidate = create_portal_scraper(
                    college_id,
                    session=session,
                    base_url=base_url,
                    db_session=db,
                )
                if on_authenticated is not None:
                    candidate.on_authenticated = on_authenticated
                data = candidate.login(roll_number=roll_number, password=password)
                _raise_if_cancelled(cancel_event)
                scraper = candidate
                break
            except PortalNetworkError as exc:
                session.close()
                last_retryable_exc = exc
                error_code = str(getattr(exc, "code", "") or "").upper()
                is_timeout = error_code.endswith("_TIMEOUT")
                is_confirmed_block = "_HTTP_403" in error_code or error_code == "PORTAL_BLOCKED"

                if is_confirmed_block:
                    mark_current_tier_failed(base_url=base_url, is_session_issue=False)
                elif is_timeout:
                    _logger.info(
                        "[login_user] Timeout on attempt %d/%d (portal slow, no tier penalty) [%s]",
                        attempt, max_ip_attempts, error_code,
                    )
                else:
                    mark_current_tier_failed(base_url=base_url, is_session_issue=True)

                if not getattr(exc, "retriable", True) or attempt >= max_ip_attempts:
                    break
                _logger.warning(
                    "[login_user] Network error attempt %d/%d [%s] — retrying with next tier",
                    attempt, max_ip_attempts, error_code or type(exc).__name__,
                )
                if backoff > 0:
                    time.sleep(backoff)
                continue
            except PortalAuthenticationError as exc:
                session.close()
                if exc.code == "LOGIN_FAILED" and attempt < max_ip_attempts:
                    last_retryable_exc = exc
                    mark_current_tier_failed(base_url=base_url, is_session_issue=True)
                    if backoff > 0:
                        time.sleep(backoff)
                    continue
                raise
            except Exception:
                session.close()
                raise
            finally:
                db.close()
    else:
        # CMR talks directly to DHONDI. It must never inherit ICFAI's Lambda,
        # API Gateway or proxy rotation because those tiers hold ICFAI state.
        _raise_if_cancelled(cancel_event)
        db = SessionLocal()
        candidate = None
        try:
            candidate = create_portal_scraper(
                college_id,
                session=None,
                base_url=None,
                db_session=db,
            )
            if on_authenticated is not None:
                candidate.on_authenticated = on_authenticated
            data = candidate.login(roll_number=roll_number, password=password)
            _raise_if_cancelled(cancel_event)
            scraper = candidate
        except PortalNetworkError as exc:
            if candidate is not None:
                candidate.session.close()
            last_retryable_exc = exc
        except Exception:
            if candidate is not None:
                candidate.session.close()
            raise
        finally:
            db.close()

    if data is None:
        if isinstance(last_retryable_exc, PortalNetworkError):
            observe_scrape(
                success=False,
                duration_ms=(time.perf_counter() - started) * 1000,
                failure_kind="network",
                failure_code=getattr(last_retryable_exc, "code", None),
                failure_stage=getattr(last_retryable_exc, "stage", None),
                retriable=getattr(last_retryable_exc, "retriable", None),
            )
        if last_retryable_exc is not None:
            raise last_retryable_exc
        raise PortalNetworkError("No portal tier completed login", code="PORTAL_UNREACHABLE")

    try:
        canonical_roll = str(data.get("student_roll_number") or roll_number).strip().upper()
        resolved_user_name = str(data.get("student_name") or canonical_roll).strip() or canonical_roll
        # The ICFAI portal sometimes gives no name. Preserve its existing
        # registry fallback; CMR guest sessions intentionally make no DB lookup.
        if (
            college_id == DEFAULT_COLLEGE_ID
            and resolved_user_name.upper() == canonical_roll
        ):
            known_name = get_known_display_name(canonical_roll)
            if known_name:
                resolved_user_name = known_name
                data["student_name"] = known_name
        resolved_photo_url = data.get("student_photo_url")

        attendance_rows = data.get("attendance") or []
        total_attended = sum(int(row.get("attended") or 0) for row in attendance_rows)
        total_sessions = sum(int(row.get("sessions") or 0) for row in attendance_rows)
        overall_percent = round((total_attended / total_sessions) * 100, 1) if total_sessions > 0 else None

        _raise_if_cancelled(cancel_event)
        encrypted_session_password = None
        # CMR always keeps it for this session (in memory) to renew DHONDI
        # cookies. "Keep me signed in" also saves it with the session so the
        # portal login can be renewed after a restart (session_store.create).
        if college_id == "cmr" or keep_signed_in:
            try:
                encrypted_session_password = credential_crypto_service.encrypt(password)
            except Exception:
                # Login remains usable even if session renewal cannot be enabled.
                _logger.warning(
                    "Could not encrypt the session credential for %s",
                    canonical_roll,
                )
        record = session_store.create(
            roll_number=canonical_roll,
            scraper=scraper,
            user_name=resolved_user_name,
            photo_url=resolved_photo_url,
            attendance_percent=overall_percent,
            user_agent=user_agent,
            program_sn=data.get("program_sn"),
            program_full=data.get("program_full"),
            selected_semester_label=_resolve_semester_label(data),
            college_id=college_id,
            portal_login_id=roll_number,
            encrypted_portal_password=encrypted_session_password,
            keep_signed_in=keep_signed_in,
        )
        if cancel_event is not None and cancel_event.is_set():
            session_store.revoke(record.token)
            raise CancelledError("Login was cancelled")

        if college_id == "cmr":
            try:
                from colleges.cmr.student_service import register_student_login as register_cmr_student
                register_cmr_student(
                    canonical_roll,
                    display_name=resolved_user_name,
                    program=data.get("program_full"),
                    current_semester=data.get("current_term") or _resolve_semester_label(data),
                    section=data.get("section") or data.get("program_sn"),
                    attendance_percent=overall_percent,
                )
            except Exception:
                # Social registration must never break attendance login. The
                # migration can be applied independently before CMR is enabled.
                _logger.warning("Could not update CMR social registry", exc_info=True)

        if attendance_rows:
            subjects = []
            for item in attendance_rows:
                abbr = str(item.get("course_abbr", "")).strip().upper()
                section = str(item.get("section", "")).strip().upper()
                if abbr and section:
                    subjects.append({"abbr": abbr, "section": section})
            if subjects:
                record.cached_subjects = subjects
            record.cached_attendance_rows = list(attendance_rows)

            if college_id == DEFAULT_COLLEGE_ID:
                threading.Thread(
                    target=_persist_subjects_from_login,
                    args=(canonical_roll, list(attendance_rows)),
                    daemon=True,
                    name=f"subj-cache-{canonical_roll}",
                ).start()


        if _prefetch_marks_after_login_enabled():
            threading.Thread(
                target=_prefetch_marks_after_login,
                args=(record, data.get("selected_semester")),
                daemon=True,
            ).start()

        observe_scrape(success=True, duration_ms=(time.perf_counter() - started) * 1000)

        if college_id == DEFAULT_COLLEGE_ID:
            register_student_login(
                canonical_roll, "guest",
                display_name=resolved_user_name,
                attendance_percent=overall_percent,
                user_agent=user_agent,
                program=data.get("program_full"),
                current_semester=_resolve_semester_label(data),
                section=main_section(attendance_rows),
            )

        return {
            **data,
            "token": record.token,
            "roll_number": canonical_roll,
            "college_id": college_id,
            **session_store.expiry_payload(record),
        }
    except PortalNetworkError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="network", failure_code=getattr(exc, "code", None),
                       failure_stage=getattr(exc, "stage", None), retriable=getattr(exc, "retriable", None))
        raise
    except PortalAuthenticationError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="auth", failure_code=getattr(exc, "code", None))
        raise
    except Exception:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000, failure_kind="unknown")
        raise


def _save_student_snapshot(record, attendance_items: list[dict]) -> None:
    """
    Save the student's current overall attendance when they open the app on an
    existing session, so friends in Friend Circle see what the student sees.
    Best effort: it must never break the attendance response.
    """
    try:
        attended = sum(int(row.get("attended") or 0) for row in attendance_items)
        sessions = sum(int(row.get("sessions") or 0) for row in attendance_items)
        percent = round((attended / sessions) * 100, 1) if sessions > 0 else None
        if getattr(record, "college_id", DEFAULT_COLLEGE_ID) == "cmr":
            from colleges.cmr.student_service import refresh_attendance_snapshot
            refresh_attendance_snapshot(
                record.roll_number,
                attendance_percent=percent,
                display_name=record.user_name,
            )
            return
        refresh_student_snapshot(
            record.roll_number,
            attendance_percent=percent,
            display_name=record.user_name,
            program=record.program_full,
            current_semester=record.selected_semester_label,
            section=main_section(attendance_items),
        )
    except Exception:
        _logger.warning("Could not save attendance snapshot for %s", getattr(record, "roll_number", "?"), exc_info=True)


def fetch_attendance_for_semester(token: str, semester_id: str | None, program_id: str | None = None, force_refresh: bool = False) -> dict:
    record = session_store.get(token)
    if record is None:
        raise PortalAuthenticationError("Session token not found while fetching attendance", code="SESSION_EXPIRED")

    started = time.perf_counter()
    try:
        # Wrap with portal session refresh - will auto re-login if cookies expired
        payload = _run_with_session_lock(
            record,
            lambda: _run_with_portal_session_refresh(
                record,
                lambda: _run_with_network_retry(
                    lambda: record.scraper.fetch_attendance_for_semester(
                        semester_id=semester_id,
                        program_id=program_id,
                        force_refresh=force_refresh,
                    ),
                    on_unreachable=lambda: portal_health.record_unreachable(record.college_id),
                ),
                operation_name="fetch_attendance_for_semester"
            )
        )
        if force_refresh:
            portal_health.record_ok(record.college_id)
        observe_scrape(success=True, duration_ms=(time.perf_counter() - started) * 1000)
        resolved_id, resolved_label = _resolve_semester_usage_context(payload, semester_id)
        observe_sync_attendance(semester_id=resolved_id, semester_label=resolved_label, college_id=getattr(record, "college_id", None))

        attendance_items = payload.get("attendance", [])
        # Timetable subjects always follow the login (current) semester;
        # viewing a past semester must not overwrite them.
        is_current_semester = (
            not record.selected_semester_label
            or _resolve_semester_label(payload) == record.selected_semester_label
        )
        if attendance_items and is_current_semester:
            subjects = []
            for item in attendance_items:
                abbr = str(item.get("course_abbr", "")).strip().upper()
                section = str(item.get("section", "")).strip().upper()
                if abbr and section:
                    subjects.append({"abbr": abbr, "section": section})
            if subjects:
                record.cached_subjects = subjects
            record.cached_attendance_rows = list(attendance_items)
            _save_student_snapshot(record, attendance_items)

        return payload
    except PortalNetworkError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="network", failure_code=getattr(exc, "code", None),
                       failure_stage=getattr(exc, "stage", None), retriable=getattr(exc, "retriable", None))
        raise
    except PortalAuthenticationError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="auth", failure_code=getattr(exc, "code", None))
        raise
    except Exception:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000, failure_kind="unknown")
        raise


def fetch_subject_history(token: str, semester_id: str | None, date: str | None, program_id: str | None = None) -> dict:
    record = session_store.get(token)
    if record is None:
        raise PortalAuthenticationError("Session token not found while fetching attendance history", code="SESSION_EXPIRED")

    started = time.perf_counter()
    try:
        # Wrap with portal session refresh - will auto re-login if cookies expired
        payload = _run_with_session_lock(
            record,
            lambda: _run_with_portal_session_refresh(
                record,
                lambda: _run_with_network_retry(
                    lambda: record.scraper.fetch_subject_attendance_history(
                        semester_id=semester_id,
                        date=date,
                        program_id=program_id,
                    )
                ),
                operation_name="fetch_subject_attendance_history"
            )
        )
        observe_scrape(success=True, duration_ms=(time.perf_counter() - started) * 1000)
        resolved_id, resolved_label = _resolve_semester_usage_context(payload, semester_id)
        observe_history_open(semester_id=resolved_id, semester_label=resolved_label, college_id=getattr(record, "college_id", None))
        return payload
    except PortalNetworkError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="network", failure_code=getattr(exc, "code", None),
                       failure_stage=getattr(exc, "stage", None), retriable=getattr(exc, "retriable", None))
        raise
    except PortalAuthenticationError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="auth", failure_code=getattr(exc, "code", None))
        raise
    except Exception:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000, failure_kind="unknown")
        raise


def fetch_consolidated_marks(token: str, semester_id: str | None, force_refresh: bool = False, program_id: str | None = None) -> dict:
    record = session_store.get(token)
    if record is None:
        raise PortalAuthenticationError("Session token not found while fetching consolidated marks", code="SESSION_EXPIRED")

    started = time.perf_counter()
    try:
        # Wrap with portal session refresh - will auto re-login if cookies expired
        payload = _run_with_session_lock(
            record,
            lambda: _run_with_portal_session_refresh(
                record,
                lambda: _run_with_network_retry(
                    lambda: record.scraper.fetch_consolidated_marks(
                        semester_id=semester_id,
                        force_refresh=force_refresh,
                        program_id=program_id,
                    )
                ),
                operation_name="fetch_consolidated_marks"
            )
        )
        observe_scrape(success=True, duration_ms=(time.perf_counter() - started) * 1000)
        resolved_id, resolved_label = _resolve_semester_usage_context(payload, semester_id)
        observe_marks_open(semester_id=resolved_id, semester_label=resolved_label, college_id=getattr(record, "college_id", None))


        return payload
    except PortalNetworkError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="network", failure_code=getattr(exc, "code", None),
                       failure_stage=getattr(exc, "stage", None), retriable=getattr(exc, "retriable", None))
        raise
    except PortalAuthenticationError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="auth", failure_code=getattr(exc, "code", None))
        raise
    except Exception:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000, failure_kind="unknown")
        raise


def fetch_mid_examinations(
    token: str,
    exam_id: str | None = None,
    force_refresh: bool = False,
) -> dict:
    record = session_store.get(token)
    if record is None:
        raise PortalAuthenticationError(
            "Session token not found while fetching mid examinations",
            code="SESSION_EXPIRED",
        )
    if getattr(record, "college_id", DEFAULT_COLLEGE_ID) != "cmr":
        raise PortalFeatureNotSupportedError("cmr_mid_examinations")
    return _run_with_session_lock(
        record,
        lambda: _run_with_portal_session_refresh(
            record,
            lambda: _run_with_network_retry(
                lambda: record.scraper.fetch_mid_examinations(
                    exam_id=exam_id,
                    force_refresh=force_refresh,
                )
            ),
            operation_name="fetch_mid_examinations",
        ),
    )


def fetch_cmr_feed(token: str, force_refresh: bool = False) -> dict:
    record = session_store.get(token)
    if record is None:
        raise PortalAuthenticationError(
            "Session token not found while fetching CMR feed",
            code="SESSION_EXPIRED",
        )
    if getattr(record, "college_id", DEFAULT_COLLEGE_ID) != "cmr":
        raise PortalFeatureNotSupportedError("cmr_feed")
    return _run_with_session_lock(
        record,
        lambda: _run_with_portal_session_refresh(
            record,
            lambda: _run_with_network_retry(
                lambda: record.scraper.fetch_feed(force_refresh=force_refresh)
            ),
            operation_name="fetch_cmr_feed",
        ),
    )


def fetch_cmr_feed_document(token: str, document_hash: str) -> dict:
    record = session_store.get(token)
    if record is None:
        raise PortalAuthenticationError(
            "Session token not found while fetching CMR feed document",
            code="SESSION_EXPIRED",
        )
    if getattr(record, "college_id", DEFAULT_COLLEGE_ID) != "cmr":
        raise PortalFeatureNotSupportedError("cmr_feed")
    return _run_with_session_lock(
        record,
        lambda: _run_with_portal_session_refresh(
            record,
            lambda: _run_with_network_retry(
                lambda: record.scraper.fetch_feed_document(document_hash)
            ),
            operation_name="fetch_cmr_feed_document",
        ),
    )


def fetch_faculty_contacts(token: str, semester_id: str | None, force_refresh: bool = False, program_id: str | None = None) -> dict:
    record = session_store.get(token)
    if record is None:
        raise PortalAuthenticationError("Session token not found while fetching faculty contacts", code="SESSION_EXPIRED")

    started = time.perf_counter()
    try:
        # Wrap with portal session refresh - will auto re-login if cookies expired
        payload = _run_with_session_lock(
            record,
            lambda: _run_with_portal_session_refresh(
                record,
                lambda: _run_with_network_retry(
                    lambda: record.scraper.fetch_faculty_contacts(
                        semester_id=semester_id,
                        force_refresh=force_refresh,
                        program_id=program_id,
                    )
                ),
                operation_name="fetch_faculty_contacts"
            )
        )
        observe_scrape(success=True, duration_ms=(time.perf_counter() - started) * 1000)
        return payload
    except PortalNetworkError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="network", failure_code=getattr(exc, "code", None),
                       failure_stage=getattr(exc, "stage", None), retriable=getattr(exc, "retriable", None))
        raise
    except PortalAuthenticationError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="auth", failure_code=getattr(exc, "code", None))
        raise
    except Exception:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000, failure_kind="unknown")
        raise


def fetch_grade_list(token: str, force_refresh: bool = False) -> dict:
    record = session_store.get(token)
    if record is None:
        raise PortalAuthenticationError("Session token not found while fetching grade list", code="SESSION_EXPIRED")

    started = time.perf_counter()
    try:
        payload = _run_with_session_lock(
            record,
            lambda: _run_with_portal_session_refresh(
                record,
                lambda: _run_with_network_retry(
                    lambda: record.scraper.fetch_grade_list(force_refresh=force_refresh)
                ),
                operation_name="fetch_grade_list"
            )
        )
        observe_scrape(success=True, duration_ms=(time.perf_counter() - started) * 1000)
        return payload
    except PortalNetworkError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="network", failure_code=getattr(exc, "code", None),
                       failure_stage=getattr(exc, "stage", None), retriable=getattr(exc, "retriable", None))
        raise
    except PortalAuthenticationError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="auth", failure_code=getattr(exc, "code", None))
        raise
    except Exception:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000, failure_kind="unknown")
        raise


def _name_payload(record) -> dict:
    """The student's display name for a restored session. Sessions created
    while the portal gave no name hold the roll number; fix them from the
    registry so the app can show the real name without a new login."""
    roll = (record.roll_number or "").strip().upper()
    name = (record.user_name or "").strip()
    if (
        (not name or name.upper() == roll)
        and getattr(record, "college_id", DEFAULT_COLLEGE_ID) == DEFAULT_COLLEGE_ID
    ):
        name = get_known_display_name(roll) or ""
        if name:
            record.user_name = name
    return {"student_name": name} if name and name.upper() != roll else {}


def get_session_status(token: str) -> dict:
    record = session_store.get(token)
    if record is None:
        return {"session_status": "expired"}

    # Another request just found the portal unreachable: say so at once
    # rather than making this student wait out the same timeouts.
    if portal_health.is_down(record.college_id):
        return {
            "session_status": "unknown",
            "portal_status": "down",
            "college_id": record.college_id,
            **_name_payload(record),
            **session_store.expiry_payload(record),
        }

    started = time.perf_counter()
    try:
        _run_with_session_lock(
            record,
            lambda: _run_with_portal_session_refresh(
                record,
                lambda: _run_with_network_retry(
                    lambda: record.scraper.fetch_attendance_for_semester(force_refresh=True),
                    on_unreachable=lambda: portal_health.record_unreachable(record.college_id),
                ),
                operation_name="get_session_status",
            ),
        )
        portal_health.record_ok(record.college_id)
        observe_scrape(success=True, duration_ms=(time.perf_counter() - started) * 1000)
        return {
            "session_status": "linked",
            "portal_status": "up",
            "college_id": record.college_id,
            **_name_payload(record),
            **session_store.expiry_payload(record),
        }
    except PortalNetworkError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="network", failure_code=getattr(exc, "code", None),
                       failure_stage=getattr(exc, "stage", None), retriable=getattr(exc, "retriable", None))
        return {
            "session_status": "unknown",
            "portal_status": "down" if portal_health.is_unreachable_error(exc) else "unknown",
            "college_id": record.college_id,
            **_name_payload(record),
            **session_store.expiry_payload(record),
        }
    except PortalAuthenticationError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="auth", failure_code=getattr(exc, "code", None))
        session_store.revoke(token)
        return {"session_status": "expired"}
    except Exception:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000, failure_kind="unknown")
        return {
            "session_status": "unknown",
            "college_id": record.college_id,
            **_name_payload(record),
            **session_store.expiry_payload(record),
        }


def logout_user(token: str) -> dict:
    """Revoke an Attend75 guest session. The operation is idempotent."""
    return {"revoked": session_store.revoke(token)}


def track_feature_usage_event(
    token: str,
    feature_name: str,
    action_type: str,
    subject_code: str | None = None,
    subject_name: str | None = None,
    attendance_date: str | None = None,
) -> dict:
    record = session_store.get(token)
    if record is None:
        raise PortalAuthenticationError("Session token not found while tracking feature usage", code="SESSION_EXPIRED")

    record_feature_usage_event(
        feature_name=feature_name,
        action_type=action_type,
        user_identifier=record.roll_number,
        subject_code=subject_code,
        subject_name=subject_name,
        attendance_date=attendance_date,
        college_id=getattr(record, "college_id", None),
    )

    return {"tracked": True}


def get_mails_sent(token: str) -> dict:
    record = session_store.get(token)
    if record is None:
        raise PortalAuthenticationError("Session token not found while fetching mails sent count", code="SESSION_EXPIRED")

    count = get_user_mails_sent_count(record.roll_number)
    return {"mails_sent": count, "user_identifier": record.roll_number}


def calculate_attendance_streak(token: str, semester_id: str | None, program_id: str | None = None) -> dict:
    """Calculate current streak: consecutive academic days with full attendance, counting backwards from most recent."""
    record = session_store.get(token)
    if record is None:
        raise PortalAuthenticationError("Session token not found while calculating streak", code="SESSION_EXPIRED")

    started = time.perf_counter()
    try:
        # Wrap with portal session refresh - will auto re-login if cookies expired
        payload = _run_with_session_lock(
            record,
            lambda: _run_with_portal_session_refresh(
                record,
                lambda: _run_with_network_retry(
                    lambda: record.scraper.fetch_subject_attendance_history(
                        semester_id=semester_id,
                        date=None,
                        program_id=program_id,
                    )
                ),
                operation_name="calculate_attendance_streak"
            )
        )
        observe_scrape(success=True, duration_ms=(time.perf_counter() - started) * 1000)

        history_by_date = payload.get("history_by_date", {})
        if not history_by_date:
            return {"streak": 0, "selected_semester": payload.get("selected_semester")}

        sorted_dates = sorted(history_by_date.keys(), reverse=True)
        streak = 0

        for date_key in sorted_dates:
            entries = history_by_date[date_key]
            if not isinstance(entries, list) or len(entries) == 0:
                continue

            all_present = all(
                entry.get("attended") is True
                for entry in entries
                if isinstance(entry, dict)
            )

            if all_present:
                streak += 1
            else:
                break

        return {
            "streak": streak,
            "selected_semester": payload.get("selected_semester"),
        }
    except PortalNetworkError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="network", failure_code=getattr(exc, "code", None),
                       failure_stage=getattr(exc, "stage", None), retriable=getattr(exc, "retriable", None))
        raise
    except PortalAuthenticationError as exc:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000,
                       failure_kind="auth", failure_code=getattr(exc, "code", None))
        raise
    except Exception:
        observe_scrape(success=False, duration_ms=(time.perf_counter() - started) * 1000, failure_kind="unknown")
        raise
