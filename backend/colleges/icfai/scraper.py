import os
import re
import time
import base64
import copy
import logging
from datetime import datetime
from urllib.parse import unquote_plus, urljoin

import requests
from bs4 import BeautifulSoup

from colleges.contracts import PortalAuthenticationError, PortalNetworkError
from services.captcha_solver import CaptchaSolveError, fetch_and_solve


def _student_name_from_cookie(raw_value: str, roll_number: str) -> str | None:
    """Decode the portal's URL-encoded "Name" cookie (e.g. "IBRAN+ANSARI").

    Returns None when the cookie is empty or only repeats the roll number.
    """
    name = " ".join(unquote_plus(raw_value or "").split())
    if not name or name.upper() == (roll_number or "").strip().upper():
        return None
    return name


# The Lambda proxy gives up on a portal connection after about 10 s and answers
# with its own coded error instead of a portal page. That reply after a full
# connect wait is the "This site can't be reached" case: the portal is down,
# not slow, so retrying through another proxy will not help.
_PROXY_CONNECT_WAIT_SECONDS = 8.0


def _proxy_could_not_reach_portal(response) -> bool:
    if response is None or int(getattr(response, "status_code", 0) or 0) < 500:
        return False
    elapsed = getattr(response, "elapsed", None)
    if elapsed is None or elapsed.total_seconds() < _PROXY_CONNECT_WAIT_SECONDS:
        return False
    try:
        body = response.json()
    except Exception:
        return False
    return (
        isinstance(body, dict)
        and body.get("contract_version") == 1
        and body.get("success") is False
        and body.get("code") == "INTERNAL_ERROR"
    )


