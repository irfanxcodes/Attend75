"""Safe, browserless authentication for the DHONDI student portal."""

from __future__ import annotations

import html
import re
from dataclasses import dataclass
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup

from colleges.cmr.crypto import DhondiPayloadError, decode_response_body, encode_request_payload
from colleges.contracts import PortalAuthenticationError, PortalNetworkError


_REDIRECT_STATUSES = {301, 302, 303, 307, 308}
_TOKEN_PATTERN = re.compile(
    r"\b(?P<function>[A-Za-z_$][\w$]*)\s*\(\s*['\"](?P<token>[^'\"]+)['\"]\s*\)"
)
_SCRIPT_REDIRECT_PATTERN = re.compile(
    r"window\.location\.href\s*=\s*['\"](?P<url>[^'\"]+)['\"]",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class DhondiAuthenticationResult:
    app_base_url: str
    landing_html: str


def extract_action_token(page_html: str, function_name: str) -> str | None:
    for match in _TOKEN_PATTERN.finditer(html.unescape(page_html or "")):
        if match.group("function") == function_name:
            return match.group("token")
    return None


class DhondiAuthenticator:
    def __init__(
        self,
        session: requests.Session,
        *,
        entry_url: str,
        app_base_url: str,
        timeout: float | tuple[float, float],
    ) -> None:
        self.session = session
        self.entry_url = self._origin(entry_url)
        self.app_base_url = self._origin(app_base_url)
        self.timeout = timeout
        self._entry_host = urlparse(self.entry_url).hostname or ""
        self._app_host = urlparse(self.app_base_url).hostname or ""
        if not self._entry_host or not self._app_host:
            raise ValueError("DHONDI portal URLs must include valid hosts")

    @staticmethod
    def _origin(url: str) -> str:
        parsed = urlparse(str(url or "").strip())
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("DHONDI portal URLs must be credential-free HTTPS URLs")
        return f"https://{parsed.netloc}/"

    @staticmethod
    def _token(page_html: str, function_name: str) -> str | None:
        return extract_action_token(page_html, function_name)

    @staticmethod
    def _script_redirect(response_text: str) -> str | None:
        match = _SCRIPT_REDIRECT_PATTERN.search(response_text or "")
        return html.unescape(match.group("url")) if match else None

    def _validate_url(self, url: str, *, allowed_hosts: set[str]) -> str:
        parsed = urlparse(str(url or "").strip())
        if (
            parsed.scheme != "https"
            or not parsed.hostname
            or parsed.hostname not in allowed_hosts
            or parsed.username
            or parsed.password
        ):
            raise PortalNetworkError(
                "DHONDI returned an unsafe authentication redirect",
                code="CMR_UNSAFE_REDIRECT",
                stage="CMR_LOGIN_REDIRECT",
                retriable=False,
            )
        return parsed.geturl()

    @staticmethod
    def _raise_for_status(response: requests.Response, *, stage: str) -> None:
        try:
            response.raise_for_status()
        except requests.RequestException as exc:
            raise PortalNetworkError(
                "DHONDI authentication request failed",
                code="CMR_PORTAL_HTTP_ERROR",
                stage=stage,
                retriable=True,
                http_status=getattr(response, "status_code", None),
            ) from exc

    def _safe_get(self, url: str, *, allowed_hosts: set[str], stage: str) -> requests.Response:
        current = self._validate_url(url, allowed_hosts=allowed_hosts)
        for _ in range(6):
            try:
                response = self.session.get(
                    current,
                    timeout=self.timeout,
                    allow_redirects=False,
                )
            except requests.RequestException as exc:
                raise PortalNetworkError(
                    "Unable to reach DHONDI during authentication",
                    code="CMR_PORTAL_UNREACHABLE",
                    stage=stage,
                    retriable=True,
                ) from exc
            self._raise_for_status(response, stage=stage)
            if response.status_code not in _REDIRECT_STATUSES:
                return response
            location = response.headers.get("Location")
            if not location:
                raise PortalNetworkError(
                    "DHONDI returned a redirect without a destination",
                    code="CMR_LOGIN_BAD_RESPONSE",
                    stage=stage,
                    retriable=False,
                )
            current = self._validate_url(
                urljoin(getattr(response, "url", current) or current, location),
                allowed_hosts=allowed_hosts,
            )
        raise PortalNetworkError(
            "DHONDI authentication redirected too many times",
            code="CMR_LOGIN_REDIRECT_LOOP",
            stage=stage,
            retriable=False,
        )

    def _post_helper(
        self,
        base_url: str,
        operation: str,
        fields: dict[str, str],
        token: str,
        *,
        content_type: str,
        stage: str,
    ) -> requests.Response:
        try:
            response = self.session.post(
                urljoin(base_url, f"helper.php?a={operation}"),
                data=encode_request_payload(fields),
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": content_type,
                },
                timeout=self.timeout,
                allow_redirects=False,
            )
        except requests.RequestException as exc:
            raise PortalNetworkError(
                "Unable to reach DHONDI during authentication",
                code="CMR_PORTAL_UNREACHABLE",
                stage=stage,
                retriable=True,
            ) from exc
        self._raise_for_status(response, stage=stage)
        return response

    @staticmethod
    def _login_fields(page_html: str) -> dict[str, str]:
        soup = BeautifulSoup(page_html or "", "html.parser")
        form = soup.find("form", id="loginForm")
        if form is None:
            raise PortalNetworkError(
                "DHONDI password form was not found",
                code="CMR_LOGIN_BAD_RESPONSE",
                stage="CMR_PASSWORD_FORM",
                retriable=False,
            )

        fields: dict[str, str] = {}
        for element in form.find_all(["input", "select", "textarea"]):
            name = str(element.get("name") or "").strip()
            if not name or element.has_attr("disabled"):
                continue
            input_type = str(element.get("type") or "").lower()
            if input_type in {"button", "file", "image", "reset", "submit"}:
                continue
            if input_type in {"checkbox", "radio"} and not element.has_attr("checked"):
                continue
            if element.name == "select":
                selected = element.find("option", selected=True) or element.find("option")
                fields[name] = str(selected.get("value") or "") if selected else ""
            else:
                fields[name] = str(element.get("value") or "")
        return fields

    @staticmethod
    def _looks_authenticated(page_html: str) -> bool:
        soup = BeautifulSoup(page_html or "", "html.parser")
        title = soup.title.get_text(" ", strip=True).lower() if soup.title else ""
        return (
            "student dashboard" in title
            or soup.find(class_="leftSideBarContainer") is not None
        ) and soup.find("form", id="loginForm") is None

    def authenticate(self, mobile: str, password: str) -> DhondiAuthenticationResult:
        entry = self._safe_get(
            self.entry_url,
            allowed_hosts={self._entry_host},
            stage="CMR_ENTRY_PAGE",
        )
        entry_token = self._token(entry.text, "login")
        if not entry_token:
            raise PortalNetworkError(
                "DHONDI login token was not found",
                code="CMR_LOGIN_BAD_RESPONSE",
                stage="CMR_ENTRY_PAGE",
                retriable=False,
            )

        first = self._post_helper(
            self.entry_url,
            "institutionUserLogin",
            {"uri": "/", "mobile": mobile, "gamaOne": "institutionUserLogin"},
            entry_token,
            content_type="application/json",
            stage="CMR_MOBILE_LOGIN",
        )
        try:
            first_text = decode_response_body(first.text)
        except DhondiPayloadError as exc:
            raise PortalNetworkError(
                "DHONDI mobile-login response could not be decoded",
                code="CMR_LOGIN_BAD_RESPONSE",
                stage="CMR_MOBILE_LOGIN",
                retriable=False,
            ) from exc
        handoff_url = self._script_redirect(first_text)
        if not handoff_url:
            raise PortalAuthenticationError(
                "DHONDI did not accept the registered mobile number",
                code="INVALID_USERNAME",
            )

        password_page = self._safe_get(
            handoff_url,
            allowed_hosts={self._app_host},
            stage="CMR_PASSWORD_FORM",
        )
        password_token = self._token(password_page.text, "loginRedirect")
        if not password_token:
            raise PortalNetworkError(
                "DHONDI password token was not found",
                code="CMR_LOGIN_BAD_RESPONSE",
                stage="CMR_PASSWORD_FORM",
                retriable=False,
            )
        fields = self._login_fields(password_page.text)
        fields["password"] = password
        fields["gamaOne"] = "loginRedirect"

        second = self._post_helper(
            self.app_base_url,
            "loginRedirect",
            fields,
            password_token,
            content_type="application/x-www-form-urlencoded",
            stage="CMR_PASSWORD_LOGIN",
        )
        try:
            second_text = decode_response_body(second.text)
        except DhondiPayloadError as exc:
            raise PortalNetworkError(
                "DHONDI password response could not be decoded",
                code="CMR_LOGIN_BAD_RESPONSE",
                stage="CMR_PASSWORD_LOGIN",
                retriable=False,
            ) from exc
        landing_url = self._script_redirect(second_text)
        if not landing_url:
            raise PortalAuthenticationError(
                "DHONDI rejected the portal password",
                code="INCORRECT_PASSWORD",
            )

        landing = self._safe_get(
            landing_url,
            allowed_hosts={self._app_host},
            stage="CMR_DASHBOARD",
        )
        if not self._looks_authenticated(landing.text):
            raise PortalAuthenticationError(
                "DHONDI session was not authenticated",
                code="LOGIN_FAILED",
            )

        return DhondiAuthenticationResult(
            app_base_url=self.app_base_url,
            landing_html=landing.text,
        )
