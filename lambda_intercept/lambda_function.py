"""AWS Lambda portal proxy and authenticated login intercept."""

from __future__ import annotations

import base64
import hmac
import json
import logging
import os
import re
from html.parser import HTMLParser
from http.cookies import SimpleCookie
from typing import Any, Iterable
from urllib.parse import urlencode

import urllib3

CONTRACT_VERSION = 1
PORTAL_HOST = os.environ.get("PORTAL_HOST", "111.93.16.209")
PORTAL_BASE_URL = os.environ.get("PORTAL_BASE_URL", f"http://{PORTAL_HOST}").rstrip("/")
LOGIN_PATH = "/sz/login.aspx"
CAPTCHA_PATH = "/sz/captchimage.ashx"
INTERCEPT_PATH = "/intercept/v1/login"

logger = logging.getLogger(__name__)
http = urllib3.PoolManager(
    timeout=urllib3.Timeout(connect=10.0, read=90.0),
    retries=False,
)
_ocr_model: Any | None = None


class _HiddenInputParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.fields: dict[str, str] = {}

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() != "input":
            return
        attributes = {key.lower(): value for key, value in attrs}
        if (attributes.get("type") or "").lower() != "hidden":
            return
        name = attributes.get("name")
        if name:
            self.fields[name] = attributes.get("value") or ""


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    """Route health checks, login intercepts, and ordinary proxy requests."""
    del context
    try:
        method = _event_method(event)
        path = _event_path(event)

        if method == "GET" and path == "/health":
            return _json_response(200, {"status": "ok", "contract_version": CONTRACT_VERSION})

        if method == "POST" and (path == INTERCEPT_PATH or path.endswith(INTERCEPT_PATH)):
            return _handle_intercept(event)

        return _handle_proxy(event)
    except Exception:
        # Never serialize or log raw exceptions. They can contain request details.
        logger.error("Lambda request failed")
        return _coded_response(500, "INTERNAL_ERROR", "The request could not be completed")


def _handle_intercept(event: dict[str, Any]) -> dict[str, Any]:
    server_secret = os.environ.get("LAMBDA_INTERCEPT_SECRET", "")
    if not server_secret:
        logger.error("Login intercept is not configured")
        return _coded_response(503, "INTERNAL_ERROR", "Login service is unavailable")

    headers = _normalized_headers(event.get("headers"))
    client_secret = headers.get("x-intercept-key", "")
    if not client_secret or not hmac.compare_digest(client_secret, server_secret):
        logger.warning("Login intercept authorization failed")
        return _coded_response(403, "LOGIN_FAILED", "Forbidden")

    try:
        raw_body = _event_body(event)
        payload = json.loads(raw_body)
    except (TypeError, ValueError, UnicodeError):
        return _coded_response(400, "LOGIN_FAILED", "A valid JSON body is required")

    if not isinstance(payload, dict):
        return _coded_response(400, "LOGIN_FAILED", "A valid JSON body is required")

    roll_number = payload.get("roll_number")
    password = payload.get("password")
    if not isinstance(roll_number, str) or not roll_number.strip():
        return _coded_response(400, "LOGIN_FAILED", "roll_number is required")
    if not isinstance(password, str) or not password:
        return _coded_response(400, "LOGIN_FAILED", "password is required")

    try:
        return _perform_login(roll_number.strip().upper(), password, headers)
    except Exception:
        logger.error("Portal login flow failed")
        return _coded_response(500, "INTERNAL_ERROR", "Login could not be completed")