class PortalScraper:
    def __init__(self, session: requests.Session | None = None, base_url: str | None = None, db_session = None):
        # Called once the portal has accepted the credentials, before the slower
        # post-login navigation. The async login job uses it to report progress.
        self.on_authenticated = None
        # Last non-empty semester list seen on the attendance page. A semester
        # with no data yet renders without the semester dropdown, so without this
        # the app would lose the list (and the way back to other semesters).
        self._known_semesters: list[dict[str, str]] = []
        self._logger = logging.getLogger(__name__)
        self.session = session or requests.Session()

        # Set realistic browser headers to avoid portal blocking automated requests
        # Portal returns "Unauthorized user" error without proper User-Agent
        self.session.headers.update({
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
            'Accept-Encoding': 'gzip, deflate',
            'Connection': 'keep-alive',
            'Upgrade-Insecure-Requests': '1',
        })

        self.base_url = base_url or os.getenv("PORTAL_BASE_URL", "http://111.93.16.209/sz")
        self.login_path = os.getenv("PORTAL_LOGIN_PATH", "login.aspx")

        # Database session for cookie storage (optional)
        self._db_session = db_session
        self._cookie_manager = None
        if db_session:
            from services.cookie_manager import CookieManager
            self._cookie_manager = CookieManager(db_session)

        # Generate a unique session ID for this scraper instance
        # Workers will use this to maintain portal cookies server-side
        import uuid
        self._worker_session_id = str(uuid.uuid4())

        # Worker rotation — pick an active worker URL from the rotator.
        # Falls back to direct portal access if no workers are configured.
        from services.worker_rotator import worker_rotator as _rotator
        self._rotator = _rotator
        self._worker_base: str | None = self._resolve_worker_base()

        # API Gateway rotation (Tier 2 fallback) — when all Cloudflare Workers are
        # blocked, route requests through AWS API Gateway (Fireprox) for IP rotation.
        from services.api_gateway_rotator import api_gateway_rotator as _api_gateway_rotator
        self._api_gateway_rotator = _api_gateway_rotator
        self._api_gateway_base: str | None = None

        # Proxy rotation (Tier 3 fallback) — when API Gateways are also blocked,
        # route requests through a datacenter proxy IP instead.
        # Falls back to direct access if no proxies are configured or all blocked.
        from services.proxy_rotator import proxy_rotator as _proxy_rotator
        self._proxy_rotator = _proxy_rotator
        self._apply_fallback_tiers()
        # Split timeout into (connect_timeout, read_timeout):
        #   connect_timeout — max time to establish a TCP connection to the portal.
        #                     10s: if the portal isn't reachable in 10s, fail fast.
        #   read_timeout    — max time waiting for the portal to send data back
        #                     after the connection is open. Portal pages are slow
        #                     (15-25s each), so we give them up to 90s to respond.
        #                     If they respond in 5s, we get the data in 5s — this
        #                     is a ceiling, not a fixed wait.
        _connect_timeout = float(os.getenv("PORTAL_CONNECT_TIMEOUT_SECONDS", "10"))
        _read_timeout = float(os.getenv("PORTAL_REQUEST_TIMEOUT_SECONDS", "90"))
        self.request_timeout = (_connect_timeout, _read_timeout)
        self.marks_request_timeout = (
            _connect_timeout,
            max(float(os.getenv("PORTAL_MARKS_REQUEST_TIMEOUT_SECONDS", "7")), 1.0),
        )
        retry_attempts_raw = str(os.getenv("PORTAL_MARKS_TABLE_RETRY_ATTEMPTS", "2")).strip()
        retry_delay_raw = str(os.getenv("PORTAL_MARKS_TABLE_RETRY_DELAY_SECONDS", "1.2")).strip()
        try:
            parsed_retry_attempts = int(retry_attempts_raw)
        except ValueError:
            parsed_retry_attempts = 2
        try:
            parsed_retry_delay = float(retry_delay_raw)
        except ValueError:
            parsed_retry_delay = 1.2
        self.marks_table_retry_attempts = max(parsed_retry_attempts, 0)
        self.marks_table_retry_delay_seconds = max(parsed_retry_delay, 0.0)
        max_attempts_raw = str(os.getenv("PORTAL_MARKS_MAX_PATH_ATTEMPTS", "0")).strip()
        try:
            parsed_max_attempts = int(max_attempts_raw)
        except ValueError:
            parsed_max_attempts = 0
        # 0 means probe all known candidate paths.
        self.max_marks_path_attempts = max(parsed_max_attempts, 0)
        self._preferred_marks_path: str | None = None
        self._attendance_cache_ttl_seconds = max(float(os.getenv("PORTAL_ATTENDANCE_CACHE_TTL_SECONDS", "20")), 0.0)
        self._marks_cache_ttl_seconds = max(float(os.getenv("PORTAL_MARKS_CACHE_TTL_SECONDS", "45")), 0.0)
        self._attendance_cache: dict[str, tuple[float, dict]] = {}
        self._marks_cache: dict[str, tuple[float, dict]] = {}
        self._faculty_cache_ttl_seconds = max(float(os.getenv("PORTAL_FACULTY_CACHE_TTL_SECONDS", "60")), 0.0)
        self._faculty_cache: dict[str, tuple[float, dict]] = {}
        # CGPA cache: single entry per session (not semester-specific), TTL 5 min
        self._cgpa_cache_ttl_seconds = max(float(os.getenv("PORTAL_CGPA_CACHE_TTL_SECONDS", "300")), 0.0)
        self._cgpa_cache: dict[str, tuple[float, dict]] = {}
        self._history_cache_ttl_seconds = max(float(os.getenv("PORTAL_HISTORY_CACHE_TTL_SECONDS", "600")), 0.0)
        self._history_cache: dict[str, tuple[float, dict[str, list[dict[str, str | bool]]]]] = {}
        self._last_courses_name_map: dict[str, str] = {}
        # Note: User-Agent is already set in __init__ - don't override it here
        # Keep X-Session-ID for worker-side cookie management
        self.session.headers.update({
            "X-Session-ID": self._worker_session_id,
        })

    def _save_cookies_to_db(self, roll_number: str) -> None:
        """Save current session cookies to database for Lambda/Worker reuse."""
        if not self._cookie_manager:
            return

        # Convert session cookies to dict
        cookies_dict = {}
        for cookie in self.session.cookies:
            cookies_dict[cookie.name] = cookie.value

        if cookies_dict:
            self._cookie_manager.save_cookies(roll_number, cookies_dict)
            self._logger.info(
                f"[PortalScraper] Saved {len(cookies_dict)} cookies to database for {roll_number}"
            )

    def _load_cookies_from_db(self, roll_number: str) -> bool:
        """Load cookies from database into session. Returns True if cookies were loaded."""
        if not self._cookie_manager:
            return False

        cookies_dict = self._cookie_manager.load_cookies(roll_number)
        if not cookies_dict:
            return False

        # Inject cookies into session
        for name, value in cookies_dict.items():
            self.session.cookies.set(name, value, domain="", path="/")

        self._logger.info(
            f"[PortalScraper] Loaded {len(cookies_dict)} cookies from database for {roll_number}"
        )
        return True

    def _delete_cookies_from_db(self, roll_number: str) -> None:
        """Delete cookies from database (on logout or session expiry)."""
        if not self._cookie_manager:
            return

        self._cookie_manager.delete_session(roll_number)
        self._logger.info(f"[PortalScraper] Deleted cookies from database for {roll_number}")

    def _get_roll_number_from_cookies(self) -> str | None:
        """Extract roll number from current session cookies."""
        # Try multiple cookie names that might contain the roll number
        candidates = ['UserID', 'Enrolno', 'CurrentSession']

        for name in candidates:
            value = self.session.cookies.get(name)
            if value:
                # Roll numbers are typically uppercase and numeric
                value = str(value).strip().upper()
                if value and len(value) > 5:  # Reasonable roll number length
                    return value

        return None

    def _ensure_cookies_loaded(self) -> None:
        """
        Ensure cookies are loaded before fetch operations.
        If no cookies in session but database has them, load from database.
        This enables Lambda/Worker to reuse sessions without re-login.
        """
        if not self._cookie_manager:
            return

        # Check if we already have authentication cookies
        has_auth_cookies = any(
            self.session.cookies.get(name)
            for name in ['ASP.NET_SessionId', 'UserID', 'Enrolno']
        )

        if has_auth_cookies:
            return  # Already authenticated

        # Try to load from database using roll number from previous session
        # In a Lambda/Worker scenario, the roll number would be passed as parameter
        # For now, we'll rely on the calling code to set cookies beforehand
        # or call _load_cookies_from_db() explicitly with the roll number
        self._logger.debug("[PortalScraper] No auth cookies in session, may need to load from DB")

    def login(self, roll_number: str, password: str) -> dict:
        # Cloudflare Workers are too slow for login (10+ s navigation timeouts).
        # Disable them and let _apply_fallback_tiers() pick the best available
        # tier: Lambda (Tier 1) → API Gateway (Tier 2) → HTTP proxy (Tier 3) → direct.
        self._worker_base = None
        self._apply_fallback_tiers()

        # Log which tier is actually being used so dashboards are meaningful.
        if self._api_gateway_base:
            self._logger.info(
                "[PortalScraper.login] Tier 2 — API Gateway: %s", self._api_gateway_base
            )
        elif self.session.proxies:
            self._logger.info("[PortalScraper.login] Tier 3 — HTTP proxy pool")
        else:
            # Could be Lambda (base_url was rewritten) or direct access
            try:
                from services.lambda_rotator import lambda_rotator as _lr
                lambda_active = _lr.matches(self.base_url)
            except Exception:
                lambda_active = False
            if lambda_active:
                self._logger.info(
                    "[PortalScraper.login] Tier 1 — AWS Lambda: %s", self.base_url
                )
            else:
                self._logger.warning("[PortalScraper.login] Tier 4 — direct portal access")

        return self._do_login(roll_number, password)

    def _try_lambda_intercept_login(self, roll_number: str, password: str) -> bool:
        """Run the complete portal login in one versioned Lambda invocation."""
        try:
            from services.lambda_rotator import lambda_rotator as _lr
            snapshot = _lr.endpoint_snapshot()
            lambda_url = next(
                (ep.rstrip("/") for ep in snapshot["endpoints"] if self.base_url.startswith(ep.rstrip("/"))),
                None,
            )
        except Exception:
            lambda_url = None
        if not lambda_url:
            return False

        secret = os.getenv("LAMBDA_INTERCEPT_SECRET", "").strip()
        if not secret:
            raise PortalNetworkError(
                "Lambda login intercept is not configured",
                code="LAMBDA_INTERCEPT_UNAVAILABLE",
                stage="LAMBDA_INTERCEPT",
                retriable=True,
            )

        intercept_url = lambda_url + "/intercept/v1/login"
        normalized_roll = (roll_number or "").strip().upper()
        try:
            resp = self.session.post(
                intercept_url,
                json={"roll_number": normalized_roll, "password": password},
                headers={"X-Intercept-Key": secret},
                timeout=self.request_timeout,
                allow_redirects=False,
            )
        except requests.RequestException as exc:
            raise self._portal_network_error(
                exc,
                stage="LAMBDA_INTERCEPT",
                message_prefix="Lambda login intercept failed",
            ) from exc

        try:
            body = resp.json()
        except Exception as exc:
            raise PortalNetworkError(
                "Lambda login intercept returned an invalid response",
                code="LAMBDA_INTERCEPT_BAD_RESPONSE",
                stage="LAMBDA_INTERCEPT",
                retriable=True,
                http_status=resp.status_code,
            ) from exc

        if body.get("contract_version") != 1:
            raise PortalNetworkError(
                "Lambda login intercept contract mismatch",
                code="LAMBDA_INTERCEPT_CONTRACT_MISMATCH",
                stage="LAMBDA_INTERCEPT",
                retriable=True,
                http_status=resp.status_code,
            )

        code = str(body.get("code") or "LOGIN_FAILED").upper()
        if body.get("success") and code == "LOGIN_SUCCESS":
            cookies = body.get("cookies")
            if not isinstance(cookies, dict) or not cookies:
                raise PortalNetworkError(
                    "Lambda login intercept omitted portal cookies",
                    code="LAMBDA_INTERCEPT_BAD_RESPONSE",
                    stage="LAMBDA_INTERCEPT",
                    retriable=True,
                )
            for name, value in cookies.items():
                if isinstance(name, str) and isinstance(value, str):
                    self.session.cookies.set(name, value, domain="", path="/")
            self._logger.info(
                "[PortalScraper] Lambda intercept login succeeded (%d cookies)",
                len(cookies),
            )
            return True

        if code in {"INVALID_USERNAME", "INCORRECT_PASSWORD", "CAPTCHA_FAILED"}:
            raise PortalAuthenticationError(
                "Portal rejected the login request",
                code=code,
            )
        if code == "PORTAL_BLOCKED":
            raise PortalNetworkError(
                "Portal blocked the Lambda endpoint",
                code="PORTAL_BLOCKED",
                stage="LAMBDA_INTERCEPT",
                retriable=True,
                http_status=403,
            )
        raise PortalNetworkError(
            "Lambda login intercept could not complete login",
            code=code,
            stage="LAMBDA_INTERCEPT",
            retriable=True,
            http_status=resp.status_code,
        )

    def _do_login(self, roll_number: str, password: str) -> dict:
        login_url = self._build_url(self.login_path)
        normalized_roll = (roll_number or "").strip().upper()

        # ── Lambda intercept fast path ────────────────────────────────────────
        # When Lambda is active, /intercept/v1/login runs the complete portal
        # login in one invocation so the ASP.NET session and captcha share an IP.
        _lambda_intercept_succeeded = False
        try:
            from services.lambda_rotator import lambda_rotator as _lr
            _lambda_is_active = _lr.matches(self.base_url)
        except Exception:
            _lambda_is_active = False

        if _lambda_is_active:
            _lambda_intercept_succeeded = self._try_lambda_intercept_login(roll_number, password)
            # PortalAuthenticationError propagates automatically on credential failure

            if _lambda_intercept_succeeded:
                # Cookies set — Lambda authenticated the session.
                # Lambda proxy can handle all subsequent requests with the session cookies.
                # Stay on Lambda tier for faster navigation (1-2s per request vs 3-5s API Gateway).
                self._notify_authenticated()
                navigation_payload = self._run_post_login_navigation(login_url)
                return self._build_login_result(
                    navigation_payload=navigation_payload,
                    login_redirected=True,
                    has_auth_session=True,
                    normalized_roll=normalized_roll,
                    login_url=login_url,
                )

        try:
            # Load the login page first to receive cookies and optional CSRF token.
            login_page = self.session.get(login_url, timeout=self.request_timeout)
            login_page.raise_for_status()

            payload = self._extract_hidden_form_fields(self._decode_response_if_needed(login_page.text))
            payload.update(
                {
                    "txtLogin": normalized_roll,
                    "txtPassword": self._normalize_password(password),
                    "bl": "Student",
                    "btnSubmit": "Submit",
                }
            )

            # Portal has Student/Parent radio options; enforce Student selection.
            payload.update(self._get_student_radio_payload(self._decode_response_if_needed(login_page.text)))

            # Solve the image captcha — retry up to 5 times with a fresh captcha
            # The portal regenerates captcha on every login page load, so we must
            # re-fetch the login page on each retry to get a new captcha URL.
            MAX_CAPTCHA_ATTEMPTS = 5
            MAX_POST_RETRIES = 2  # Retry POST if portal returns chunked encoding errors
            response = None

            for captcha_attempt in range(MAX_CAPTCHA_ATTEMPTS):
                # Re-fetch login page to get fresh captcha URL (except first attempt)
                if captcha_attempt > 0:
                    try:
                        login_page = self.session.get(login_url, timeout=self.request_timeout)
                        login_page.raise_for_status()
                        # Re-extract hidden fields (VIEWSTATE may have changed)
                        payload = self._extract_hidden_form_fields(self._decode_response_if_needed(login_page.text))
                        payload.update({
                            "txtLogin": normalized_roll,
                            "txtPassword": self._normalize_password(password),
                            "bl": "Student",
                            "btnSubmit": "Submit",
                        })
                        payload.update(self._get_student_radio_payload(self._decode_response_if_needed(login_page.text)))
                    except Exception as refetch_exc:
                        self._logger.warning("Failed to re-fetch login page for retry %d: %s", captcha_attempt + 1, refetch_exc)
                        continue

                # Extract captcha URL from current page
                captcha_img = BeautifulSoup(login_page.text, "html.parser").find("img", {"id": "captchaImage"})
                captcha_url = None
                if captcha_img:
                    img_src = (captcha_img.get("src") or "").strip()
                    if img_src:
                        captcha_url = urljoin(login_url, img_src)

                # Solve captcha
                if captcha_url:
                    try:
                        captcha_text = fetch_and_solve(captcha_url, self.session)
                        # Validate captcha format (5 alphanumeric characters)
                        if not captcha_text or len(captcha_text) != 5 or not captcha_text.isalnum():
                            self._logger.warning(
                                "Captcha attempt %d/%d invalid format [text=%s], refetching...",
                                captcha_attempt + 1, MAX_CAPTCHA_ATTEMPTS, captcha_text,
                            )
                            # Refetch captcha if format is invalid
                            continue

                        payload["txtCaptcha"] = captcha_text
                        self._logger.info(
                            "Captcha attempt %d/%d solved: %s",
                            captcha_attempt + 1, MAX_CAPTCHA_ATTEMPTS, captcha_text,
                        )
                    except CaptchaSolveError as exc:
                        self._logger.warning(
                            "Captcha attempt %d/%d failed [%s]: %s",
                            captcha_attempt + 1, MAX_CAPTCHA_ATTEMPTS, exc.code, exc,
                        )

                # Retry POST if portal has chunked encoding issues (portal server instability)
                post_succeeded = False
                for post_retry in range(MAX_POST_RETRIES):
                    try:
                        response = self.session.post(
                            login_url,
                            data=payload,
                            timeout=self.request_timeout,
                            allow_redirects=False,
                            headers={
                                "Referer": login_url,
                                "Origin": self.base_url.rsplit("/", 1)[0],
                            },
                        )
                        post_succeeded = True
                        break  # POST succeeded
                    except (requests.exceptions.ChunkedEncodingError, requests.exceptions.ConnectionError) as post_exc:
                        self._logger.warning(
                            "Login POST failed (portal instability) attempt %d/%d: %s",
                            post_retry + 1, MAX_POST_RETRIES, type(post_exc).__name__,
                        )
                        if post_retry < MAX_POST_RETRIES - 1:
                            import time
                            time.sleep(0.5)  # Brief delay before retry
                            continue
                        # Final retry failed, raise as network error
                        raise self._portal_network_error(
                            post_exc,
                            stage="LOGIN_POST",
                            message_prefix="Portal server unstable during login POST",
                        ) from post_exc

                if not post_succeeded:
                    # This shouldn't happen (exception would be raised), but defensive check
                    continue

                # Success: redirect means login accepted
                if response.status_code in (301, 302, 303, 307, 308):
                    break

                # If it's still the login page, check whether captcha was wrong
                # (wrong captcha → portal re-renders login page with NEW captcha image)
                # vs wrong password (portal shows specific error text).
                if self._looks_like_login_page(self._decode_response_if_needed(response.text)):
                    invalid_reason = self._classify_invalid_credentials(self._decode_response_if_needed(response.text))
                    if invalid_reason in ("INVALID_USERNAME", "INCORRECT_PASSWORD"):
                        # Definitive credential failure — no point retrying captcha
                        break
                    # Otherwise: likely a captcha failure — refresh and retry
                    if captcha_attempt < MAX_CAPTCHA_ATTEMPTS - 1:
                        self._logger.info(
                            "Login page returned (likely wrong captcha), retrying (%d/%d)…",
                            captcha_attempt + 1, MAX_CAPTCHA_ATTEMPTS,
                        )
                        # Update VIEWSTATE from response in case it changed
                        retry_payload = self._extract_hidden_form_fields(self._decode_response_if_needed(response.text))
                        if retry_payload:
                            payload.update(retry_payload)
                        continue
                else:
                    break  # Non-login-page response (success or error page) — stop retrying

            # Follow redirect if needed
            if response.status_code in (301, 302, 303, 307, 308):
                location = response.headers.get("Location", "")
                if location:
                    redirect_url = self._build_url(location)
                    response = self.session.get(
                        redirect_url,
                        timeout=self.request_timeout,
                        allow_redirects=True,
                        headers={"Referer": login_url},
                    )
            response.raise_for_status()
        except requests.RequestException as exc:
            raise self._portal_network_error(
                exc,
                stage="LOGIN_REQUEST",
                message_prefix="Unable to connect to college portal",
            ) from exc

        login_redirected = self._is_success_redirect(response)
        has_auth_session = self._has_authenticated_session()

        if self._looks_like_login_page(self._decode_response_if_needed(response.text)) and not (login_redirected or has_auth_session):
            invalid_reason = self._classify_invalid_credentials(self._decode_response_if_needed(response.text))
            if invalid_reason == "INVALID_USERNAME":
                raise PortalAuthenticationError(
                    "Portal rejected login due to invalid username/roll number",
                    code="INVALID_USERNAME",
                )
            if invalid_reason == "INCORRECT_PASSWORD":
                raise PortalAuthenticationError(
                    "Portal rejected login due to incorrect password",
                    code="INCORRECT_PASSWORD",
                )
            if invalid_reason == "LOGIN_FAILED":
                raise PortalAuthenticationError(
                    "Portal rejected login details (login error shown on login response)",
                    code="LOGIN_FAILED",
                )
            # No specific error keyword matched after captcha retries exhausted.
            # This means OCR got the captcha wrong all 5 times — treat as a
            # captcha failure (authentication error), NOT a proxy/network error.
            # Using CAPTCHA_FAILED code prevents the tier from being put on cooldown.
            raise PortalAuthenticationError(
                f"Captcha verification failed after {MAX_CAPTCHA_ATTEMPTS} attempts — OCR could not read the captcha correctly",
                code="CAPTCHA_FAILED",
            )

        # Follow the same navigation chain observed in browser logs:
        # login POST -> Index.aspx -> SDB.aspx -> CommonS.aspx?qs=ap
        self._notify_authenticated()
        navigation_payload = self._run_post_login_navigation(login_url)
        return self._build_login_result(
            navigation_payload=navigation_payload,
            login_redirected=login_redirected,
            has_auth_session=has_auth_session,
            normalized_roll=normalized_roll,
            login_url=login_url,
        )

    def _notify_authenticated(self) -> None:
        callback = self.on_authenticated
        if callback is None:
            return
        try:
            callback()
        except Exception:
            # Progress reporting must never break a login.
            self._logger.warning("[PortalScraper] on_authenticated callback failed", exc_info=True)

    def _build_login_result(
        self,
        navigation_payload: dict,
        login_redirected: bool,
        has_auth_session: bool,
        normalized_roll: str,
        login_url: str,
    ) -> dict:
        """Build the final login result dict from post-login navigation data."""
        attendance_response = navigation_payload["attendance_response"]
        student_name = navigation_payload.get("student_name")
        student_photo_url = navigation_payload.get("student_photo_url")
        nav_programs = navigation_payload.get("programs", [])
        nav_selected_program = navigation_payload.get("selected_program")

        # Handle case where post-login navigation timed out (attendance_response is None)
        if attendance_response is None:
            self._logger.warning("Post-login navigation timed out, returning minimal login data")
            payload = {"attendance": None}
        else:
            if self._looks_like_login_page(self._decode_response_if_needed(attendance_response.text)) and not (login_redirected or has_auth_session):
                raise PortalAuthenticationError(
                    "Portal redirected to login while loading attendance (session not authenticated)",
                    code="LOGIN_FAILED",
                )

            if self._looks_like_login_page(self._decode_response_if_needed(attendance_response.text)) and not self._contains_attendance_table(self._decode_response_if_needed(attendance_response.text)):
                raise PortalAuthenticationError(
                    "Portal returned login page while loading attendance (session expired or invalid)",
                    code="LOGIN_FAILED",
                )

            payload = self._build_attendance_payload(self._decode_response_if_needed(attendance_response.text))
        if payload.get("attendance") is None:
            payload["attendance"] = []

        # At login the portal often defaults to an older semester. Auto-switch to
        # the latest regular semester so the user sees current data immediately.
        login_semesters = payload.get("semesters", [])
        login_selected = payload.get("selected_semester")
        if login_semesters and login_selected:
            _skip_kw = {"compre", "makeup", "back", "ex", "st -", "st-"}
            regular_sems = [
                s for s in login_semesters
                if not any(kw in s["label"].lower() for kw in _skip_kw)
            ]
            latest_sem_id = max(
                regular_sems or login_semesters,
                key=lambda s: int(s["id"]),
            )["id"]
            current_html = attendance_response.text
            if latest_sem_id != login_selected:
                switched_html = self._switch_semester(
                    attendance_response.text,
                    self._build_url("AttendanceDashboard.aspx"),
                    latest_sem_id,
                )
                if switched_html:
                    current_html = switched_html
                    payload = self._build_attendance_payload(switched_html)
                    if payload.get("attendance") is None:
                        payload["attendance"] = []
            # The portal adds the next semester weeks before its first class.
            # If the newest one has no attendance yet, show the previous one, so
            # the dashboard, timetable and notice targeting are not left empty.
            if not self._has_recorded_sessions(payload.get("attendance")):
                payload = self._prefer_previous_semester_with_attendance(
                    payload, current_html, regular_sems or login_semesters, latest_sem_id,
                )

        # If student has multiple programs, switch to the earliest (default) and re-fetch
        if nav_programs and nav_selected_program:
            current_classof = (self.session.cookies.get("ClassofID") or "").strip()
            if current_classof and current_classof != nav_selected_program:
                # Portal defaulted to a different program — switch to earliest and re-fetch
                switched_html = self._switch_program(
                    attendance_response.text,
                    self._build_url("AttendanceDashboard.aspx"),
                    nav_selected_program,
                )
                if switched_html:
                    payload = self._build_attendance_payload(switched_html, is_dual_program=True)
                    if payload.get("attendance") is None:
                        payload["attendance"] = []

        courses_map = self._safe_fetch_courses_map(payload.get("selected_semester"))
        courses_name_map = self._safe_fetch_courses_name_map(payload.get("selected_semester"))
        payload["attendance"] = self._merge_attendance_with_total_sessions(
            payload.get("attendance", []),
            courses_map,
        )
        # Enrich course_abbr with short abbreviation (e.g. BE, HRM) from Courses page
        if not courses_name_map:
            self._logger.warning("Courses name map is empty - Courses page scraping may have failed")

        for item in payload["attendance"]:
            code = self._normalize_code(str(item.get("code", "")))

            # Try exact match first
            abbr = courses_name_map.get(code, "") if courses_name_map else ""

            # If no exact match, try prefix matching (e.g., SHGM417 → SHGM → BE)
            if not abbr and courses_name_map:
                for prefix_len in [4, 3, 2]:  # Try 4-char, 3-char, 2-char prefixes
                    if len(code) >= prefix_len:
                        prefix = code[:prefix_len]
                        if prefix in courses_name_map:
                            abbr = courses_name_map[prefix]
                            self._logger.debug(f"Matched {code} using prefix {prefix} → {abbr}")
                            break

            # Apply the abbreviation
            if abbr:
                item["course_abbr"] = abbr
            elif "subject" in item and item["subject"]:
                # Generate smart abbreviation from subject name
                item["course_abbr"] = self._generate_smart_abbreviation(item["subject"])
                self._logger.debug(f"Generated abbreviation for {code}: {item['subject']} → {item['course_abbr']}")
            else:
                # Last resort: empty string (frontend will show full subject name)
                item["course_abbr"] = ""
        payload["feasibility"] = {
            "overall": self._build_overall_feasibility(payload.get("attendance", []))
        }
        payload["student_photo_url"] = student_photo_url

        # Extract program and semester from portal cookies set at login
        # Handle potential duplicate cookies from Lambda intercept + navigation responses
        def get_cookie_value(name: str) -> str:
            """Get cookie value, handling duplicates by taking the first one."""
            try:
                return self.session.cookies.get(name) or ""
            except Exception:
                # If duplicate cookies exist, get the first matching one
                for cookie in self.session.cookies:
                    if cookie.name == name:
                        return cookie.value or ""
                return ""

        payload["program_sn"] = get_cookie_value("ProgramSN").strip() or None
        payload["program_full"] = get_cookie_value("Program").strip() or None
        # Name: Index.aspx #lblName first. If it is missing (portal layout change or a
        # timed-out navigation), use the "Name" cookie the portal sets at login, and
        # only then fall back to the roll number.
        payload["student_name"] = (
            student_name
            or _student_name_from_cookie(get_cookie_value("Name"), normalized_roll)
            or normalized_roll
        )

        # Use programs extracted from Index.aspx during navigation (ddlClassof only lives there)
        if nav_programs:
            payload["programs"] = nav_programs
            payload["selected_program"] = nav_selected_program

        # Save cookies to database after successful login (for Lambda/Worker reuse)
        try:
            self._save_cookies_to_db(normalized_roll)
        except Exception as e:
            # Don't fail login if cookie storage fails - just log it
            self._logger.error(f"[PortalScraper] Failed to save cookies after login: {e}")

        return payload

    def fetch_attendance_for_semester(self, semester_id: str | None = None, program_id: str | None = None, force_refresh: bool = False) -> dict:
        # Load cookies from database if available (for Lambda/Worker session reuse)
        self._ensure_cookies_loaded()

        cache_key = self._semester_cache_key(semester_id, program_id)
        if not force_refresh:
            cached_payload = self._read_cache(self._attendance_cache, cache_key, self._attendance_cache_ttl_seconds)
            if cached_payload is not None:
                return cached_payload

        attendance_url = self._build_url("AttendanceDashboard.aspx")

        try:
            attendance_response = self.session.get(
                attendance_url,
                timeout=self.request_timeout,
                headers={"Referer": self._build_url("Index.aspx")},
            )
            attendance_response.raise_for_status()
        except requests.RequestException as exc:
            raise self._portal_network_error(
                exc,
                stage="ATTENDANCE_FETCH",
                message_prefix="Unable to fetch attendance data from college portal",
            ) from exc

        html = self._decode_response_if_needed(attendance_response.text)

        # Fall back to old portal URL if new dashboard returns no cards
        if not self._contains_attendance_cards(html) and not self._contains_attendance_table(html):
            fallback_url = self._build_url("CommonS.aspx?qs=ap")
            try:
                fallback_response = self.session.get(
                    fallback_url,
                    timeout=self.request_timeout,
                    headers={"Referer": self._build_url("Index.aspx")},
                )
                fallback_response.raise_for_status()
                fallback_html = self._decode_response_if_needed(fallback_response.text)
                # With an expired portal session the new dashboard still answers
                # 200 with an empty shell (no cards, an empty semester list), so
                # it can't tell "expired" from "no attendance yet". The old page
                # redirects to the login page instead; that is the signal.
                if (self._looks_like_login_page(fallback_html)
                        or self._is_unfollowed_login_redirect(fallback_response, fallback_html)):
                    raise PortalAuthenticationError(
                        "Portal redirected to the login page while loading attendance (session expired)",
                        code="SESSION_EXPIRED",
                    )
                if self._contains_attendance_table(fallback_html) or self._contains_attendance_cards(fallback_html):
                    attendance_url = fallback_url
                    html = fallback_html
            except requests.RequestException:
                pass  # stick with AttendanceDashboard response

        # First, switch program if requested
        if program_id:
            switched_html = self._switch_program(html, attendance_url, program_id)
            if switched_html is not None:
                html = switched_html

        # Then, switch semester if requested
        if semester_id:
            switched_html = self._switch_semester(html, attendance_url, semester_id)
            if switched_html is not None:
                html = switched_html
            else:
                # No semester dropdown on this page (e.g. the current semester has
                # no data yet), so the form switch is impossible. The portal also
                # reads the SemesterID cookie, so switch through that instead.
                reloaded_html = self._reload_attendance_for_semester_cookie(attendance_url, semester_id)
                if reloaded_html is not None:
                    html = reloaded_html

        if self._looks_like_login_page(html) and not self._contains_attendance_table(html) and not self._contains_attendance_cards(html):
            raise PortalAuthenticationError(
                "Portal returned login page while loading attendance (session expired or invalid)",
                code="SESSION_EXPIRED",
            )

        payload = self._build_attendance_payload(html)
        if payload.get("attendance") is None:
            payload["attendance"] = []
        courses_map = self._safe_fetch_courses_map(payload.get("selected_semester"))
        # Fetch subject name map — _fetch_courses_map already cached it on self._last_courses_name_map
        courses_name_map = self._safe_fetch_courses_name_map(payload.get("selected_semester"))
        payload["attendance"] = self._merge_attendance_with_total_sessions(
            payload.get("attendance", []),
            courses_map,
        )
        # Enrich with short abbreviation from Courses page (e.g. "BE", "HRM", "CSCL")
        # This replaces the subject code with the human-readable short name.
        if not courses_name_map:
            self._logger.warning("Courses name map is empty in history - Courses page scraping may have failed")

        for item in payload["attendance"]:
            code = self._normalize_code(str(item.get("code", "")))

            # Try exact match first
            abbr = courses_name_map.get(code, "") if courses_name_map else ""

            # If no exact match, try prefix matching (e.g., SHGM417 → SHGM → BE)
            if not abbr and courses_name_map:
                for prefix_len in [4, 3, 2]:  # Try 4-char, 3-char, 2-char prefixes
                    if len(code) >= prefix_len:
                        prefix = code[:prefix_len]
                        if prefix in courses_name_map:
                            abbr = courses_name_map[prefix]
                            break

            # Apply the abbreviation
            if abbr:
                item["course_abbr"] = abbr
            elif "subject" in item and item["subject"]:
                item["course_abbr"] = self._generate_smart_abbreviation(item["subject"])
            else:
                item["course_abbr"] = ""
        payload["feasibility"] = {
            "overall": self._build_overall_feasibility(payload.get("attendance", []))
        }
        self._write_cache(self._attendance_cache, cache_key, payload, self._attendance_cache_ttl_seconds)
        if force_refresh:
            # A forced refresh also drops this semester's cached class-by-class history
            # (same key as fetch_subject_attendance_history).
            history_semester = payload.get("selected_semester") or semester_id or "default"
            self._history_cache.pop(self._semester_cache_key(history_semester, program_id), None)
        return payload

    def fetch_subject_attendance_history(self, semester_id: str | None = None, date: str | None = None, program_id: str | None = None) -> dict:
        # Load cookies from database if available (for Lambda/Worker session reuse)
        self._ensure_cookies_loaded()

        attendance_payload = self.fetch_attendance_for_semester(semester_id=semester_id, program_id=program_id)
        selected_semester = attendance_payload.get("selected_semester") or semester_id or "default"
        cache_key = self._semester_cache_key(selected_semester, program_id)

        self._logger.debug(f"Fetch history: semester={selected_semester}, date={date}, subjects={len(attendance_payload.get('attendance', []))}")

        # Check if we need to fetch fresh history
        history_by_date = self._read_cache(self._history_cache, cache_key, self._history_cache_ttl_seconds)
        need_fresh_history = history_by_date is None

        if history_by_date is not None:
            if not self._history_cache_has_abbreviations(history_by_date):
                self._logger.debug(f"Cache needs refresh (no abbreviations)")
                need_fresh_history = True
            else:
                self._logger.debug(f"Using cached history data: {len(history_by_date)} dates")

        if need_fresh_history:
            self._logger.debug(f"Scraping fresh history for {len(attendance_payload.get('attendance', []))} subjects")
            # swatt.aspx reads the semester from the SemesterID cookie, which
            # stays at the portal default (Semester I) after login. Without
            # this every subject returned "No session records found".
            if str(selected_semester).strip().isdigit():
                self._set_portal_cookie("SemesterID", selected_semester)

            # The attendance payload may have come from cache, so make sure the portal
            # is on the requested program before scraping the per-subject pages.
            self._ensure_program(program_id)

            # Ensure we're on the attendance page before scraping history
            # This maintains proper session context and cookies
            try:
                attendance_url = self._build_url("AttendanceDashboard.aspx")
                response = self.session.get(
                    attendance_url,
                    timeout=self.request_timeout,
                    headers={
                        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                        "Accept-Language": "en-US,en;q=0.9",
                    },
                    allow_redirects=True,
                )
                self._logger.debug(f"Pre-navigated to attendance page: {response.status_code}")
            except Exception as e:
                self._logger.warning(f"Pre-navigation to attendance page failed: {e}")

            history_by_date, failed_codes = self._scrape_all_subject_history_with_failures(attendance_payload.get("attendance", []))
            if failed_codes:
                # Don't cache a partial result; the next request retries the failed subjects.
                self._logger.warning(
                    "Not caching history for %s: %d subject(s) failed (%s)",
                    cache_key, len(failed_codes), ", ".join(failed_codes),
                )
            else:
                self._write_cache(self._history_cache, cache_key, history_by_date, self._history_cache_ttl_seconds)

        if date:
            entries = history_by_date.get(date, [])
            self._logger.debug(f"History for {date}: {len(entries)} entries")
            return {
                "date": date,
                "entries": entries,
                "selected_semester": selected_semester,
            }

        self._logger.debug(f"History fetched: {len(history_by_date)} dates")
        return {
            "history_by_date": history_by_date,
            "selected_semester": selected_semester,
        }

    def fetch_consolidated_marks(self, semester_id: str | None = None, force_refresh: bool = False, program_id: str | None = None) -> dict:
        # Load cookies from database if available (for Lambda/Worker session reuse)
        self._ensure_cookies_loaded()

        cache_key = self._semester_cache_key(semester_id, program_id)
        if not force_refresh:
            cached_payload = self._read_cache(self._marks_cache, cache_key, self._marks_cache_ttl_seconds)
            if cached_payload is not None:
                return cached_payload

        self._ensure_program(program_id)

        if semester_id:
            self._set_portal_cookie("SemesterID", semester_id)

        transient_failure_codes = {
            "MARKS_TABLE_NOT_FOUND",
            "MARKS_ROWS_NOT_FOUND",
            "MARKS_PAGE_PATHS_NOT_FOUND",
        }
        attempt = 0

        while True:
            try:
                html, page_url = self._load_consolidated_marks_page()

                # Marks pages need a postback to populate the card-body, even when
                # the semester is already selected. If no semester_id was provided,
                # extract the currently selected semester and use it to trigger postback.
                target_semester = semester_id
                if not target_semester:
                    _, selected_semester = self._extract_semesters(html)
                    if selected_semester:
                        target_semester = str(selected_semester).strip()

                if target_semester:
                    switched_html = self._switch_semester_on_page(html, page_url, target_semester)
                    if switched_html is not None:
                        html = switched_html
                    # Only update cookie if user explicitly provided semester_id
                    if semester_id:
                        self._set_portal_cookie("SemesterID", semester_id)

                if self._looks_like_login_page(html):
                    raise PortalAuthenticationError(
                        "Portal returned login page while loading consolidated marks",
                        code="SESSION_EXPIRED",
                    )

                semesters, selected_semester = self._extract_semesters(html)
                try:
                    subjects = self._parse_consolidated_marks_subjects(html)
                except PortalNetworkError as exc:
                    failure_code = str(getattr(exc, "code", "")).strip().upper()
                    if failure_code in {"MARKS_TABLE_NOT_FOUND", "MARKS_ROWS_NOT_FOUND"}:
                        subjects = []
                    else:
                        raise
                break
            except PortalNetworkError as exc:
                failure_code = str(getattr(exc, "code", "")).strip().upper()
                should_retry = failure_code in transient_failure_codes and attempt < self.marks_table_retry_attempts
                if should_retry:
                    attempt += 1
                    delay_seconds = self.marks_table_retry_delay_seconds * attempt
                    self._logger.warning(
                        "Retrying consolidated marks fetch after transient failure [attempt=%s/%s, code=%s, delay=%.2fs]",
                        attempt,
                        self.marks_table_retry_attempts,
                        failure_code or "UNKNOWN",
                        delay_seconds,
                    )
                    self._prime_marks_navigation_context()
                    if delay_seconds > 0:
                        time.sleep(delay_seconds)
                    continue

                stale_payload = self._read_stale_cache(self._marks_cache, cache_key)
                if stale_payload is not None and failure_code in transient_failure_codes:
                    self._logger.warning(
                        "Serving stale consolidated marks cache after transient portal failure [code=%s]",
                        failure_code or "UNKNOWN",
                    )
                    return stale_payload
                raise

        payload = {
            "subjects": subjects,
            "semesters": semesters,
            "selected_semester": selected_semester,
        }
        self._write_cache(self._marks_cache, cache_key, payload, self._marks_cache_ttl_seconds)
        if selected_semester:
            self._write_cache(self._marks_cache, str(selected_semester).strip(), payload, self._marks_cache_ttl_seconds)
        return payload

    def fetch_grade_list(self, force_refresh: bool = False) -> dict:
        """Fetch grade list from gradelist.aspx and return CGPA history + latest CGPA."""
        self._ensure_cookies_loaded()

        cached = self._read_cache(self._cgpa_cache, "cgpa", self._cgpa_cache_ttl_seconds)
        if cached is not None and not force_refresh:
            return cached

        url = self._build_url("gradelist.aspx")
        try:
            response = self.session.get(
                url,
                timeout=self.request_timeout,
                headers={"Referer": self._build_url("Index.aspx")},
            )
            response.raise_for_status()
        except requests.RequestException as exc:
            raise self._portal_network_error(
                exc,
                stage="GRADE_LIST_FETCH",
                message_prefix="Unable to fetch grade list page",
            ) from exc

        html = self._decode_response_if_needed(response.text)
        if self._looks_like_login_page(html):
            raise PortalAuthenticationError(
                "Portal returned login page while loading grade list",
                code="SESSION_EXPIRED",
            )

        payload = self._parse_grade_list(html)
        self._write_cache(self._cgpa_cache, "cgpa", payload, self._cgpa_cache_ttl_seconds)
        return payload

    def _parse_grade_list(self, html: str) -> dict:
        """
        Parse gradelist.aspx HTML table.

        The table rows look like:
          Year      | Semester | Code | Course | Units | Grade | Cum. Units | CGPA
          2024-2025 | I        | ...  | ...    | 3     | A+    | 22         | 8.36   ← semester summary row
                    |          | ...  | ...    | 3     | A     |            |        ← detail rows (empty Year/Sem cells)

        Only the summary rows (those with a Cum. Units value) have a CGPA entry.
        We collect all summary rows and return the latest one as current_cgpa.
        """
        soup = BeautifulSoup(html, "html.parser")
        table = soup.find("table", {"class": lambda c: c and "table" in c})
        if table is None:
            return {"current_cgpa": None, "semesters": []}

        rows = table.find("tbody").find_all("tr") if table.find("tbody") else table.find_all("tr")[1:]

        semesters: list[dict] = []
        current_year: str = ""
        current_sem: str = ""

        for row in rows:
            cells = row.find_all("td")
            if len(cells) < 8:
                continue

            def cell(i: int) -> str:
                return cells[i].get_text(strip=True)

            year_val  = cell(0)
            sem_val   = cell(1)
            cum_units = cell(6)
            cgpa_val  = cell(7)

            if year_val and year_val.strip() not in ("", "\xa0"):
                current_year = year_val.strip()
            if sem_val and sem_val.strip() not in ("", "\xa0"):
                current_sem = sem_val.strip()

            # Summary rows have both Cum. Units and CGPA populated
            if cum_units and cum_units.strip() not in ("", "\xa0") and cgpa_val and cgpa_val.strip() not in ("", "\xa0"):
                try:
                    cgpa_float = float(cgpa_val.strip())
                    cum_units_int = int(cum_units.strip())
                except ValueError:
                    continue
                semesters.append({
                    "year": current_year,
                    "semester": current_sem,
                    "cumulative_units": cum_units_int,
                    "cgpa": cgpa_float,
                })

        current_cgpa = semesters[-1]["cgpa"] if semesters else None
        return {"current_cgpa": current_cgpa, "semesters": semesters}

    def fetch_faculty_contacts(self, semester_id: str | None = None, force_refresh: bool = False, program_id: str | None = None) -> dict:
        # Load cookies from database if available (for Lambda/Worker session reuse)
        self._ensure_cookies_loaded()

        cache_key = self._semester_cache_key(semester_id, program_id)
        if not force_refresh:
            cached_payload = self._read_cache(self._faculty_cache, cache_key, self._faculty_cache_ttl_seconds)
            if cached_payload is not None:
                return cached_payload

        self._ensure_program(program_id)

        faculty_url = self._build_url("CommonS.aspx?qs=mf")

        try:
            response = self.session.get(
                faculty_url,
                timeout=self.request_timeout,
                headers={"Referer": self._build_url("Index.aspx")},
            )
            response.raise_for_status()
        except requests.RequestException as exc:
            raise self._portal_network_error(
                exc,
                stage="FACULTY_FETCH",
                message_prefix="Unable to fetch faculty page from college portal",
            ) from exc

        html = self._decode_response_if_needed(response.text)
        if semester_id:
            switched_html = self._switch_semester_on_page(html, faculty_url, semester_id)
            if switched_html is not None:
                html = switched_html

        if self._looks_like_login_page(html):
            raise PortalAuthenticationError(
                "Portal returned login page while loading faculty contacts",
                code="SESSION_EXPIRED",
            )

        semesters, selected_semester = self._extract_semesters(html)
        contacts = self._parse_faculty_contacts(html)
        payload = {
            "faculty_contacts": contacts,
            "semesters": semesters,
            "selected_semester": selected_semester,
        }
        self._write_cache(self._faculty_cache, cache_key, payload, self._faculty_cache_ttl_seconds)
        if selected_semester:
            self._write_cache(self._faculty_cache, str(selected_semester).strip(), payload, self._faculty_cache_ttl_seconds)
        return payload

    def _load_consolidated_marks_page(self) -> tuple[str, str]:
        self._prime_marks_navigation_context()

        env_path = (os.getenv("PORTAL_CONSOLIDATED_MARKS_PATH", "CommonS.aspx?qs=cmarks") or "").strip()
        candidate_paths: list[str] = []
        if self._preferred_marks_path:
            candidate_paths.append(self._preferred_marks_path)
        if env_path and env_path not in candidate_paths:
            candidate_paths.append(env_path)

        candidate_paths.extend(
            [
                "CommonS.aspx?qs=cmarks",
                "rc/cml.aspx",
                "rc/cm.aspx",
                "CommonS.aspx?qs=cml",
                "CommonS.aspx?qs=cm",
            ]
        )

        candidate_paths.extend(self._discover_marks_candidate_paths_from_attendance())

        seen_paths: set[str] = set()
        first_login_html: str | None = None
        attempted_count = 0
        effective_max_attempts = self.max_marks_path_attempts or len(candidate_paths)
        saw_non_404_response = False
        probe_logs: list[str] = []

        def _append_probe_log(
            path_value: str,
            status: str,
            *,
            final_url: str | None = None,
            marker: str | None = None,
            html_preview: str | None = None,
        ) -> None:
            entry = f"{path_value} -> {status}"
            if final_url:
                entry += f" [{final_url}]"
            if marker:
                entry += f" ({marker})"
            if html_preview:
                entry += f" [preview={html_preview}]"
            probe_logs.append(entry)

        for path in candidate_paths:
            normalized_path = str(path or "").strip()
            if not normalized_path or normalized_path in seen_paths:
                continue
            seen_paths.add(normalized_path)
            attempted_count += 1
            if attempted_count > effective_max_attempts:
                break

            url = self._build_url(path)
            try:
                response = self.session.get(
                    url,
                    timeout=self.marks_request_timeout,
                    headers={"Referer": self._build_url("Index.aspx")},
                )
                response.raise_for_status()
            except requests.RequestException as exc:
                status_code = int(getattr(getattr(exc, "response", None), "status_code", 0) or 0)
                _append_probe_log(normalized_path, str(status_code or "REQUEST_ERROR"), marker="request-exception")
                # 404 is expected on some portal paths; continue probing alternates.
                if status_code == 404:
                    continue

                if attempted_count >= effective_max_attempts:
                    raise self._portal_network_error(
                        exc,
                        stage="MARKS_PAGE_FETCH",
                        message_prefix="Unable to fetch consolidated marks page",
                    ) from exc
                continue

            html = self._decode_response_if_needed(response.text)
            response_status = int(getattr(response, "status_code", 0) or 0)
            final_url = str(getattr(response, "url", "") or "")
            html_preview = self._build_safe_html_preview(html)
            if response_status and response_status != 404:
                saw_non_404_response = True
            if not str(html or "").strip():
                _append_probe_log(
                    normalized_path,
                    str(response_status or "EMPTY"),
                    final_url=final_url,
                    marker="empty-response",
                    html_preview=html_preview,
                )
                raise PortalNetworkError(
                    "Consolidated marks page returned an empty response",
                    code="MARKS_EMPTY_RESPONSE",
                    stage="MARKS_PAGE_FETCH",
                    retriable=True,
                    http_status=502,
                )

            final_url_lower = final_url.lower()
            if ("login.aspx" in final_url or self._looks_like_login_page(html)
                    or self._is_unfollowed_login_redirect(response, html)):
                first_login_html = html
                _append_probe_log(
                    normalized_path,
                    str(response_status or "200"),
                    final_url=final_url,
                    marker="redirected-to-login",
                    html_preview=html_preview,
                )
                continue

            # If page has semester dropdown but no marks table, try postback to populate it
            soup = BeautifulSoup(html, "html.parser")
            select_element = soup.find("select", {"name": "ddlSem"})
            if select_element:
                selected_option = select_element.find("option", selected=True)
                if selected_option:
                    selected_value = (selected_option.get("value") or "").strip()
                    # Skip placeholder options like " Select" or empty
                    if selected_value and selected_value != "Select" and not selected_value.startswith(" "):
                        # Try postback with the selected semester
                        try:
                            switched_html = self._switch_semester_on_page(html, url, selected_value)
                            if switched_html and switched_html != html:
                                html = switched_html
                                html_preview = self._build_safe_html_preview(html)
                        except Exception:
                            pass  # If postback fails, continue with original HTML

            has_marks_table = self._find_consolidated_marks_table(BeautifulSoup(html, "html.parser")) is not None
            if has_marks_table:
                self._preferred_marks_path = normalized_path
                _append_probe_log(
                    normalized_path,
                    str(response_status or "200"),
                    final_url=final_url,
                    marker="marks-table-found",
                    html_preview=html_preview,
                )
                self._logger.warning("Marks path probe success: %s", "; ".join(probe_logs[-8:]))
                return html, url

            _append_probe_log(
                normalized_path,
                str(response_status or "200"),
                final_url=final_url,
                marker="no-marks-table",
                html_preview=html_preview,
            )

        if first_login_html is not None:
            self._logger.warning("Marks path probes ended at login redirect: %s", "; ".join(probe_logs[-12:]))
            if self._portal_session_still_valid():
                # Only the marks page bounced; the session itself is fine. Report it
                # as temporarily unavailable rather than logging the student out.
                raise PortalNetworkError(
                    "Consolidated marks page redirected to login while the portal session is still valid",
                    code="MARKS_TABLE_NOT_FOUND",
                    stage="MARKS_PAGE_FETCH",
                    retriable=False,
                    http_status=502,
                )
            raise PortalAuthenticationError(
                "Portal returned login page while loading consolidated marks",
                code="SESSION_EXPIRED_REDIRECTED_TO_LOGIN",
            )

        if saw_non_404_response:
            self._logger.warning("Marks path probes reached pages without marks table: %s", "; ".join(probe_logs[-12:]))
            raise PortalNetworkError(
                "Consolidated marks page returned reachable responses but no marks table was found",
                code="MARKS_TABLE_NOT_FOUND",
                stage="MARKS_PARSE",
                retriable=False,
                http_status=502,
            )

        if attempted_count > 0:
            self._logger.warning("Marks path probes not found (404 across candidates): %s", "; ".join(probe_logs[-12:]))
            raise PortalNetworkError(
                "Consolidated marks page paths were not found on portal",
                code="MARKS_PAGE_PATHS_NOT_FOUND",
                stage="MARKS_PAGE_FETCH",
                retriable=False,
                http_status=502,
            )

        raise PortalNetworkError(
            "Consolidated marks table not found on portal",
            code="MARKS_TABLE_NOT_FOUND",
            stage="MARKS_PARSE",
            retriable=False,
        )

    def _prime_marks_navigation_context(self) -> None:
        # Navigate to SDB.aspx to prime the session for marks access.
        # Avoid re-fetching Index.aspx here as it can reset the ClassofID
        # cookie for dual-program students back to the portal's default.
        try:
            self.session.get(
                self._build_url("SDB.aspx"),
                timeout=self.request_timeout,
                headers={"Referer": self._build_url("Index.aspx")},
            )
        except requests.RequestException:
            pass

    def _discover_marks_candidate_paths_from_attendance(self) -> list[str]:
        attendance_url = self._build_url("CommonS.aspx?qs=ap")
        discovered: list[str] = []
        seen: set[str] = set()

        try:
            response = self.session.get(
                attendance_url,
                timeout=self.marks_request_timeout,
                headers={"Referer": self._build_url("Index.aspx")},
            )
            response.raise_for_status()
        except requests.RequestException:
            return discovered

        soup = BeautifulSoup(response.text, "html.parser")
        for anchor in soup.find_all("a"):
            href = str(anchor.get("href") or "").strip()
            if not href:
                continue

            href_lower = href.lower()
            if "marks" not in href_lower and "qs=cm" not in href_lower and "qs=cml" not in href_lower and "qs=cmarks" not in href_lower:
                continue

            normalized = href.lstrip("/")
            if normalized and normalized not in seen:
                seen.add(normalized)
                discovered.append(normalized)

        return discovered

    def _find_consolidated_marks_table(self, soup: BeautifulSoup):
        code_tokens = ["code", "course code", "subject code"]
        component_tokens = ["component", "components"]
        score_tokens = ["weightage", "marks", "score"]

        for candidate in soup.find_all("table"):
            headers = [th.get_text(" ", strip=True).lower() for th in candidate.find_all("th")]
            if not headers:
                first_row = candidate.find("tr")
                if first_row is not None:
                    headers = [cell.get_text(" ", strip=True).lower() for cell in first_row.find_all(["td", "th"])]
            if not headers:
                continue

            has_code = any(any(token in header for token in code_tokens) for header in headers)
            has_component = any(any(token in header for token in component_tokens) for header in headers)
            has_score = any(any(token in header for token in score_tokens) for header in headers)

            if has_code and has_component and has_score:
                return candidate

        return None

    def _read_stale_cache(self, cache: dict[str, tuple[float, dict]], key: str | None) -> dict | None:
        normalized_key = str(key or "").strip() or "default"
        cached = cache.get(normalized_key)
        if cached is None:
            return None

        _, payload = cached
        return copy.deepcopy(payload)

    def _build_safe_html_preview(self, html: str, limit: int = 320) -> str:
        if not str(html or "").strip():
            return ""

        preview = re.sub(r"\s+", " ", str(html)).strip()
        preview = re.sub(
            r"(name=[\"']__VIEWSTATE[\"'][^>]*value=[\"'])[^\"']+([\"'])",
            r"\1[REDACTED]\2",
            preview,
            flags=re.IGNORECASE,
        )
        preview = re.sub(
            r"(name=[\"']__EVENTVALIDATION[\"'][^>]*value=[\"'])[^\"']+([\"'])",
            r"\1[REDACTED]\2",
            preview,
            flags=re.IGNORECASE,
        )

        if len(preview) > limit:
            return f"{preview[:limit]}..."
        return preview

    def _parse_consolidated_marks_subjects(self, html: str) -> list[dict[str, object]]:
        if not str(html or "").strip():
            raise PortalNetworkError(
                "Consolidated marks HTML response is empty",
                code="MARKS_EMPTY_RESPONSE",
                stage="MARKS_PARSE",
                retriable=True,
            )

        soup = BeautifulSoup(html, "html.parser")
        marks_table = self._find_consolidated_marks_table(soup)
        if marks_table is None:
            raise PortalNetworkError(
                "Consolidated marks table not found on portal page",
                code="MARKS_TABLE_NOT_FOUND",
                stage="MARKS_PARSE",
                retriable=False,
            )

        headers = [th.get_text(" ", strip=True).lower() for th in marks_table.find_all("th")]
        code_index = self._find_column_index(headers, ["code", "course code", "subject code"])
        course_index = self._find_column_index(headers, ["course", "course name", "subject", "subject name"])
        units_index = self._find_column_index(headers, ["units", "unit"])
        component_index = self._find_column_index(headers, ["component", "components"])
        weightage_index = self._find_column_index(headers, ["weightage", "marks", "score"])

        if code_index is None or course_index is None or component_index is None or weightage_index is None:
            raise PortalNetworkError(
                "Required consolidated marks columns are missing",
                code="MARKS_HTML_STRUCTURE_CHANGED",
                stage="MARKS_PARSE",
                retriable=False,
            )

        header_count = len(headers)

        subjects_by_code: dict[str, dict[str, object]] = {}
        subject_order: list[str] = []
        current_code = ""
        current_name = ""
        current_units = ""

        for row in marks_table.find_all("tr"):
            try:
                cells = row.find_all("td", recursive=False)
                if not cells:
                    cells = row.find_all("td")
                if not cells:
                    continue

                columns = self._expand_row_cells(cells, header_count)
                if len(columns) <= max(code_index, course_index, component_index, weightage_index):
                    continue

                row_code = columns[code_index].strip() if code_index < len(columns) else ""
                row_name = columns[course_index].strip() if course_index < len(columns) else ""
                row_component = columns[component_index].strip() if component_index < len(columns) else ""
                row_weightage = columns[weightage_index].strip() if weightage_index < len(columns) else ""
                row_units = columns[units_index].strip() if units_index is not None and units_index < len(columns) else ""

                if row_code:
                    current_code = row_code
                if row_name:
                    current_name = row_name
                if row_units:
                    current_units = row_units

                if not current_code or not row_component:
                    continue

                normalized_code = self._normalize_code(current_code)
                if not normalized_code:
                    continue

                if normalized_code not in subjects_by_code:
                    parsed_units = self._parse_int(current_units)
                    subjects_by_code[normalized_code] = {
                        "code": normalized_code,
                        "name": current_name or normalized_code,
                        "subject_code": normalized_code,
                        "subject_name": current_name or normalized_code,
                        "units": parsed_units if parsed_units is not None else (current_units or None),
                        "components": [],
                        "_total_obtained": 0.0,
                        "_total_max": 0.0,
                        "_explicit_total": None,
                    }
                    subject_order.append(normalized_code)
                else:
                    if current_name:
                        subjects_by_code[normalized_code]["name"] = current_name
                        subjects_by_code[normalized_code]["subject_name"] = current_name
                    if current_units:
                        parsed_units = self._parse_int(current_units)
                        subjects_by_code[normalized_code]["units"] = parsed_units if parsed_units is not None else current_units

                subject_entry = subjects_by_code[normalized_code]
                numeric_obtained, numeric_max = self._parse_component_weightage(row_weightage)

                if row_component.lower().replace(" ", "") in {"total:", "total"}:
                    subject_entry["_explicit_total"] = self._to_number_or_none(numeric_obtained)
                    if numeric_max is not None:
                        subject_entry["_total_max"] += numeric_max
                    continue

                existing_components = subject_entry.get("components", [])
                if existing_components:
                    previous = existing_components[-1]
                    previous_name = str(previous.get("name") or "").strip().lower()
                    previous_value = str(previous.get("value") or "").strip()
                    if previous_name == row_component.strip().lower() and previous_value == row_weightage.strip():
                        continue

                subject_entry["components"].append(
                    {
                        "name": row_component,
                        "value": row_weightage,
                        "numeric_value": self._to_number_or_none(numeric_obtained),
                        "max_value": self._to_number_or_none(numeric_max),
                    }
                )

                if numeric_obtained is not None:
                    subject_entry["_total_obtained"] += numeric_obtained
                if numeric_max is not None:
                    subject_entry["_total_max"] += numeric_max
            except Exception as exc:
                raise PortalNetworkError(
                    f"Unable to parse consolidated marks row: {exc}",
                    code="MARKS_PARSER_FAILURE",
                    stage="MARKS_PARSE",
                    retriable=False,
                ) from exc

        subjects: list[dict[str, object]] = []
        for code in subject_order:
            entry = subjects_by_code[code]
            total_obtained = float(entry.pop("_total_obtained", 0.0))
            total_max = float(entry.pop("_total_max", 0.0))
            explicit_total = entry.pop("_explicit_total", None)

            has_numeric_components = total_obtained > 0
            entry["total"] = self._to_number_or_zero(total_obtained) if has_numeric_components else (explicit_total or 0)
            entry["max_total"] = self._to_number_or_zero(total_max) if total_max > 0 else 60
            subjects.append(entry)

        if not subjects:
            raise PortalNetworkError(
                "Consolidated marks rows not found for the selected semester",
                code="MARKS_ROWS_NOT_FOUND",
                stage="MARKS_PARSE",
                retriable=False,
            )

        return subjects

    def _expand_row_cells(self, cells, header_count: int) -> list[str]:
        columns: list[str] = []

        for cell in cells:
            text = self._clean_cell_text(cell.get_text(" ", strip=True))
            colspan_raw = (cell.get("colspan") or "1").strip()

            try:
                span = max(int(colspan_raw), 1)
            except ValueError:
                span = 1

            columns.extend([text] * span)

        if len(columns) < header_count:
            columns.extend([""] * (header_count - len(columns)))

        return columns[:header_count]

    def _parse_faculty_contacts(self, html: str) -> list[dict[str, str]]:
        if not str(html or "").strip():
            return []

        soup = BeautifulSoup(html, "html.parser")
        email_regex = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
        contacts_by_code: dict[str, dict[str, str]] = {}

        for table in soup.find_all("table"):
            headers = [th.get_text(" ", strip=True).lower() for th in table.find_all("th")]
            if not headers:
                continue

            code_index = self._find_column_index(headers, ["code", "course code", "subject code"])
            faculty_index = self._find_column_index(headers, ["faculty", "teacher", "staff", "name"])
            email_index = self._find_column_index(headers, ["email", "e-mail", "mail"])

            if code_index is None or email_index is None:
                continue

            for row in table.find_all("tr"):
                cells = row.find_all("td")
                if not cells:
                    continue

                columns = self._expand_row_cells(cells, len(headers))
                if len(columns) <= max(code_index, email_index):
                    continue

                raw_code = columns[code_index].strip() if code_index < len(columns) else ""
                subject_code = self._normalize_code(raw_code)
                if not subject_code:
                    continue

                raw_email = columns[email_index].strip() if email_index < len(columns) else ""
                match = re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", raw_email)
                faculty_email = (match.group(0) if match else raw_email).strip().lower()
                if not email_regex.match(faculty_email):
                    continue

                faculty_name = ""
                if faculty_index is not None and faculty_index < len(columns):
                    faculty_name = columns[faculty_index].strip()

                contacts_by_code[subject_code] = {
                    "subject_code": subject_code,
                    "faculty_name": faculty_name,
                    "faculty_email": faculty_email,
                }

        return list(contacts_by_code.values())

    def _clean_cell_text(self, value: str) -> str:
        cleaned = (value or "").replace("\xa0", " ").strip()
        return "" if cleaned in {"-", "--"} else cleaned

    def _parse_component_weightage(self, raw_value: str) -> tuple[float | None, float | None]:
        value = (raw_value or "").strip()
        if not value:
            return None, None

        ratio_match = re.search(r"(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)", value)
        if ratio_match:
            return float(ratio_match.group(1)), float(ratio_match.group(2))

        numbers = re.findall(r"\d+(?:\.\d+)?", value)
        if not numbers:
            return None, None

        return float(numbers[0]), None

    def _to_number_or_none(self, value: float | None) -> int | float | None:
        if value is None:
            return None
        return int(value) if float(value).is_integer() else round(float(value), 2)

    def _to_number_or_zero(self, value: float) -> int | float:
        return int(value) if float(value).is_integer() else round(float(value), 2)

    def _extract_hidden_form_fields(self, html: str) -> dict[str, str]:
        soup = BeautifulSoup(html, "html.parser")
        fields: dict[str, str] = {}

        for hidden_input in soup.find_all("input", {"type": "hidden"}):
            name = (hidden_input.get("name") or "").strip()
            if not name:
                continue
            fields[name] = (hidden_input.get("value") or "").strip()

        return fields

    def _classify_invalid_credentials(self, html: str) -> str | None:
        text = html.lower()
        username_keywords = [
            "invalid roll number",
            "invalid username",
            "invalid login",
            "username does not exist",
            "invalid user",
            "user not found",
            "invalid enrol",
            "unauthorized user",
            "unathorized user",  # Portal has typo "Unathorized"
        ]
        password_keywords = [
            "incorrect password",
            "invalid password",
            "wrong password",
            "password incorrect",
            "password mismatch",
        ]
        captcha_keywords = [
            "invalid captcha",
            "invalid security code",
            "incorrect security code",
            "security code",
        ]
        generic_keywords = [
            "invalid credentials",
            "login failed",
            "please enter valid",
        ]
        if any(keyword in text for keyword in username_keywords):
            return "INVALID_USERNAME"
        if any(keyword in text for keyword in password_keywords):
            return "INCORRECT_PASSWORD"
        if any(keyword in text for keyword in captcha_keywords):
            return "CAPTCHA_WRONG"  # Distinct from generic failure
        if any(keyword in text for keyword in generic_keywords):
            return "LOGIN_FAILED"
        return None

    def _is_success_redirect(self, response: requests.Response) -> bool:
        redirect_targets = [
            (hop.headers.get("Location") or "").lower() for hop in response.history
        ]
        final_url = (response.url or "").lower()

        return any("index.aspx" in target for target in redirect_targets) or "index.aspx" in final_url

    def _normalize_password(self, password: str) -> str:
        # Portal has maxlength="10" on password field
        normalized = password or ""
        if len(normalized) > 10:
            normalized = normalized[:10]
        return normalized

    def _has_authenticated_session(self) -> bool:
        """
        Check if we have an authenticated portal session.

        When using Cloudflare Workers, cookies are managed server-side in the worker,
        so self.session.cookies will be empty. In that case, we skip the cookie check.

        When using HTTP proxies, cookies flow normally through the session, so we
        check them as usual.
        """
        # If using a worker, skip cookie validation (worker manages cookies server-side)
        if self._worker_base:
            self._logger.info("[PortalScraper] Using worker - skipping client-side cookie check")
            return True  # Assume cookies are managed by worker

        # For direct access or HTTP proxies, check cookies normally
        cookie_names = {cookie.name for cookie in self.session.cookies}

        # Cookies observed on successful portal auth flow.
        required_any = {"UserID", "CurrentSession", "Enrolno"}
        required_base = {"ASP.NET_SessionId", "CenterID"}

        has_auth = required_base.issubset(cookie_names) and bool(cookie_names.intersection(required_any))

        if not has_auth and self.session.proxies:
            self._logger.warning(
                "[PortalScraper] Missing auth cookies through proxy - cookies=%s",
                list(cookie_names)
            )

        return has_auth

    def _portal_session_still_valid(self) -> bool:
        """
        True if the old attendance page still loads without a login redirect.
        AttendanceDashboard.aspx can't be used: with an expired session it
        answers 200 with an empty shell instead of redirecting.
        """
        try:
            response = self.session.get(
                self._build_url("CommonS.aspx?qs=ap"),
                timeout=self.request_timeout,
                headers={"Referer": self._build_url("Index.aspx")},
            )
        except requests.RequestException:
            return False
        html = self._decode_response_if_needed(response.text)
        return not (
            "login.aspx" in str(getattr(response, "url", "") or "").lower()
            or self._looks_like_login_page(html)
            or self._is_unfollowed_login_redirect(response, html)
        )

    def _is_unfollowed_login_redirect(self, response, html: str) -> bool:
        """
        True for a 3xx pointing at login.aspx that was not followed. Through the
        API Gateway/Lambda proxy the portal's "Object moved to %2fsz%2flogin.aspx"
        reply arrives as-is, so an expired session looked like "no marks table"
        and the student saw empty marks instead of a re-login.
        """
        from urllib.parse import unquote
        status = int(getattr(response, "status_code", 0) or 0)
        if not 300 <= status < 400:
            return False
        location = str(getattr(response, "headers", {}).get("Location") or "")
        return "login.aspx" in unquote(f"{location} {(html or '')[:2000]}").lower()

    @staticmethod
    def _is_login_redirect_body(html: str) -> bool:
        """
        The portal's reply to an expired session: a short "Object moved to
        %2fsz%2fLogin.aspx" page. Through the Lambda/API Gateway proxy the
        redirect is not followed, so this body is what arrives instead of the
        login form. Read as a normal page, it has no attendance rows, and the
        app showed 0% instead of renewing the portal login.
        """
        from urllib.parse import unquote
        head = (html or "")[:2000]
        if len(html or "") > 2000 or "object moved" not in head.lower():
            return False
        return "login.aspx" in unquote(head).lower()

    def _looks_like_login_page(self, html: str) -> bool:
        if self._is_login_redirect_body(html):
            return True
        soup = BeautifulSoup(html, "html.parser")

        login_input = soup.find("input", {"name": "txtLogin"})
        password_input = soup.find("input", {"name": "txtPassword"})
        submit_button = soup.find("input", {"name": "btnSubmit"})

        form = soup.find("form")
        form_action = ((form.get("action") if form else "") or "").lower()

        has_login_form_action = "login.aspx" in form_action
        has_login_controls = bool(login_input and password_input)
        has_submit = submit_button is not None

        return (has_login_controls and has_submit) or (has_login_controls and has_login_form_action)

    def _run_post_login_navigation(self, login_url: str) -> dict:
        index_url = self._build_url("Index.aspx")
        sdb_url = self._build_url("SDB.aspx")
        # New portal uses AttendanceDashboard.aspx; fall back to CommonS.aspx?qs=ap for older sessions
        attendance_url = self._build_url("AttendanceDashboard.aspx")

        # Use 90s timeout for post-login navigation - Lambda needs time to complete full flow
        # This was the original working value before Oct 25, 2026 when it was reduced to 15s
        nav_timeout = 90

        try:
            index_response = self.session.get(
                index_url,
                timeout=nav_timeout,
                headers={"Referer": login_url},
            )
            index_response.raise_for_status()
            student_name = self._extract_student_name(self._decode_response_if_needed(index_response.text))
            student_photo_url = self._extract_student_photo(self._decode_response_if_needed(index_response.text))

            # Extract programs from Index.aspx — ddlClassof is only available here
            programs, selected_program = self._extract_programs(self._decode_response_if_needed(index_response.text))

            sdb_response = self.session.get(
                sdb_url,
                timeout=nav_timeout,
                headers={"Referer": index_url},
            )
            sdb_response.raise_for_status()

            attendance_response = self.session.get(
                attendance_url,
                timeout=nav_timeout,
                headers={"Referer": index_url},
            )
            attendance_response.raise_for_status()

            # If new dashboard returns no ad-card divs, fall back to old CommonS page
            if not self._contains_attendance_cards(self._decode_response_if_needed(attendance_response.text)):
                fallback_url = self._build_url("CommonS.aspx?qs=ap")
                fallback_response = self.session.get(
                    fallback_url,
                    timeout=nav_timeout,
                    headers={"Referer": index_url},
                )
                fallback_response.raise_for_status()
                if self._contains_attendance_table(self._decode_response_if_needed(fallback_response.text)) or self._contains_attendance_cards(self._decode_response_if_needed(fallback_response.text)):
                    attendance_response = fallback_response

            return {
                "attendance_response": attendance_response,
                "student_name": student_name,
                "student_photo_url": student_photo_url,
                "programs": programs,
                "selected_program": selected_program,
            }
        except (requests.Timeout, requests.exceptions.ReadTimeout):
            # Timeout during post-login navigation - portal is very slow.
            # Don't fail the entire login - return minimal data and let attendance fetch on-demand.
            self._logger.warning("[PortalScraper] Post-login navigation timeout (>%ds), returning minimal data", nav_timeout)
            return {
                "attendance_response": None,
                "student_name": None,
                "student_photo_url": None,
                "programs": [],
                "selected_program": None,
            }
        except requests.RequestException as exc:
            raise self._portal_network_error(
                exc,
                stage="POST_LOGIN_NAVIGATION",
                message_prefix="Unable to complete post-login navigation flow",
            ) from exc

    def _extract_student_name(self, html: str) -> str | None:
        soup = BeautifulSoup(html, "html.parser")
        name_label = soup.find(id="lblName")
        if name_label is None:
            return None

        name_text = name_label.get_text(" ", strip=True)
        return name_text or None

    def _extract_student_photo(self, html: str) -> str | None:
        """Extract student profile photo URL from Index.aspx (id='Img', class='img-rounded')."""
        soup = BeautifulSoup(html, "html.parser")
        img = soup.find(id="Img")
        if img is None:
            img = soup.find("img", class_="img-rounded")
        if img is None:
            return None

        src = (img.get("src") or "").strip()
        if not src:
            return None

        # If relative, make absolute
        if src.startswith("http"):
            return src
        return urljoin(self.base_url, src)

    def _get_student_radio_payload(self, html: str) -> dict[str, str]:
        # Exact field discovered from the portal form.
        fallback_selection = {"bl": "Student"}

        soup = BeautifulSoup(html, "html.parser")
        radios = soup.find_all("input", {"type": "radio"})

        if not radios:
            return fallback_selection

        labels_by_id: dict[str, str] = {}
        for label in soup.find_all("label"):
            target = (label.get("for") or "").strip()
            if target:
                labels_by_id[target] = label.get_text(" ", strip=True).lower()

        for radio in radios:
            name = (radio.get("name") or "").strip()
            value = (radio.get("value") or "").strip()

            if not name:
                continue

            radio_id = (radio.get("id") or "").strip()
            marker_text = " ".join(
                [
                    radio_id.lower(),
                    name.lower(),
                    value.lower(),
                    labels_by_id.get(radio_id, ""),
                    (radio.get("aria-label") or "").lower(),
                ]
            )

            if "student" in marker_text:
                return {name: value or "Student"}

        # Fallback for common value conventions.
        for radio in radios:
            name = (radio.get("name") or "").strip()
            value = (radio.get("value") or "").strip()

            if not name:
                continue

            if value.lower() in {"student", "s", "1"}:
                return {name: value}

        return fallback_selection

    def _parse_attendance(self, html: str) -> dict:
        soup = BeautifulSoup(html, "html.parser")
        attendance_items: list[dict[str, str]] = []

        # --- New portal: AttendanceDashboard.aspx with ad-card divs ---
        ad_cards = soup.find_all("div", class_="ad-card")
        if ad_cards:
            for card in ad_cards:
                code_div = card.find("div", class_="ad-card-code")
                code = code_div.get_text(" ", strip=True) if code_div else ""
                if not code:
                    continue

                attended_raw = (card.get("data-attended") or "").strip()
                sessions_raw = (card.get("data-sessions") or "").strip()
                attended_val = self._parse_int(attended_raw)
                sessions_val = self._parse_int(sessions_raw)

                if sessions_val and attended_val is not None and sessions_val > 0:
                    pct = round(attended_val / sessions_val * 100, 1)
                    percentage = f"{pct}%"
                else:
                    percentage = ""

                # Try to get subject name from a name/title element inside the card
                name_div = (
                    card.find("div", class_="ad-card-course")
                    or card.find("div", class_="ad-card-name")
                    or card.find("div", class_="ad-card-subject")
                    or card.find("div", class_="ad-card-title")
                    or card.find("p", class_="ad-card-name")
                )
                course_name = name_div.get_text(" ", strip=True) if name_div else code

                # Section: the card has a stat box labelled "Section"
                # (<div class="ad-card-stat-value">N</div><div class="ad-card-stat-label">Section</div>).
                section = ""
                # Classes left (planned) comes from data-classesleft, or the
                # "Classes left" stat box. The portal shows "TBD" when unknown.
                classes_left_raw = (card.get("data-classesleft") or "").strip()
                for box in card.find_all("div", class_="ad-card-stat-box"):
                    label_div = box.find("div", class_="ad-card-stat-label")
                    value_div = box.find("div", class_="ad-card-stat-value")
                    if not (label_div and value_div):
                        continue
                    label_text = label_div.get_text(" ", strip=True).lower()
                    if label_text in {"section", "sec", "sec."} and not section:
                        section = value_div.get_text(" ", strip=True).upper()
                    elif label_text == "classes left" and not classes_left_raw:
                        classes_left_raw = value_div.get_text(" ", strip=True)

                # History link: "View class-by-class history" → swatt.aspx?Code=SUBJECTCODE
                history_link_tag = card.find("a", href=True)
                history_link = None
                if history_link_tag:
                    history_link = self._resolve_url(history_link_tag["href"])
                else:
                    # Build it from the code
                    history_link = self._build_url(f"swatt.aspx?Code={code}")

                attendance_items.append(
                    {
                        "subject": course_name,
                        "course_abbr": code,
                        "attendance": percentage,
                        "code": code,
                        "history_link": history_link,
                        "section": section,
                        "sessions": sessions_raw,
                        "attended": attended_raw,
                        "classes_left": classes_left_raw,
                    }
                )
            if attendance_items:
                return {"attendance": attendance_items}

        # --- Old portal: HTML table format ---
        attendance_table = self._find_attendance_table(soup)
        if attendance_table is None:
            # Some sessions/terms may not have attendance rows yet.
            return {"attendance": []}

        headers = [th.get_text(" ", strip=True).lower() for th in attendance_table.find_all("th")]

        code_index = self._find_column_index(headers, ["code", "course code", "subject code"])
        abbr_index = self._find_column_index(
            headers,
            ["course abbr", "courseabbr", "abbr", "short name", "shortname"],
        )
        course_index = self._find_column_index(headers, ["course name", "subject name"])
        if course_index is None:
            course_index = self._find_column_index(headers, ["course", "subject"])
        if course_index is not None and abbr_index is not None and course_index == abbr_index:
            course_index = None

        section_index = self._find_column_index(headers, ["section"])
        sessions_index = self._find_column_index(headers, ["sessions", "session"])
        attended_index = self._find_column_index(headers, ["attended", "attendance"])
        percentage_index = self._find_column_index(headers, ["%", "percentage"])

        def get_column(columns: list[str], index: int | None, fallback_index: int) -> str:
            if index is not None and 0 <= index < len(columns):
                return columns[index]
            if 0 <= fallback_index < len(columns):
                return columns[fallback_index]
            return ""

        for row in attendance_table.find_all("tr"):
            cells = row.find_all("td")
            columns = [cell.get_text(" ", strip=True) for cell in cells]

            # Expected columns from the portal table:
            # S#, Code, CourseAbbr, Course, Section, Sessions, Attended, %
            if len(columns) < 8:
                continue

            code = get_column(columns, code_index, 1)
            code_cell_index = code_index if code_index is not None else 1
            code_cell = cells[code_cell_index] if 0 <= code_cell_index < len(cells) else None
            code_link = code_cell.find("a") if len(cells) > 1 else None
            history_link = self._resolve_url(code_link.get("href")) if code_link and code_link.get("href") else None
            course_abbr = get_column(columns, abbr_index, 2)
            course_name = get_column(columns, course_index, 3)
            section = get_column(columns, section_index, 4)
            sessions = get_column(columns, sessions_index, 5)
            attended = get_column(columns, attended_index, 6)
            percentage = get_column(columns, percentage_index, 7)

            if not course_name or not percentage:
                continue

            attendance_items.append(
                {
                    "subject": course_name,
                    "course_abbr": course_abbr,
                    "attendance": percentage,
                    "code": code,
                    "history_link": history_link,
                    "section": section,
                    "sessions": sessions,
                    "attended": attended,
                }
            )

        if not attendance_items:
            return {"attendance": []}

        return {"attendance": attendance_items}

    def _history_cache_has_abbreviations(self, history_by_date: dict[str, list[dict[str, str | bool]]]) -> bool:
        for entries in history_by_date.values():
            for entry in entries:
                if str(entry.get("subject_abbr") or "").strip():
                    return True
        return False

    def _find_attendance_table(self, soup: BeautifulSoup):
        # Primary selector from the portal sample.
        table = soup.find("table", {"id": "table"})
        if table is not None:
            return table

        expected_headers = ["code", "course", "sessions", "attended", "%"]

        for candidate in soup.find_all("table"):
            header_text = " ".join(
                th.get_text(" ", strip=True).lower() for th in candidate.find_all("th")
            )
            if header_text and all(token in header_text for token in expected_headers):
                return candidate

        return None

    def _contains_attendance_table(self, html: str) -> bool:
        soup = BeautifulSoup(html, "html.parser")
        return self._find_attendance_table(soup) is not None

    def _contains_attendance_cards(self, html: str) -> bool:
        """Detect new-style AttendanceDashboard.aspx which uses ad-card divs."""
        soup = BeautifulSoup(html, "html.parser")
        return bool(soup.find("div", class_="ad-card"))

    def _ensure_program(self, program_id: str | None) -> None:
        """Put the portal session on program_id (dual-program students). No-op if unset or already active."""
        requested_value = (program_id or "").strip()
        if not requested_value:
            return
        if (self.session.cookies.get("ClassofID") or "").strip() == requested_value:
            return
        # _switch_program re-fetches the page it is given after posting the switch.
        # Use the attendance dashboard, like the other callers: a GET of Index.aspx
        # after the switch resets ClassofID to the portal's default program.
        self._switch_program("", self._build_url("AttendanceDashboard.aspx"), requested_value)

    def _switch_program(self, html: str, attendance_url: str, program_id: str) -> str | None:
        """
        Switch to a different program/course for dual-program students.
        ddlClassof lives on Index.aspx — POST the switch there, then re-fetch attendance.
        """
        requested_value = (program_id or "").strip()
        if not requested_value:
            return html

        # Check if already on the requested program via cookie
        current_classof = (self.session.cookies.get("ClassofID") or "").strip()
        if current_classof == requested_value:
            return html

        # Fetch Index.aspx which hosts the ddlClassof dropdown
        index_url = self._build_url("Index.aspx")
        try:
            index_resp = self.session.get(index_url, timeout=self.request_timeout,
                                          headers={"Referer": index_url})
            index_resp.raise_for_status()
            index_html = self._decode_response_if_needed(index_resp.text)

            if "ddlClassof" not in index_html:
                return None

            soup = BeautifulSoup(index_html, "html.parser")
            program_dropdown = soup.find("select", {"name": "ddlClassof"})
            if not program_dropdown:
                return None

            available_values = {
                (opt.get("value") or "").strip()
                for opt in program_dropdown.find_all("option")
            }
            if requested_value not in available_values:
                return html

            switch_payload = self._extract_hidden_form_fields(index_html)
            event_target = self._resolve_event_target(program_dropdown) or "ddlClassof"
            switch_payload.update({
                "__EVENTTARGET": event_target,
                "__EVENTARGUMENT": "",
                "ddlClassof": requested_value,
            })
            self.session.post(
                index_url, data=switch_payload, timeout=self.request_timeout,
                allow_redirects=True, headers={"Referer": index_url},
            )
        except requests.RequestException as exc:
            raise self._portal_network_error(
                exc,
                stage="ATTENDANCE_SWITCH_PROGRAM",
                message_prefix="Unable to switch program on portal",
            ) from exc

        # Re-fetch the attendance page with the updated program context
        try:
            resp = self.session.get(
                attendance_url, timeout=self.request_timeout,
                headers={"Referer": index_url},
            )
            resp.raise_for_status()
            return resp.text
        except requests.RequestException as exc:
            raise self._portal_network_error(
                exc,
                stage="ATTENDANCE_SWITCH_PROGRAM",
                message_prefix="Unable to fetch attendance after program switch",
            ) from exc

    def _switch_semester(self, html: str, attendance_url: str, semester_id: str) -> str | None:
        soup = BeautifulSoup(html, "html.parser")
        semester_dropdown = soup.find("select", {"name": "ddlSem"})

        if semester_dropdown is None:
            return None

        selected_option = semester_dropdown.find("option", selected=True)
        selected_value = (selected_option.get("value") if selected_option else "") or ""

        requested_value = (semester_id or "").strip()
        if not requested_value:
            return html

        available_values = {
            (option.get("value") or "").strip()
            for option in semester_dropdown.find_all("option")
        }
        if requested_value not in available_values:
            return html

        if selected_value == requested_value:
            return html

        payload = self._extract_hidden_form_fields(html)
        event_target = self._resolve_event_target(semester_dropdown) or "ddlSem"
        payload.update(
            {
                "__EVENTTARGET": event_target,
                "__EVENTARGUMENT": "",
                "ddlSem": requested_value,
            }
        )

        try:
            response = self.session.post(
                attendance_url,
                data=payload,
                timeout=self.request_timeout,
                allow_redirects=True,
                headers={"Referer": attendance_url},
            )
            response.raise_for_status()
            switched_html = self._decode_response_if_needed(response.text)

            # If the response looks like a login page, session is stale
            if self._looks_like_login_page(switched_html):
                raise PortalAuthenticationError(
                    "Portal session expired during semester switch",
                    code="SESSION_EXPIRED",
                )

            switched_semesters, switched_selected = self._extract_semesters(switched_html)
            has_requested_semester = any(str(item.get("id") or "").strip() == requested_value for item in switched_semesters)
            if has_requested_semester and switched_selected and switched_selected != requested_value:
                # The POST may have used a stale VIEWSTATE. Re-fetch the page fresh
                # and try the switch one more time before failing.
                try:
                    fresh_response = self.session.get(
                        attendance_url,
                        timeout=self.request_timeout,
                        headers={"Referer": self._build_url("Index.aspx")},
                    )
                    fresh_response.raise_for_status()
                    fresh_html = self._decode_response_if_needed(fresh_response.text)
                    if not self._looks_like_login_page(fresh_html):
                        fresh_payload = self._extract_hidden_form_fields(fresh_html)
                        fresh_payload.update({
                            "__EVENTTARGET": event_target,
                            "__EVENTARGUMENT": "",
                            "ddlSem": requested_value,
                        })
                        retry_response = self.session.post(
                            attendance_url,
                            data=fresh_payload,
                            timeout=self.request_timeout,
                            allow_redirects=True,
                            headers={"Referer": attendance_url},
                        )
                        retry_response.raise_for_status()
                        retry_html = self._decode_response_if_needed(retry_response.text)
                        _, retry_selected = self._extract_semesters(retry_html)
                        if retry_selected == requested_value:
                            return retry_html
                except Exception:
                    pass
                raise PortalNetworkError(
                    "Portal did not switch to requested semester",
                    code="SEMESTER_SWITCH_MISMATCH",
                    stage="ATTENDANCE_SWITCH_SEMESTER",
                    retriable=False,
                    http_status=502,
                )
            return switched_html
        except requests.RequestException as exc:
            raise self._portal_network_error(
                exc,
                stage="ATTENDANCE_SWITCH_SEMESTER",
                message_prefix="Unable to switch semester",
            ) from exc

    def _has_recorded_sessions(self, items) -> bool:
        """True when at least one subject has a held session. A new semester lists
        its subjects with 0 sessions, which must not count as real attendance."""
        return any((self._parse_int(str(item.get("sessions", ""))) or 0) > 0 for item in items or [])

    def _prefer_previous_semester_with_attendance(
        self, payload: dict, current_html: str, semesters: list[dict], newest_id: str,
    ) -> dict:
        """
        Switch to the semester before newest_id and return its payload if it has
        attendance rows; otherwise keep the given payload. A label containing
        "semester" is preferred, so "SIP" or "Summer Term" is not picked over
        the previous regular semester.
        """
        older = sorted(
            (sem for sem in semesters if str(sem.get("id")) != str(newest_id)),
            key=lambda sem: int(sem["id"]),
            reverse=True,
        )
        previous = next((sem for sem in older if "semester" in sem["label"].lower()), older[0] if older else None)
        if previous is None:
            return payload
        try:
            html = self._switch_semester(current_html, self._build_url("AttendanceDashboard.aspx"), previous["id"])
        except (PortalNetworkError, PortalAuthenticationError) as exc:
            self._logger.info("Login: could not switch to previous semester %s: %s", previous["id"], exc)
            return payload
        if not html:
            return payload
        previous_payload = self._build_attendance_payload(html)
        if self._has_recorded_sessions(previous_payload.get("attendance")):
            self._logger.info(
                "Login: newest semester %s has no attendance yet; showing %s",
                newest_id, previous["label"],
            )
            return previous_payload
        return payload

    def _extract_programs(self, html: str) -> tuple[list[dict[str, str]], str | None]:
        """Extract programs/courses dropdown (if exists) for students enrolled in multiple programs."""
        soup = BeautifulSoup(html, "html.parser")
        # Look for the class/year dropdown used for dual-program students
        program_dropdown = soup.find("select", {"name": "ddlClassof"})

        if program_dropdown is None:
            return [], None

        programs: list[dict[str, str]] = []
        selected_program: str | None = None

        for option in program_dropdown.find_all("option"):
            value = (option.get("value") or "").strip()
            label = option.get_text(" ", strip=True)

            # Skip empty or placeholder options
            if not value or value == "0" or label.lower() in ["select", "-- select --"]:
                continue

            programs.append({"id": value, "label": label})
            if option.has_attr("selected"):
                selected_program = value

        if not programs:
            return [], None

        # Always default to the earliest year (lowest number) regardless of
        # what the portal has selected — the portal defaults to the latest/newest
        # program which often has no data yet.
        sorted_programs = sorted(
            programs,
            key=lambda p: int(p["id"]) if p["id"].isdigit() else 9999,
        )
        selected_program = sorted_programs[0]["id"]

        return programs, selected_program

    def _extract_semesters(self, html: str, is_dual_program: bool = False) -> tuple[list[dict[str, str]], str | None]:
        soup = BeautifulSoup(html, "html.parser")
        semester_dropdown = soup.find("select", {"name": "ddlSem"})

        if semester_dropdown is None:
            return [], None

        semesters: list[dict[str, str]] = []
        selected_semester: str | None = None

        for option in semester_dropdown.find_all("option"):
            value = (option.get("value") or "").strip()
            label = option.get_text(" ", strip=True)

            if not value.isdigit():
                continue

            semesters.append({"id": value, "label": label})
            if option.has_attr("selected"):
                selected_semester = value

        if not semesters:
            return [], None

        # If the portal HTML has an explicitly selected option, always respect it.
        # Only fall back to auto-selecting the latest regular semester when the
        # portal HTML shows nothing selected (e.g. immediately after login before
        # a semester has been committed to the session cookie).
        if selected_semester:
            return semesters, selected_semester

        # No option was marked selected — pick the latest regular semester as default.
        _skip_keywords = {"compre", "makeup", "back", "ex", "st -", "st-"}
        regular = [
            s for s in semesters
            if not any(kw in s["label"].lower() for kw in _skip_keywords)
        ]
        selected_semester = max(
            regular or semesters,
            key=lambda s: int(s["id"]),
        )["id"]

        return semesters, selected_semester

    def _reload_attendance_for_semester_cookie(self, attendance_url: str, semester_id: str) -> str | None:
        """Switch semester via the SemesterID cookie when the page has no dropdown."""
        requested = str(semester_id or "").strip()
        if not requested.isdigit():
            return None
        known_ids = {str(item.get("id") or "").strip() for item in getattr(self, "_known_semesters", [])}
        if known_ids and requested not in known_ids:
            return None
        self._set_portal_cookie("SemesterID", requested)
        try:
            response = self.session.get(
                attendance_url,
                timeout=self.request_timeout,
                headers={"Referer": self._build_url("Index.aspx")},
            )
            response.raise_for_status()
        except requests.RequestException:
            return None
        return self._decode_response_if_needed(response.text)

    def _build_attendance_payload(self, html: str, is_dual_program: bool = False) -> dict:
        semesters, selected_semester = self._extract_semesters(html, is_dual_program=is_dual_program)
        programs, selected_program = self._extract_programs(html)
        parsed = self._parse_attendance(html)
        if semesters:
            self._known_semesters = list(semesters)
        elif getattr(self, "_known_semesters", None):
            # Page without the dropdown: keep the list we saw before and take the
            # selected semester from the portal's SemesterID cookie.
            semesters = list(self._known_semesters)
            cookie_semester = next(
                (str(c.value or "").strip() for c in self.session.cookies if c.name == "SemesterID"),
                "",
            )
            if any(str(item.get("id")) == cookie_semester for item in semesters):
                selected_semester = cookie_semester
        parsed["semesters"] = semesters
        parsed["selected_semester"] = selected_semester
        parsed["programs"] = programs
        parsed["selected_program"] = selected_program
        return parsed

    def _safe_fetch_courses_map(self, semester_id: str | None) -> dict[str, int]:
        try:
            return self._fetch_courses_map(semester_id)
        except Exception as exc:
            # Do not break attendance flow if Courses tab parsing fails.
            self._logger.warning("Courses page fetch failed for semester %s: %s", semester_id, exc)
            return {}

    def _safe_fetch_courses_name_map(self, semester_id: str | None) -> dict[str, str]:
        try:
            return self._fetch_courses_name_map(semester_id)
        except Exception:
            return {}

    def _fetch_courses_map(self, semester_id: str | None) -> dict[str, int]:
        # Use the exact Academics -> Courses page as requested.
        courses_url = self._build_url("rc/cr.aspx")
        # Like swatt.aspx, the Courses page loads the semester in the SemesterID
        # cookie. A new semester's page may have no dropdown to switch with, so
        # set the cookie first or the page lists another semester's courses and
        # no subject gets its total sessions.
        if str(semester_id or "").strip().isdigit():
            self._set_portal_cookie("SemesterID", str(semester_id).strip())

        try:
            courses_response = self.session.get(
                courses_url,
                timeout=self.request_timeout,
                headers={"Referer": self._build_url("Index.aspx")},
            )
            courses_response.raise_for_status()
        except requests.RequestException as exc:
            raise self._portal_network_error(
                exc,
                stage="COURSES_FETCH",
                message_prefix="Unable to fetch Courses page from college portal",
            ) from exc

        html = self._decode_response_if_needed(courses_response.text)
        if semester_id:
            switched_html = self._switch_semester_on_page(html, courses_url, semester_id)
            if switched_html is not None:
                html = switched_html

        if self._looks_like_login_page(html):
            raise PortalAuthenticationError(
                "Portal returned login page while loading Courses",
                code="SESSION_EXPIRED",
            )

        # Cache the name map on the instance while we have the HTML
        self._last_courses_name_map = self._parse_courses_name_map(html)
        return self._parse_courses_map(html)

    def _fetch_courses_name_map(self, semester_id: str | None) -> dict[str, str]:
        """Return cached name map if available (populated by _fetch_courses_map), else fetch fresh."""
        if hasattr(self, "_last_courses_name_map") and self._last_courses_name_map:
            name_map = self._last_courses_name_map
            self._last_courses_name_map = {}
            return name_map

        courses_url = self._build_url("rc/cr.aspx")
        try:
            courses_response = self.session.get(
                courses_url,
                timeout=self.request_timeout,
                headers={"Referer": self._build_url("Index.aspx")},
            )
            courses_response.raise_for_status()
        except requests.RequestException as exc:
            raise self._portal_network_error(
                exc,
                stage="COURSES_FETCH",
                message_prefix="Unable to fetch Courses page from college portal",
            ) from exc

        html = self._decode_response_if_needed(courses_response.text)
        if semester_id:
            switched_html = self._switch_semester_on_page(html, courses_url, semester_id)
            if switched_html is not None:
                html = switched_html

        if self._looks_like_login_page(html):
            raise PortalAuthenticationError(
                "Portal returned login page while loading Courses",
                code="SESSION_EXPIRED",
            )
        return self._parse_courses_name_map(html)

    def _switch_semester_on_page(self, html: str, page_url: str, semester_id: str) -> str | None:
        soup = BeautifulSoup(html, "html.parser")

        select_element = soup.find("select", {"name": "ddlSem"})
        if select_element is None:
            # Fallback to first select with numeric options.
            for candidate in soup.find_all("select"):
                values = [(option.get("value") or "").strip() for option in candidate.find_all("option")]
                if any(value.isdigit() for value in values):
                    select_element = candidate
                    break

        if select_element is None:
            return None

        selected_option = select_element.find("option", selected=True)
        selected_value = (selected_option.get("value") if selected_option else "") or ""

        requested_value = (semester_id or "").strip()
        if not requested_value:
            return html

        available_values = {
            (option.get("value") or "").strip()
            for option in select_element.find_all("option")
        }
        if requested_value not in available_values:
            return html

        # REMOVED: Early return when semester matches - marks pages need postback even
        # when the semester is already selected to populate the card-body.
        # if selected_value == requested_value:
        #     return html

        select_name = (select_element.get("name") or "").strip()
        event_target = self._resolve_event_target(select_element)
        if not select_name or not event_target:
            return None

        payload = self._extract_hidden_form_fields(html)
        payload.update(
            {
                "__EVENTTARGET": event_target,
                "__EVENTARGUMENT": "",
                select_name: requested_value,
            }
        )

        try:
            response = self.session.post(
                page_url,
                data=payload,
                timeout=self.request_timeout,
                allow_redirects=True,
                headers={"Referer": page_url},
            )
            response.raise_for_status()
            switched_html = self._decode_response_if_needed(response.text)
            switched_semesters, switched_selected = self._extract_semesters(switched_html)
            has_requested_semester = any(str(item.get("id") or "").strip() == requested_value for item in switched_semesters)
            if has_requested_semester and switched_selected and switched_selected != requested_value:
                raise PortalNetworkError(
                    "Portal did not switch to requested semester",
                    code="SEMESTER_SWITCH_MISMATCH",
                    stage="SEMESTER_SWITCH",
                    retriable=False,
                    http_status=502,
                )
            return switched_html
        except requests.RequestException as exc:
            raise self._portal_network_error(
                exc,
                stage="SEMESTER_SWITCH",
                message_prefix="Unable to switch semester on portal page",
            ) from exc

    def _resolve_event_target(self, select_element) -> str:
        select_name = str((select_element.get("name") or "")).strip()
        select_id = str((select_element.get("id") or "")).strip()
        onchange = str((select_element.get("onchange") or "")).strip()

        if onchange:
            match = re.search(r"__doPostBack\('(.*?)'", onchange)
            if match and str(match.group(1) or "").strip():
                return str(match.group(1)).strip()

        return select_id or select_name

    def _parse_courses_map(self, html: str) -> dict[str, int]:
        soup = BeautifulSoup(html, "html.parser")
        courses_map: dict[str, int] = {}

        for table in soup.find_all("table"):
            headers = [th.get_text(" ", strip=True).lower() for th in table.find_all("th")]
            if not headers:
                continue

            code_index = self._find_column_index(headers, ["code", "course code", "subject code"])
            total_index = self._find_column_index(
                headers,
                ["sessions", "total sessions", "totalsessions", "session total", "no. of sessions"],
            )

            if code_index is None or total_index is None:
                continue

            for row in table.find_all("tr"):
                cols = row.find_all("td")
                if len(cols) <= max(code_index, total_index):
                    continue

                code_value = self._normalize_code(cols[code_index].get_text(" ", strip=True))
                total_value = self._parse_int(cols[total_index].get_text(" ", strip=True))

                if code_value and total_value is not None:
                    courses_map[code_value] = total_value

        return courses_map

    def _parse_courses_name_map(self, html: str) -> dict[str, str]:
        """Parse code → short abbreviation from the Courses page (rc/cr.aspx).

        The portal table has columns: Code | Course | Strem | Short Name | Units | Sessions
        "Strem" is the short abbreviation (MA, BE, HRM, etc.) — that's what we want.
        """
        soup = BeautifulSoup(html, "html.parser")
        name_map: dict[str, str] = {}

        for table in soup.find_all("table"):
            headers = [th.get_text(" ", strip=True).lower() for th in table.find_all("th")]
            if not headers:
                continue

            code_index = self._find_column_index(headers, ["code", "course code", "subject code"])
            if code_index is None:
                continue

            # "Strem" column holds the short abbreviation (MA, BE, HRM…)
            abbr_index = self._find_column_index(headers, ["strem", "abbr", "abbreviation", "short"])
            if abbr_index is None:
                continue

            for row in table.find_all("tr"):
                cols = row.find_all("td")
                if len(cols) <= max(code_index, abbr_index):
                    continue

                code_value = self._normalize_code(cols[code_index].get_text(" ", strip=True))
                abbr_value = cols[abbr_index].get_text(" ", strip=True).strip()

                if code_value and abbr_value:
                    name_map[code_value] = abbr_value

        # Fallback: If Courses page scraping failed or returned empty, use intelligent abbreviations
        if not name_map:
            name_map = self._generate_fallback_abbreviations()

        return name_map

    def _generate_fallback_abbreviations(self) -> dict[str, str]:
        """Generate intelligent abbreviations from subject names as fallback.

        This is used when the portal's Courses page doesn't provide abbreviations.
        Returns a mapping of code → abbreviation based on subject prefixes.
        """
        # Common subject abbreviations based on course codes
        fallback_map = {
            # Management/Business subjects (SH prefix)
            "SHGM": "BE",      # Business Environment
            "SHHR": "HRM",     # Human Resource Management
            "SHAC": "MA",      # Management Accounting
            "SHOP": "OM",      # Operations Management
            "SHMK": "MKT",     # Marketing
            "SHFM": "FM",      # Financial Management
            "SHEP": "ENT",     # Entrepreneurship
            "SHRM": "RM",      # Research Methods
            "SHSP": "SP",      # Strategic Planning
            "SHBP": "BP",      # Business Planning

            # Information Systems/Technology (SHIS prefix)
            "SHIS": "IT",      # Information Technology/Systems

            # Computer Science subjects
            "CS": "CS",
            "IS": "IS",
            "IT": "IT",

            # Engineering subjects
            "ME": "ME",        # Mechanical
            "EE": "EE",        # Electrical
            "EC": "EC",        # Electronics
            "CE": "CE",        # Civil

            # Sciences
            "PH": "PHY",       # Physics
            "CH": "CHEM",      # Chemistry
            "MA": "MATH",      # Mathematics
            "BI": "BIO",       # Biology
        }

        self._logger.warning("Using fallback abbreviation map - Courses page scraping failed")
        return fallback_map

    def _generate_smart_abbreviation(self, subject_name: str) -> str:
        """Generate a smart abbreviation from a full subject name.

        Examples:
        - "Business Environment" → "BE"
        - "Human Resource Management" → "HRM"
        - "Cyber Security and Cyber Laws" → "CSCL"
        - "Introduction to Entrepreneurship & Startup Ecosystem" → "IESE"
        """
        if not subject_name:
            return ""

        # Remove common filler words
        filler_words = {"and", "of", "to", "the", "in", "for", "on", "with", "&"}

        # Split into words and clean
        words = subject_name.strip().split()
        meaningful_words = [w for w in words if w.lower() not in filler_words]

        # If we have 2-3 meaningful words, take first letter of each
        if 2 <= len(meaningful_words) <= 3:
            return "".join(w[0].upper() for w in meaningful_words)

        # For longer names (4+ words), be more selective
        if len(meaningful_words) >= 4:
            # Take first letter of important words (usually first, last, and key middle words)
            # Skip articles, prepositions, conjunctions
            important_words = []
            for word in meaningful_words:
                # Keep words that start with capital or are longer than 3 chars
                if word[0].isupper() or len(word) > 3:
                    important_words.append(word)

            # Take first letters of up to 4 important words
            if important_words:
                return "".join(w[0].upper() for w in important_words[:4])

        # Fallback: first 3 letters uppercase
        return subject_name[:3].upper()

    def _merge_attendance_with_total_sessions(
        self,
        attendance_items: list[dict[str, str]],
        courses_map: dict[str, int],
    ) -> list[dict[str, str | int | None]]:
        merged: list[dict[str, str | int | None]] = []

        for item in attendance_items:
            code = self._normalize_code(str(item.get("code", "")))
            sessions = self._parse_int(str(item.get("sessions", "")))
            attended = self._parse_int(str(item.get("attended", "")))
            # Prefer the classes left shown on the attendance card itself; the
            # Courses page often lists another semester's courses. Fall back to
            # it only when the card has no number (e.g. "TBD").
            card_left = self._parse_int(str(item.get("classes_left", "")))
            if card_left is not None and sessions is not None:
                total_sessions = sessions + max(card_left, 0)
            else:
                total_sessions = courses_map.get(code)
            if total_sessions is None:
                self._logger.warning(
                    "No total sessions for %s (Courses page codes: %s)",
                    code, sorted(courses_map)[:20],
                )

            remaining_classes: int | None = None
            max_possible_percentage: float | None = None

            if total_sessions is not None and sessions is not None:
                remaining_classes = max(total_sessions - sessions, 0)

            if total_sessions is not None and total_sessions > 0 and attended is not None:
                possible_attended = attended + (remaining_classes or 0)
                max_possible_percentage = round((possible_attended / total_sessions) * 100, 2)

            merged.append(
                {
                    **item,
                    "total_sessions": total_sessions,
                    "remaining_classes": remaining_classes,
                    "max_possible_percentage": max_possible_percentage,
                }
            )

        return merged

    def _build_overall_feasibility(self, attendance_items: list[dict[str, str | int | float | None]]) -> dict:
        if not attendance_items:
            return {
                "sessions": 0,
                "attended": 0,
                "total_sessions": None,
                "remaining_classes": None,
                "max_possible_percentage": None,
            }

        sessions_total = 0
        attended_total = 0
        total_sessions_total = 0
        has_missing_total_sessions = False

        for item in attendance_items:
            sessions_value = self._parse_int(str(item.get("sessions", ""))) or 0
            attended_value = self._parse_int(str(item.get("attended", ""))) or 0
            total_sessions_value = item.get("total_sessions")

            sessions_total += sessions_value
            attended_total += attended_value

            if isinstance(total_sessions_value, int):
                total_sessions_total += total_sessions_value
            else:
                has_missing_total_sessions = True

        if has_missing_total_sessions or total_sessions_total <= 0:
            return {
                "sessions": sessions_total,
                "attended": attended_total,
                "total_sessions": None,
                "remaining_classes": None,
                "max_possible_percentage": None,
            }

        remaining_total = max(total_sessions_total - sessions_total, 0)
        max_possible = round(((attended_total + remaining_total) / total_sessions_total) * 100, 2)

        return {
            "sessions": sessions_total,
            "attended": attended_total,
            "total_sessions": total_sessions_total,
            "remaining_classes": remaining_total,
            "max_possible_percentage": max_possible,
        }

    def _scrape_all_subject_history(self, attendance_items: list[dict[str, str]]) -> dict[str, list[dict[str, str | bool]]]:
        history_by_date, _failed_codes = self._scrape_all_subject_history_with_failures(attendance_items)
        return history_by_date

    def _scrape_all_subject_history_with_failures(
        self, attendance_items: list[dict[str, str]]
    ) -> tuple[dict[str, list[dict[str, str | bool]]], list[str]]:
        """Scrape every subject's history page. Also returns the codes of subjects that failed."""
        history_by_date: dict[str, list[dict[str, str | bool]]] = {}
        failed_codes: list[str] = []

        self._logger.debug(f"Scraping history for {len(attendance_items)} subjects")

        for idx, item in enumerate(attendance_items):
            history_link = str(item.get("history_link") or "").strip()
            code = str(item.get("code") or "").strip()

            if not history_link:
                self._logger.debug(f"Skipping {code} - no history link")
                continue

            # Add a small delay between requests to avoid overwhelming the portal
            if idx > 0:
                time.sleep(0.3)

            try:
                entries = self._scrape_subject_history_page(
                    history_link=history_link,
                    subject=str(item.get("subject") or "").strip(),
                    subject_abbr=str(item.get("course_abbr") or "").strip(),
                    code=str(item.get("code") or "").strip(),
                )

                for entry in entries:
                    entry_date = str(entry.get("date") or "").strip()
                    if not entry_date:
                        continue
                    history_by_date.setdefault(entry_date, []).append(entry)
            except Exception as e:
                self._logger.error(f"Failed to scrape history for {code}: {e}")
                failed_codes.append(code)
                # Continue with next subject instead of failing entirely
                continue

        self._logger.debug(f"History scraping complete: {len(history_by_date)} dates")
        return history_by_date, failed_codes

    def _scrape_subject_history_page(
        self,
        history_link: str,
        subject: str,
        subject_abbr: str,
        code: str,
    ) -> list[dict[str, str | bool]]:
        url = self._resolve_url(history_link)

        try:
            # Ensure session cookies are fresh and include all necessary cookies
            # The portal requires proper referer and session cookies
            headers = {
                "Referer": self._build_url("AttendanceDashboard.aspx"),
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.9",
                "Accept-Encoding": "gzip, deflate",
                "Connection": "keep-alive",
                "Upgrade-Insecure-Requests": "1",
                "Cache-Control": "max-age=0",
            }

            self._logger.debug(f"Fetching history: {url}")

            response = self.session.get(
                url,
                timeout=self.request_timeout,
                headers=headers,
                allow_redirects=True,
            )
            response.raise_for_status()

            # Check if we got redirected to login page (session expired)
            if self._looks_like_login_page(response.text):
                self._logger.error(f"Session expired while fetching history for {code}")
                return []

            # Check if response is too small (likely an error page)
            if len(response.text) < 100:
                self._logger.error(f"Invalid response for {code}: {len(response.text)} bytes")
                return []

        except requests.RequestException as exc:
            self._logger.error(f"Network error fetching history for {code}: {exc}")
            raise self._portal_network_error(
                exc,
                stage="HISTORY_FETCH",
                message_prefix="Unable to fetch subject history page",
            ) from exc

        soup = BeautifulSoup(response.text, "html.parser")

        # Save first response for debugging if needed (only in debug mode)
        if self._logger.isEnabledFor(logging.DEBUG) and not hasattr(self, '_history_debug_saved'):
            try:
                debug_file = f"/tmp/history_debug_{code}.html"
                with open(debug_file, 'w', encoding='utf-8') as f:
                    f.write(response.text)
                self._logger.debug(f"Saved history page to {debug_file}")
                self._history_debug_saved = True
            except Exception:
                pass

        entries: list[dict[str, str | bool]] = []

        # --- New portal: swatt.aspx with dw-table and dw-status-badge spans ---
        dw_table = soup.find("table", class_="dw-table")
        if dw_table:
            for row in dw_table.find_all("tr"):
                cells = row.find_all("td")
                if len(cells) < 2:
                    continue

                # Columns: Session | Date | Topic | Status
                date_text = cells[1].get_text(" ", strip=True) if len(cells) > 1 else ""
                parsed_date = self._extract_history_date([date_text])

                status_badge = None
                for cell in cells:
                    status_badge = cell.find("span", class_="dw-status-badge")
                    if status_badge:
                        break

                if status_badge is None:
                    continue

                badge_classes = status_badge.get("class", [])
                badge_text = status_badge.get_text(" ", strip=True).lower()

                if "dw-attended" in badge_classes or "attended" in badge_text:
                    attended = True
                elif "dw-missed" in badge_classes or "missed" in badge_text or "absent" in badge_text:
                    attended = False
                else:
                    continue

                if not parsed_date:
                    continue

                entries.append(
                    {
                        "date": parsed_date,
                        "attended": attended,
                        "subject": subject,
                        "subject_abbr": subject_abbr,
                        "code": code,
                    }
                )

            if entries:
                return entries
            self._logger.debug(f"Found dw-table but no entries for {code}")

        # --- Old portal: generic table parsing ---
        for table_idx, table in enumerate(soup.find_all("table")):
            headers = [th.get_text(" ", strip=True).lower() for th in table.find_all("th")]
            if not headers:
                continue

            date_index = self._find_column_index(headers, ["date", "session date", "ssessiondt"])
            attended_index = self._find_column_index(headers, ["attended", "attendance"])

            if date_index is None or attended_index is None:
                continue

            for row in table.find_all("tr"):
                cells = row.find_all("td")
                if len(cells) <= max(date_index, attended_index):
                    continue

                parsed_date = self._extract_history_date([cells[date_index].get_text(" ", strip=True)])
                attended = self._extract_history_attendance(cells, attended_index)

                if not parsed_date or attended is None:
                    continue

                entries.append(
                    {
                        "date": parsed_date,
                        "attended": attended,
                        "subject": subject,
                        "subject_abbr": subject_abbr,
                        "code": code,
                    }
                )

            if entries:
                break

        if not entries:
            self._logger.debug(f"No entries found for {code}")

        return entries

    def _extract_history_date(self, values: list[str]) -> str | None:
        date_formats = [
            "%d/%m/%Y",
            "%d-%m-%Y",
            "%Y-%m-%d",
            "%d %b %Y",
            "%d %B %Y",
        ]

        for value in values:
            cleaned = " ".join((value or "").split())
            if not cleaned:
                continue

            for fmt in date_formats:
                try:
                    return datetime.strptime(cleaned, fmt).strftime("%Y-%m-%d")
                except ValueError:
                    continue

            match = re.search(r"(\d{1,2}[/-]\d{1,2}[/-]\d{4})", cleaned)
            if match:
                candidate = match.group(1)
                for fmt in ("%d/%m/%Y", "%d-%m-%Y"):
                    try:
                        return datetime.strptime(candidate, fmt).strftime("%Y-%m-%d")
                    except ValueError:
                        continue

        return None

    def _extract_history_attendance(self, cells, attended_index: int | None = None) -> bool | None:
        true_tokens = {"present", "yes", "attended", "true", "p", "1", "y"}
        false_tokens = {"absent", "no", "not attended", "false", "a", "0", "n"}

        cells_to_check = cells
        if attended_index is not None and 0 <= attended_index < len(cells):
            cells_to_check = [cells[attended_index]]

        for cell in cells_to_check:
            image = cell.find("img")
            if image:
                image_signature = " ".join(
                    [
                        (image.get("src") or "").lower(),
                        (image.get("alt") or "").lower(),
                        (image.get("title") or "").lower(),
                    ]
                )
                if "present" in image_signature:
                    return True
                if "absent" in image_signature:
                    return False

            text = " ".join((cell.get_text(" ", strip=True) or "").split()).lower()
            if not text:
                continue

            if text in true_tokens:
                return True
            if text in false_tokens:
                return False

            if "present" in text:
                return True
            if "absent" in text:
                return False

        return None

    def _find_column_index(self, headers: list[str], candidates: list[str]) -> int | None:
        for index, header in enumerate(headers):
            normalized = " ".join(header.split())
            if any(candidate in normalized for candidate in candidates):
                return index
        return None

    def _set_portal_cookie(self, name: str, value: str) -> None:
        """
        Set a portal cookie, replacing every existing copy of it.

        The portal sets cookies such as SemesterID on its own domain. A plain
        cookies.set(name, value) adds a second, domain-less copy, and the
        portal keeps reading the old one, so pages kept showing Semester I.
        """
        value = str(value or "").strip()
        if not value:
            return
        existing = [c for c in self.session.cookies if c.name == name]
        if not existing:
            self.session.cookies.set(name, value)
            return
        for cookie in existing:
            self.session.cookies.set(name, value, domain=cookie.domain, path=cookie.path)

    def _semester_cache_key(self, semester_id: str | None, program_id: str | None = None) -> str:
        cleaned_sem = str(semester_id or "").strip() or "__active__"
        cleaned_prog = str(program_id or "").strip() or "__active__"
        return f"{cleaned_prog}:{cleaned_sem}"

    def _read_cache(self, cache: dict[str, tuple[float, dict]], key: str, ttl_seconds: float) -> dict | None:
        if ttl_seconds <= 0:
            return None

        now = time.time()
        entry = cache.get(key)
        if entry is None:
            return None

        expires_at, payload = entry
        if expires_at < now:
            cache.pop(key, None)
            return None

        return copy.deepcopy(payload)

    def _write_cache(self, cache: dict[str, tuple[float, dict]], key: str, payload: dict, ttl_seconds: float) -> None:
        if not key:
            return
        if ttl_seconds <= 0:
            return

        cache[key] = (time.time() + ttl_seconds, copy.deepcopy(payload))

    def _portal_network_error(self, exc: requests.RequestException, stage: str, message_prefix: str) -> PortalNetworkError:
        upper_stage = (stage or "DATA_FETCH").strip().upper()

        if isinstance(exc, requests.Timeout):
            # ── Timeout handling strategy ─────────────────────────────────────
            # The college portal is genuinely slow (15-25s per page). A timeout
            # does NOT mean the IP is blocked — it means the server was slow.
            #
            # Rules per tier:
            #   Workers      — fixed IPs, so timeout CAN mean an IP block.
            #                  Keep the existing block + rotate behaviour.
            #   Lambda       — IPs rotate per invocation anyway. Don't block the
            #                  endpoint. Just rotate to the next one so the retry
            #                  hits a fresh Lambda execution context.
            #   API Gateway  — Fireprox gives a new AWS IP on every request.
            #                  Blocking the endpoint URL makes no sense. Rotate only.
            #   HTTP proxy   — fixed datacenter IPs, could be blocked. Short block.
            #
            # In all non-Worker cases we just call _apply_fallback_tiers() so the
            # next tier/endpoint is selected for the caller's retry — no cooldown.
            _authenticated_stages = {
                "POST_LOGIN_NAVIGATION",
                "ATTENDANCE_FETCH",
                "ATTENDANCE_SWITCH_SEMESTER",
                "ATTENDANCE_SWITCH_PROGRAM",
                "HISTORY_FETCH",
                "MARKS_PAGE_FETCH",
                "FACULTY_FETCH",
                "COURSES_FETCH",
            }
            if upper_stage in _authenticated_stages and self._worker_base:
                # Worker timeout — fixed IP, could be a real block. Mark + rotate.
                self._rotator.mark_current_blocked()
                self._worker_base = self._resolve_worker_base()
                self._apply_fallback_tiers()
            elif upper_stage in _authenticated_stages and not self._worker_base:
                # Fallback tier timeout — portal was slow, not our IP being blocked.
                # Rotate to the next endpoint without any cooldown penalty.
                try:
                    from services.lambda_rotator import lambda_rotator as _lr
                    snapshot = _lr.endpoint_snapshot()
                    active_endpoint = next(
                        (ep for ep in snapshot["endpoints"] if self.base_url.startswith(ep.rstrip("/"))),
                        None,
                    )
                    if active_endpoint:
                        _lr.force_rotate(active_endpoint)
                        self._logger.info(
                            "[PortalScraper] Lambda timeout (slow portal) — rotating to next endpoint, no cooldown"
                        )
                        self._apply_fallback_tiers()
                        return PortalNetworkError(
                            f"{message_prefix}: request timed out (portal slow)",
                            code=f"{upper_stage}_TIMEOUT",
                            stage=upper_stage,
                            retriable=True,
                            http_status=504,
                        )
                except Exception:
                    pass

                if self._api_gateway_base:
                    # API Gateway timeout — portal was slow, not a block.
                    # Rotate to next gateway endpoint without cooldown.
                    self._api_gateway_rotator._usage_count = self._api_gateway_rotator._rotate_every  # force rotation
                    self._api_gateway_base = None
                    self._logger.info(
                        "[PortalScraper] API Gateway timeout (slow portal) — rotating endpoint, no cooldown"
                    )
                elif self.session.proxies:
                    # HTTP proxy timeout — fixed IP, short cooldown is appropriate
                    self._proxy_rotator.mark_current_blocked()
                    self._logger.info(
                        "[PortalScraper] HTTP proxy timeout — marking blocked, rotating"
                    )

                self._apply_fallback_tiers()
            return PortalNetworkError(
                f"{message_prefix}: request timed out (portal slow)",
                code=f"{upper_stage}_TIMEOUT",
                stage=upper_stage,
                retriable=True,
                http_status=504,
            )

        if isinstance(exc, requests.ConnectionError):
            # Detect different types of connection failures for better user messaging
            error_msg = str(exc).lower()

            # Connection timeout: portal server not responding (offline/maintenance)
            if "timed out" in error_msg or "timeout" in error_msg:
                return PortalNetworkError(
                    f"{message_prefix}: college portal is not responding (connection timeout)",
                    code=f"{upper_stage}_PORTAL_DOWN",
                    stage=upper_stage,
                    retriable=True,
                    http_status=502,
                )

            # Connection refused: portal server offline or unreachable
            if "connection refused" in error_msg or "refused" in error_msg:
                return PortalNetworkError(
                    f"{message_prefix}: college portal refused connection (server offline)",
                    code=f"{upper_stage}_PORTAL_OFFLINE",
                    stage=upper_stage,
                    retriable=True,
                    http_status=502,
                )

            # Host unreachable: network routing issue
            if "host" in error_msg and ("unreachable" in error_msg or "not found" in error_msg):
                return PortalNetworkError(
                    f"{message_prefix}: college portal host unreachable (network issue)",
                    code=f"{upper_stage}_PORTAL_UNREACHABLE",
                    stage=upper_stage,
                    retriable=True,
                    http_status=502,
                )

            # Generic connection failure
            return PortalNetworkError(
                f"{message_prefix}: connection failed",
                code=f"{upper_stage}_CONNECTION_FAILED",
                stage=upper_stage,
                retriable=True,
                http_status=502,
            )

        if isinstance(exc, requests.HTTPError):
            status_code = int(getattr(getattr(exc, "response", None), "status_code", 0) or 0)
            is_retriable = status_code >= 500 or status_code == 0
            code_suffix = f"HTTP_{status_code}" if status_code else "HTTP_ERROR"

            if _proxy_could_not_reach_portal(getattr(exc, "response", None)):
                return PortalNetworkError(
                    f"{message_prefix}: college portal is not responding (the proxy could not connect)",
                    code=f"{upper_stage}_PORTAL_DOWN",
                    stage=upper_stage,
                    retriable=True,
                    http_status=502,
                )

            # 502 from Lambda during POST_LOGIN_NAVIGATION means a Lambda timeout
            # (Lambda returns 502 when it times out). Treat this as a timeout,
            # not a session issue — just rotate to next endpoint with no cooldown.
            _authenticated_stages = {
                "POST_LOGIN_NAVIGATION",
                "ATTENDANCE_FETCH",
                "ATTENDANCE_SWITCH_SEMESTER",
                "ATTENDANCE_SWITCH_PROGRAM",
                "HISTORY_FETCH",
                "MARKS_PAGE_FETCH",
                "FACULTY_FETCH",
                "COURSES_FETCH",
            }
            if status_code == 502 and upper_stage in _authenticated_stages:
                # Check if Lambda is the active tier
                try:
                    from services.lambda_rotator import lambda_rotator as _lr
                    snapshot = _lr.endpoint_snapshot()
                    active_endpoint = next(
                        (ep for ep in snapshot["endpoints"] if self.base_url.startswith(ep.rstrip("/"))),
                        None,
                    )
                    if active_endpoint:
                        _lr.force_rotate(active_endpoint)
                        self._logger.info(
                            "[PortalScraper] Lambda 502 (timeout) — rotating to next endpoint, no cooldown"
                        )
                        self._apply_fallback_tiers()
                        return PortalNetworkError(
                            f"{message_prefix}: Lambda timeout (portal slow)",
                            code=f"{upper_stage}_TIMEOUT",  # Mark as TIMEOUT not HTTP_502
                            stage=upper_stage,
                            retriable=True,
                            http_status=504,
                        )
                except Exception:
                    pass

            # 403 from the portal on authenticated pages means our VPS IP is blocked.
            # Rotate the proxy tier exactly like we do for timeouts so the next
            # request uses a different IP, and mark it as retriable.
            if status_code == 403 and upper_stage in _authenticated_stages:
                # HTTP 403 = portal explicitly rejected our IP — apply the full
                # long cooldown (is_session_issue=False) so that endpoint is
                # avoided for a meaningful period.
                is_retriable = True
                if self._worker_base:
                    self._rotator.mark_current_blocked()
                    self._worker_base = self._resolve_worker_base()
                    self._apply_fallback_tiers()
                else:
                    # Check if Lambda is the active tier
                    try:
                        from services.lambda_rotator import lambda_rotator as _lr
                        snapshot = _lr.endpoint_snapshot()
                        active_endpoint = next(
                            (ep for ep in snapshot["endpoints"] if self.base_url.startswith(ep.rstrip("/"))),
                            None,
                        )
                        if active_endpoint:
                            _lr.mark_blocked(active_endpoint, is_session_issue=False)
                            self._apply_fallback_tiers()
                            return PortalNetworkError(
                                f"{message_prefix}: college portal blocked the request (HTTP 403)",
                                code=f"{upper_stage}_PORTAL_BLOCKED",
                                stage=upper_stage,
                                retriable=True,
                                http_status=502,
                            )
                    except Exception:
                        pass

                    if self._api_gateway_base:
                        # Full long cooldown — 403 is a real IP block
                        self._api_gateway_rotator.mark_current_blocked(is_session_issue=False)
                        self._api_gateway_base = None
                    elif self.session.proxies:
                        self._proxy_rotator.mark_current_blocked()
                    self._apply_fallback_tiers()

                # Return PORTAL_BLOCKED code for better user messaging
                return PortalNetworkError(
                    f"{message_prefix}: college portal blocked the request (HTTP 403)",
                    code=f"{upper_stage}_PORTAL_BLOCKED",
                    stage=upper_stage,
                    retriable=True,
                    http_status=502,
                )

            return PortalNetworkError(
                f"{message_prefix}: upstream returned {status_code or 'an error'}",
                code=f"{upper_stage}_{code_suffix}",
                stage=upper_stage,
                retriable=is_retriable,
                # Always report portal IP-block errors as 502 to the client —
                # passing 403 through confuses the frontend error handler.
                http_status=502 if status_code == 403 else (status_code or 502),
            )

        return PortalNetworkError(
            f"{message_prefix}: {exc}",
            code=f"{upper_stage}_REQUEST_FAILED",
            stage=upper_stage,
            retriable=True,
            http_status=502,
        )

    def _resolve_worker_base(self) -> str | None:
        """Pick the current active worker URL and append the portal path suffix."""
        worker_url = self._rotator.get_worker_url()
        if not worker_url:
            return None
        portal_suffix = self.base_url.split("//", 1)[-1].split("/", 1)
        path_suffix = ("/" + portal_suffix[1].strip("/")) if len(portal_suffix) > 1 and portal_suffix[1] else ""
        return worker_url + path_suffix

    def _apply_fallback_tiers(self) -> None:
        """
        Apply the best available egress tier for portal requests.

        Priority order:
          Tier 0: Cloudflare Workers      — disabled (too slow, 10+ s navigation)
          Tier 1: AWS Lambda (intercept)  — runs full login flow in one invocation,
                                            guarantees IP consistency for ASP.NET
                                            session + captcha. Permanent free tier.
          Tier 2: AWS API Gateway/Fireprox — per-request IP rotation across regions.
                                             12-month free tier.
          Tier 3: HTTP Proxy pool         — datacenter proxies, round-robin rotation.
          Tier 4: Direct access           — last resort, no proxy.

        Call this after any change to _worker_base or after marking a tier blocked.
        """
        if self._worker_base:
            # Cloudflare Worker active — clear everything else
            self._api_gateway_base = None
            self.session.proxies.clear()
            return

        # ── Tier 1: AWS Lambda ──────────────────────────────────────────────
        try:
            from services.lambda_rotator import lambda_rotator
            if lambda_rotator.any_available():
                lambda_url = lambda_rotator.get_lambda_url()
                if lambda_url:
                    # Rebase base_url onto the Lambda endpoint so _build_url()
                    # routes all portal paths through Lambda.
                    self.base_url = lambda_url.rstrip("/") + "/sz"
                    self._api_gateway_base = None
                    self.session.proxies.clear()
                    # Keep stage prefix in sync if the session supports it
                    if hasattr(self.session, "set_stage_prefix"):
                        self.session.set_stage_prefix("/proxy")
                    self._logger.info("[PortalScraper] Tier 1 — AWS Lambda: %s", lambda_url)
                    return
        except Exception as exc:
            self._logger.warning("[PortalScraper] Lambda tier unavailable: %s", exc)

        # ── Tier 2: AWS API Gateway (Fireprox) ──────────────────────────────
        gateway_url = self._api_gateway_rotator.get_gateway_url()
        if gateway_url:
            self._api_gateway_base = gateway_url
            self.session.proxies.clear()
            if hasattr(self.session, "set_stage_prefix"):
                self.session.set_stage_prefix("/fireprox")
            self._logger.info("[PortalScraper] Tier 2 — AWS API Gateway: %s", gateway_url)
            return

        # ── Tier 3: HTTP Proxy pool ─────────────────────────────────────────
        self._api_gateway_base = None
        proxy_dict = self._proxy_rotator.get_proxy_dict()
        if proxy_dict:
            self.session.proxies.update(proxy_dict)
            if hasattr(self.session, "set_stage_prefix"):
                self.session.set_stage_prefix(None)
            self._logger.info("[PortalScraper] Tier 3 — HTTP proxy pool")
            return

        # ── Tier 4: Direct access ───────────────────────────────────────────
        self.session.proxies.clear()
        if hasattr(self.session, "set_stage_prefix"):
            self.session.set_stage_prefix(None)
        self._logger.warning("[PortalScraper] Tier 4 — direct portal access (no proxy available)")

    def _normalize_code(self, code: str) -> str:
        return "".join((code or "").upper().split())

    def _parse_int(self, value: str) -> int | None:
        match = re.search(r"\d+", value or "")
        if not match:
            return None
        return int(match.group(0))

    def _resolve_url(self, maybe_relative_path: str) -> str:
        return self._build_url(maybe_relative_path)

    def _build_url(self, path: str) -> str:
        # Priority order: Worker > API Gateway > Direct access
        # Workers and API Gateway already include the full base URL

        if self._worker_base:
            base = self._worker_base
        elif self._api_gateway_base:
            # API Gateway base is just the fireprox URL (no /sz yet)
            # Don't append /sz here - it will be added when joining with path
            base = self._api_gateway_base.rstrip("/")
        else:
            base = self.base_url

        # If path is already a full URL (from portal redirects etc.),
        # strip the origin and rebase appropriately
        if path.startswith("http://") or path.startswith("https://"):
            after_host = path.split("//", 1)[-1].split("/", 1)
            abs_path = ("/" + after_host[1]) if len(after_host) > 1 else "/"

            if self._worker_base:
                # Rebase absolute portal path onto worker root (strip /sz from worker_base)
                worker_root = self._worker_base.rsplit("/sz", 1)[0] if "/sz" in self._worker_base else self._worker_base
                return worker_root.rstrip("/") + abs_path

            if self._api_gateway_base:
                # If the absolute URL already belongs to the same API Gateway host,
                # return it unchanged — rebasing would double-prefix /fireprox/sz.
                api_gateway_host = self._api_gateway_base.split("//", 1)[-1].split("/")[0]
                path_host = path.split("//", 1)[-1].split("/")[0]
                if api_gateway_host == path_host:
                    return path
                # Different host (e.g. original portal IP) — rebase onto API Gateway root
                return self._api_gateway_base.rstrip("/") + abs_path

            return self.base_url.split("//")[0] + "//" + self.base_url.split("//")[1].split("/")[0] + abs_path

        # For relative paths
        # self.base_url = "http://111.93.16.209/sz"
        # path could be "Index.aspx" or "sz/Index.aspx"

        if self._api_gateway_base:
            # API Gateway: fireprox URL + /sz + path
            # Make sure we don't double up /sz
            path_normalized = path.lstrip("/")
            if not path_normalized.startswith("sz/"):
                # Path doesn't have sz/, add it
                path_normalized = "sz/" + path_normalized
            return self._api_gateway_base.rstrip("/") + "/" + path_normalized

        # Normal case (worker or direct)
        normalized_base = base.rstrip("/") + "/"
        normalized_path = path.lstrip("/")
        return urljoin(normalized_base, normalized_path)

    def _decode_response_if_needed(self, response_text: str) -> str:
        """
        Decode base64-encoded responses from Lambda/API Gateway.

        Lambda functions sometimes return base64-encoded HTML instead of raw HTML.
        This method detects base64-encoded responses and decodes them.

        Args:
            response_text: Raw response text (might be base64-encoded)

        Returns:
            Decoded HTML string
        """
        # Check if response looks like base64 (starts with base64 chars, no <)
        if not response_text:
            return response_text

        # If it starts with standard HTML markers, it's not encoded
        if response_text.lstrip().startswith(('<', '<!', '<html', '<HTML')):
            return response_text

        # Try to decode as base64
        try:
            decoded = base64.b64decode(response_text).decode('utf-8')
            # Verify the decoded content looks like HTML
            if decoded.lstrip().startswith(('<', '<!', '<html', '<HTML')):
                self._logger.debug('Decoded base64-encoded response (%d -> %d chars)',
                                 len(response_text), len(decoded))
                return decoded
            else:
                # Decoded but doesn't look like HTML, return original
                return response_text
        except Exception:
            # Not base64 or decode failed, return original
            return response_text


    # ═══════════════════════════════════════════════════════════════════════
    # Cookie Management Methods (for Lambda/Worker with database storage)
    # ═══════════════════════════════════════════════════════════════════════

    def _get_roll_number_from_cookies(self) -> str | None:
        """
        Extract roll number from session cookies.
        Used to identify which database session to load.

        Returns:
            Roll number if found in cookies, None otherwise
        """
        # Check common cookie names that contain roll number
        for cookie_name in ('Enrolno', 'UserID', 'CurrentSession'):
            for cookie in self.session.cookies:
                if cookie.name == cookie_name:
                    value = (cookie.value or "").strip().upper()
                    if value:
                        return value
        return None

    def _ensure_cookies_loaded(self) -> None:
        """
        Ensure cookies are loaded from database before making requests.
        Called automatically by fetch methods to reuse existing sessions.
        """
        if not self._cookie_manager:
            return  # No cookie management available

        # Check if we already have auth cookies in session
        if self._has_authenticated_session():
            return  # Already have valid cookies

        # Extract roll number from any existing cookies
        roll_number = self._get_roll_number_from_cookies()
        if not roll_number:
            self._logger.debug("[PortalScraper] No roll number in cookies, cannot load from DB")
            return

        # Try to load cookies from database
        loaded = self._load_cookies_from_db(roll_number)
        if loaded:
            self._logger.info(f"[PortalScraper] Loaded cookies from DB for {roll_number}")

    def _save_cookies_to_db(self, roll_number: str) -> None:
        """
        Save current session cookies to database.
        Used after login to persist cookies for future requests.

        Args:
            roll_number: Student roll number (primary key)
        """
        if not self._cookie_manager:
            self._logger.debug("[PortalScraper] Cookie manager not available, skipping save")
            return

        # Extract cookies from session
        cookies = {cookie.name: cookie.value for cookie in self.session.cookies}

        if not cookies:
            self._logger.warning(f"[PortalScraper] No cookies to save for {roll_number}")
            return

        try:
            self._cookie_manager.save_cookies(roll_number, cookies)
            self._logger.info(f"[PortalScraper] Saved {len(cookies)} cookies for {roll_number}")
        except Exception as e:
            self._logger.error(f"[PortalScraper] Failed to save cookies: {e}")

    def _load_cookies_from_db(self, roll_number: str) -> bool:
        """
        Load cookies from database and apply to session.
        Used before making requests to reuse existing portal session.

        Args:
            roll_number: Student roll number

        Returns:
            True if cookies were loaded, False if not found/expired
        """
        if not self._cookie_manager:
            self._logger.debug("[PortalScraper] Cookie manager not available, skipping load")
            return False

        try:
            cookies = self._cookie_manager.load_cookies(roll_number)

            if not cookies:
                self._logger.debug(f"[PortalScraper] No cookies found for {roll_number}")
                return False

            # Apply cookies to session
            for name, value in cookies.items():
                self.session.cookies.set(name, value)

            self._logger.info(f"[PortalScraper] Loaded {len(cookies)} cookies for {roll_number}")
            return True

        except Exception as e:
            self._logger.error(f"[PortalScraper] Failed to load cookies: {e}")
            return False

    def _delete_cookies_from_db(self, roll_number: str) -> None:
        """
        Delete stored cookies from database.
        Used on logout or when session is invalid.

        Args:
            roll_number: Student roll number
        """
        if not self._cookie_manager:
            return

        try:
            self._cookie_manager.delete_session(roll_number)
            self._logger.info(f"[PortalScraper] Deleted cookies for {roll_number}")
        except Exception as e:
            self._logger.error(f"[PortalScraper] Failed to delete cookies: {e}")