def _perform_login(
    roll_number: str,
    password: str,
    client_headers: dict[str, str],
) -> dict[str, Any]:
    cookies: dict[str, str] = {}
    login_url = f"{PORTAL_BASE_URL}{LOGIN_PATH}"

    login_page = http.request(
        "GET",
        login_url,
        headers=_portal_headers(client_headers, LOGIN_PATH),
        redirect=False,
    )
    _update_cookies(cookies, login_page.headers)
    if login_page.status != 200:
        return _portal_status_failure(login_page.status)

    fields = _extract_hidden_fields(_decode(login_page.data))
    if "__VIEWSTATE" not in fields:
        return _coded_response(200, "LOGIN_FAILED", "Portal login form was unavailable")

    captcha_headers = _portal_headers(client_headers, CAPTCHA_PATH)
    _attach_cookies(captcha_headers, cookies)
    captcha_response = http.request(
        "GET",
        f"{PORTAL_BASE_URL}{CAPTCHA_PATH}",
        headers=captcha_headers,
        redirect=False,
    )
    _update_cookies(cookies, captcha_response.headers)
    if captcha_response.status != 200 or not captcha_response.data:
        return _coded_response(200, "CAPTCHA_FAILED", "Captcha could not be processed")

    captcha_text = _solve_captcha(captcha_response.data)
    if not captcha_text:
        return _coded_response(200, "CAPTCHA_FAILED", "Captcha could not be processed")

    form = {
        **fields,
        "txtLogin": roll_number,
        "txtPassword": _normalize_password(password),
        "txtCaptcha": captcha_text,
        "bl": "Student",
        "btnSubmit": "Submit",
    }
    post_headers = _portal_headers(client_headers, LOGIN_PATH, is_post=True)
    _attach_cookies(post_headers, cookies)
    login_response = http.request(
        "POST",
        login_url,
        headers=post_headers,
        body=urlencode(form),
        redirect=False,
    )
    _update_cookies(cookies, login_response.headers)
    return _classify_login_response(login_response, cookies)


def _normalize_password(password: str) -> str:
    """Match the portal's maxlength=10 browser field behavior."""
    return (password or "")[:10]


def _get_ocr_model() -> Any:
    """Initialize OCR once per warm Lambda execution environment."""
    global _ocr_model
    if _ocr_model is None:
        import ddddocr

        try:
            _ocr_model = ddddocr.DdddOcr(show_ad=False)
        except TypeError:
            # ddddocr 1.0.6 is the compact Lambda-compatible build and does not
            # expose the newer show_ad argument.
            _ocr_model = ddddocr.DdddOcr()
    return _ocr_model


def _solve_captcha(image: bytes) -> str | None:
    try:
        solution = _get_ocr_model().classification(image)
    except Exception:
        logger.warning("Captcha OCR failed")
        return None

    normalized = re.sub(r"[^A-Za-z0-9]", "", str(solution)).upper()
    if len(normalized) != 5:
        return None
    return normalized


def _classify_login_response(response: Any, cookies: dict[str, str]) -> dict[str, Any]:
    status = int(response.status)
    location = str(response.headers.get("Location", ""))
    html = _decode(response.data)
    text = html.casefold()

    if status in (301, 302, 303, 307, 308) and "index.aspx" in location.casefold():
        return _coded_response(200, "LOGIN_SUCCESS", "Login successful", success=True, cookies=cookies)
    if "index.aspx" in text or re.search(r"\bwelcome\b", text):
        return _coded_response(200, "LOGIN_SUCCESS", "Login successful", success=True, cookies=cookies)

    if _contains_any(text, ("session has expired", "session expired", "invalid session")):
        return _coded_response(200, "SESSION_EXPIRED", "The portal session expired")
    if _contains_any(
        text,
        (
            "invalid roll number",
            "invalid username",
            "invalid login id",
            "username does not exist",
            "invalid user",
            "user not found",
            "invalid enrol",
        ),
    ):
        return _coded_response(200, "INVALID_USERNAME", "The portal rejected the username")
    if _contains_any(
        text,
        ("incorrect password", "invalid password", "wrong password", "password mismatch"),
    ):
        return _coded_response(200, "INCORRECT_PASSWORD", "The portal rejected the password")
    if _contains_any(
        text,
        ("incorrect captcha", "invalid captcha", "incorrect security code", "invalid security code"),
    ):
        return _coded_response(200, "CAPTCHA_FAILED", "Captcha verification failed")
    if status in (401, 403, 429) or _contains_any(
        text,
        ("unauthorized user", "unathorized user", "access denied", "request blocked"),
    ):
        return _coded_response(200, "PORTAL_BLOCKED", "The portal blocked the login request")
    return _coded_response(200, "LOGIN_FAILED", "Login failed")


def _portal_status_failure(status: int) -> dict[str, Any]:
    if int(status) in (401, 403, 429):
        return _coded_response(200, "PORTAL_BLOCKED", "The portal blocked the login request")
    return _coded_response(200, "LOGIN_FAILED", "Portal login page was unavailable")


def _contains_any(text: str, phrases: Iterable[str]) -> bool:
    return any(phrase in text for phrase in phrases)


def _extract_hidden_fields(html: str) -> dict[str, str]:
    parser = _HiddenInputParser()
    parser.feed(html)
    return parser.fields


def _set_cookie_values(headers: Any) -> list[str]:
    """Return each Set-Cookie field without joining comma-containing values."""
    for method_name in ("getlist", "get_all"):
        method = getattr(headers, method_name, None)
        if callable(method):
            values = method("Set-Cookie")
            if values:
                return [str(value) for value in values]

    values = [str(value) for name, value in headers.items() if str(name).lower() == "set-cookie"]
    if values:
        return values
    value = headers.get("Set-Cookie")
    return [str(value)] if value else []


def _update_cookies(cookies: dict[str, str], headers: Any) -> None:
    for raw_cookie in _set_cookie_values(headers):
        parsed = SimpleCookie()
        try:
            parsed.load(raw_cookie)
        except Exception:
            continue
        for name, morsel in parsed.items():
            cookies[name] = morsel.value


def _attach_cookies(headers: dict[str, str], cookies: dict[str, str]) -> None:
    if cookies:
        headers["Cookie"] = "; ".join(f"{name}={value}" for name, value in cookies.items())


def _portal_headers(
    client_headers: dict[str, str],
    path: str,
    *,
    is_post: bool = False,
) -> dict[str, str]:
    headers = {
        "Host": PORTAL_HOST,
        "User-Agent": client_headers.get(
            "user-agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        ),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/*,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Referer": f"{PORTAL_BASE_URL}{LOGIN_PATH}",
    }
    if is_post:
        headers["Content-Type"] = "application/x-www-form-urlencoded"
        headers["Origin"] = PORTAL_BASE_URL
    return headers


def _handle_proxy(event: dict[str, Any]) -> dict[str, Any]:
    method = _event_method(event)
    path = _event_path(event)
    query = event.get("queryStringParameters") or {}
    target = f"{PORTAL_BASE_URL}{path}"
    if query:
        target = f"{target}?{urlencode(query)}"

    client_headers = _normalized_headers(event.get("headers"))
    request_headers = _portal_headers(client_headers, path, is_post=method in ("POST", "PUT", "PATCH"))
    if client_headers.get("cookie"):
        request_headers["Cookie"] = client_headers["cookie"]

    request_body: str | bytes | None = None
    if method not in ("GET", "HEAD"):
        request_body = _event_body(event, decode_text=False)

    response = http.request(
        method,
        target,
        headers=request_headers,
        body=request_body,
        redirect=False,
    )
    content_type = str(response.headers.get("Content-Type", "application/octet-stream"))
    binary = content_type.lower().startswith("image/") or "application/octet-stream" in content_type.lower()
    if binary:
        body = base64.b64encode(response.data).decode("ascii")
    else:
        try:
            body = response.data.decode("utf-8")
        except UnicodeDecodeError:
            body = base64.b64encode(response.data).decode("ascii")
            binary = True

    result: dict[str, Any] = {
        "statusCode": int(response.status),
        "headers": {"Content-Type": content_type},
        "body": body,
        "isBase64Encoded": binary,
    }
    set_cookies = _set_cookie_values(response.headers)
    if set_cookies:
        result["multiValueHeaders"] = {"Set-Cookie": set_cookies}
    return result


def _event_method(event: dict[str, Any]) -> str:
    method = event.get("httpMethod")
    if not method:
        method = ((event.get("requestContext") or {}).get("http") or {}).get("method")
    return str(method or "GET").upper()


def _event_path(event: dict[str, Any]) -> str:
    return str(event.get("path") or event.get("rawPath") or "/")


def _event_body(event: dict[str, Any], *, decode_text: bool = True) -> str | bytes:
    body = event.get("body")
    if body is None:
        return "" if decode_text else b""
    if event.get("isBase64Encoded"):
        decoded = base64.b64decode(body, validate=True)
        return decoded.decode("utf-8") if decode_text else decoded
    return str(body) if decode_text else str(body).encode("utf-8")


def _normalized_headers(headers: Any) -> dict[str, str]:
    if not isinstance(headers, dict):
        return {}
    return {str(name).lower(): str(value) for name, value in headers.items() if value is not None}


def _decode(data: bytes) -> str:
    return data.decode("utf-8", errors="replace")


def _coded_response(
    status: int,
    code: str,
    message: str,
    *,
    success: bool = False,
    cookies: dict[str, str] | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "success": success,
        "code": code,
        "message": message,
        "contract_version": CONTRACT_VERSION,
    }
    if success:
        payload["cookies"] = dict(cookies or {})
    return _json_response(status, payload)


def _json_response(status: int, payload: dict[str, Any]) -> dict[str, Any]:
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(payload, separators=(",", ":")),
        "isBase64Encoded": False,
    }
