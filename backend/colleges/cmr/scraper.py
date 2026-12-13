"""CMR Engineering College adapter for the DHONDI portal."""

from __future__ import annotations

import copy
import logging
import os
import re
import time
from datetime import date as date_type
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

from colleges.cmr.authentication import DhondiAuthenticator, extract_action_token
from colleges.cmr.config import DEFINITION
from colleges.cmr.crypto import DhondiPayloadError, decode_response_body, encode_request_payload
from colleges.cmr.parsers.attendance import ParsedProfile, parse_attendance, parse_cumulative, parse_profile
from colleges.cmr.parsers.calendar import parse_calendar
from colleges.cmr.parsers.exams import parse_exam_list, parse_mid_exam_detail
from colleges.cmr.parsers.feed import (
    parse_feed,
    parse_feed_document_tokens,
    parse_feed_document_url,
)
from colleges.contracts import (
    PortalAuthenticationError,
    PortalFeatureNotSupportedError,
    PortalNetworkError,
)


_MOBILE_PATTERN = re.compile(r"^\+?\d{10,13}$")


class CmrPortalScraper:
    college_id = DEFINITION.college_id

    def __init__(
        self,
        session: requests.Session | None = None,
        base_url: str | None = None,
        db_session=None,
    ) -> None:
        self.on_authenticated = None
        self.session = session or requests.Session()
        self.session.headers.update(
            {
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
                ),
                "Accept-Language": "en-US,en;q=0.9",
            }
        )
        self.entry_url = (
            base_url
            or os.getenv("CMR_PORTAL_ENTRY_URL", "https://dhondi.cmrec.ac.in/")
        )
        self.app_base_url = os.getenv("CMR_PORTAL_APP_URL", "https://app.dhondi.ai/")
        connect_timeout = max(float(os.getenv("CMR_PORTAL_CONNECT_TIMEOUT_SECONDS", "10")), 1.0)
        read_timeout = max(float(os.getenv("CMR_PORTAL_REQUEST_TIMEOUT_SECONDS", "30")), 1.0)
        self.request_timeout = (connect_timeout, read_timeout)
        self._cache_ttl_seconds = max(float(os.getenv("CMR_ATTENDANCE_CACHE_TTL_SECONDS", "20")), 0.0)
        self._marks_cache_ttl_seconds = max(float(os.getenv("CMR_MARKS_CACHE_TTL_SECONDS", "45")), 0.0)
        self._calendar_cache_ttl_seconds = max(float(os.getenv("CMR_CALENDAR_CACHE_TTL_SECONDS", "600")), 0.0)
        self._feed_cache_ttl_seconds = max(float(os.getenv("CMR_FEED_CACHE_TTL_SECONDS", "300")), 0.0)
        self._attendance_cache: dict[str, tuple[float, dict]] = {}
        self._marks_cache: dict[str, tuple[float, dict]] = {}
        self._calendar_cache: dict[str, tuple[float, dict]] = {}
        self._feed_cache: dict[str, tuple[float, dict]] = {}
        self._feed_document_tokens: dict[str, str] = {}
        self._feed_document_urls: dict[str, str] = {}
        self._profile_html: str | None = None
        self._profile_fetched_at = 0.0
        self._known_semesters: list[dict[str, str]] = []
        self._selected_semester: str | None = None
        self._authenticated = False
        self._logger = logging.getLogger(__name__)
        # Accepted for the shared constructor contract. CMR session persistence
        # will be added only with the multi-college credential migration.
        self._db_session = db_session
        self._authenticator = DhondiAuthenticator(
            self.session,
            entry_url=self.entry_url,
            app_base_url=self.app_base_url,
            timeout=self.request_timeout,
        )

    def _notify_authenticated(self) -> None:
        callback = self.on_authenticated
        if callback is None:
            return
        try:
            callback()
        except Exception:
            self._logger.warning("CMR authenticated callback failed", exc_info=True)

    @staticmethod
    def _looks_like_login_page(page_html: str) -> bool:
        soup = BeautifulSoup(page_html or "", "html.parser")
        return soup.find("form", id="loginForm") is not None and soup.find(
            "input", attrs={"name": "password"}
        ) is not None

    @staticmethod
    def _copy_payload(payload: dict) -> dict:
        return copy.deepcopy(payload)

    def _read_cache(
        self,
        cache: dict[str, tuple[float, dict]],
        key: str,
        ttl_seconds: float,
    ) -> dict | None:
        cached = cache.get(key)
        if cached is None:
            return None
        created_at, payload = cached
        if ttl_seconds <= 0 or time.monotonic() - created_at > ttl_seconds:
            cache.pop(key, None)
            return None
        return self._copy_payload(payload)

    def _write_cache(
        self,
        cache: dict[str, tuple[float, dict]],
        key: str,
        payload: dict,
    ) -> None:
        cache[key] = (time.monotonic(), self._copy_payload(payload))

    def _ensure_authenticated(self) -> None:
        if not self._authenticated:
            raise PortalAuthenticationError(
                "CMR portal session is not authenticated",
                code="SESSION_EXPIRED",
            )

    def _get_profile_html(self, *, force_refresh: bool = False) -> str:
        self._ensure_authenticated()
        if (
            not force_refresh
            and self._profile_html is not None
            and self._cache_ttl_seconds > 0
            and time.monotonic() - self._profile_fetched_at <= self._cache_ttl_seconds
        ):
            return self._profile_html

        try:
            response = self.session.get(
                urljoin(self.app_base_url, "profile"),
                timeout=self.request_timeout,
                allow_redirects=False,
            )
        except requests.RequestException as exc:
            raise PortalNetworkError(
                "Unable to fetch CMR profile",
                code="CMR_PROFILE_UNREACHABLE",
                stage="CMR_PROFILE_FETCH",
                retriable=True,
            ) from exc
        if response.status_code in {301, 302, 303, 307, 308}:
            raise PortalAuthenticationError(
                "CMR portal session expired while loading profile",
                code="SESSION_EXPIRED",
            )
        try:
            response.raise_for_status()
        except requests.RequestException as exc:
            raise PortalNetworkError(
                "CMR profile request failed",
                code="CMR_PROFILE_HTTP_ERROR",
                stage="CMR_PROFILE_FETCH",
                retriable=True,
                http_status=response.status_code,
            ) from exc
        if self._looks_like_login_page(response.text):
            raise PortalAuthenticationError(
                "CMR portal returned the login page while loading profile",
                code="SESSION_EXPIRED",
            )
        self._profile_html = response.text
        self._profile_fetched_at = time.monotonic()
        return response.text

    def _get_app_html(
        self,
        path: str,
        *,
        stage: str,
        feature_label: str = "exam data",
        error_prefix: str = "CMR_EXAMS",
    ) -> str:
        self._ensure_authenticated()
        try:
            response = self.session.get(
                urljoin(self.app_base_url, path.lstrip("/")),
                timeout=self.request_timeout,
                allow_redirects=False,
            )
        except requests.RequestException as exc:
            raise PortalNetworkError(
                f"Unable to fetch CMR {feature_label}",
                code=f"{error_prefix}_UNREACHABLE",
                stage=stage,
                retriable=True,
            ) from exc
        if response.status_code in {301, 302, 303, 307, 308}:
            raise PortalAuthenticationError(
                f"CMR portal session expired while loading {feature_label}",
                code="SESSION_EXPIRED",
            )
        try:
            response.raise_for_status()
        except requests.RequestException as exc:
            raise PortalNetworkError(
                f"CMR {feature_label} request failed",
                code=f"{error_prefix}_HTTP_ERROR",
                stage=stage,
                retriable=True,
                http_status=response.status_code,
            ) from exc
        if self._looks_like_login_page(response.text):
            raise PortalAuthenticationError(
                f"CMR portal returned the login page while loading {feature_label}",
                code="SESSION_EXPIRED",
            )
        return response.text

    def _profile_payload(
        self,
        parsed: ParsedProfile,
        *,
        selected_semester: str | None = None,
    ) -> dict:
        semesters = parsed.semesters or list(self._known_semesters)
        if semesters:
            self._known_semesters = list(semesters)
        resolved_semester = selected_semester or parsed.selected_semester or self._selected_semester
        if resolved_semester:
            self._selected_semester = resolved_semester
        return {
            "attendance": list(parsed.attendance),
            "semesters": list(semesters),
            "selected_semester": resolved_semester,
            "programs": [],
            "selected_program": None,
            "cumulative_attendance": dict(parsed.cumulative),
            "college_id": self.college_id,
            "capabilities": DEFINITION.capabilities.as_dict(),
        }

    def login(self, roll_number: str, password: str) -> dict:
        mobile = str(roll_number or "").strip()
        if not _MOBILE_PATTERN.fullmatch(mobile):
            raise PortalAuthenticationError(
                "CMR login requires a registered mobile number",
                code="INVALID_USERNAME",
            )
        if not str(password or ""):
            raise PortalAuthenticationError("CMR portal password is required", code="INCORRECT_PASSWORD")

        result = self._authenticator.authenticate(mobile, password)
        self.app_base_url = result.app_base_url
        self._authenticated = True
        self._profile_html = None
        self._attendance_cache.clear()
        self._marks_cache.clear()
        self._calendar_cache.clear()
        self._feed_cache.clear()
        self._feed_document_tokens.clear()
        self._feed_document_urls.clear()
        self._notify_authenticated()

        profile_html = self._get_profile_html(force_refresh=True)
        parsed = parse_profile(profile_html)
        payload = self._profile_payload(parsed)
        payload.update(
            {
                "student_name": parsed.student_name or "Student",
                "student_roll_number": parsed.roll_number,
                "student_photo_url": None,
                "program_sn": parsed.section,
                "program_full": parsed.program,
                "current_term": parsed.current_term,
                "section": parsed.section,
            }
        )
        cache_key = parsed.selected_semester or "default"
        self._write_cache(self._attendance_cache, cache_key, payload)
        return payload

    def _post_semester_operation(
        self,
        profile_html: str,
        semester_id: str,
        *,
        operation: str,
        feature: str,
    ) -> str:
        feature_code = feature.upper()
        stage = f"CMR_{feature_code}_SWITCH"
        token = extract_action_token(profile_html, operation)
        if not token:
            raise PortalNetworkError(
                f"CMR {feature} token was not found",
                code=f"CMR_{feature_code}_BAD_RESPONSE",
                stage=stage,
                retriable=False,
            )
        try:
            response = self.session.post(
                urljoin(self.app_base_url, f"helper.php?a={operation}"),
                data=encode_request_payload(
                    {"batchYearTerm": semester_id, "gamaOne": operation}
                ),
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                timeout=self.request_timeout,
                allow_redirects=False,
            )
        except requests.RequestException as exc:
            raise PortalNetworkError(
                f"Unable to fetch CMR {feature}",
                code=f"CMR_{feature_code}_UNREACHABLE",
                stage=stage,
                retriable=True,
            ) from exc
        if response.status_code in {301, 302, 303, 307, 308}:
            raise PortalAuthenticationError(
                f"CMR portal session expired while loading {feature}",
                code="SESSION_EXPIRED",
            )
        try:
            response.raise_for_status()
            response_html = decode_response_body(response.text)
        except requests.RequestException as exc:
            raise PortalNetworkError(
                f"CMR {feature} request failed",
                code=f"CMR_{feature_code}_HTTP_ERROR",
                stage=stage,
                retriable=True,
                http_status=response.status_code,
            ) from exc
        except DhondiPayloadError as exc:
            raise PortalNetworkError(
                f"CMR {feature} response could not be decoded",
                code=f"CMR_{feature_code}_BAD_RESPONSE",
                stage=stage,
                retriable=False,
            ) from exc
        if self._looks_like_login_page(response_html):
            raise PortalAuthenticationError(
                f"CMR portal session expired while loading {feature}",
                code="SESSION_EXPIRED",
            )
        return response_html

    def fetch_attendance_for_semester(
        self,
        semester_id: str | None = None,
        program_id: str | None = None,
        force_refresh: bool = False,
    ) -> dict:
        del program_id  # CMR exposes one academic program per student account.
        self._ensure_authenticated()
        cache_key = str(semester_id or self._selected_semester or "default").strip()
        if not force_refresh:
            cached = self._read_cache(
                self._attendance_cache,
                cache_key,
                self._cache_ttl_seconds,
            )
            if cached is not None:
                return cached

        profile_html = self._get_profile_html(force_refresh=force_refresh)
        current = parse_profile(profile_html)
        if current.semesters:
            self._known_semesters = list(current.semesters)
        requested = str(semester_id or current.selected_semester or "").strip() or None
        available = {item["id"] for item in (current.semesters or self._known_semesters)}
        if requested and requested not in available:
            raise PortalNetworkError(
                "Requested CMR semester is not available",
                code="SEMESTER_SWITCH_MISMATCH",
                stage="CMR_ATTENDANCE_SWITCH",
                retriable=False,
            )

        if not requested or requested == current.selected_semester:
            payload = self._profile_payload(current, selected_semester=requested)
        else:
            semester_html = self._post_semester_operation(
                profile_html,
                requested,
                operation="getStudentAttendanceForBatchYearTermOnProfile",
                feature="attendance",
            )
            parsed = ParsedProfile(
                student_name=current.student_name,
                roll_number=current.roll_number,
                attendance=parse_attendance(semester_html),
                semesters=current.semesters or list(self._known_semesters),
                selected_semester=requested,
                cumulative=parse_cumulative(semester_html),
                program=current.program,
                current_term=current.current_term,
                section=current.section,
            )
            payload = self._profile_payload(parsed, selected_semester=requested)

        self._write_cache(self._attendance_cache, requested or "default", payload)
        return payload

    def fetch_subject_attendance_history(
        self,
        semester_id: str | None = None,
        date: str | None = None,
        program_id: str | None = None,
    ) -> dict:
        del program_id  # CMR calendar covers the student's only academic program.
        self._ensure_authenticated()
        requested_date = str(date or "").strip() or None
        if requested_date:
            try:
                date_type.fromisoformat(requested_date)
            except ValueError as exc:
                raise PortalNetworkError(
                    "Requested CMR calendar date is invalid",
                    code="INVALID_CALENDAR_DATE",
                    stage="CMR_CALENDAR_FETCH",
                    retriable=False,
                    http_status=400,
                ) from exc

        payload = self._read_cache(
            self._calendar_cache,
            "all",
            self._calendar_cache_ttl_seconds,
        )
        if payload is None:
            calendar_html = self._get_app_html(
                "calendar",
                stage="CMR_CALENDAR_FETCH",
                feature_label="calendar",
                error_prefix="CMR_CALENDAR",
            )
            try:
                events = parse_calendar(calendar_html)
            except ValueError as exc:
                raise PortalNetworkError(
                    "CMR calendar response could not be parsed",
                    code="CMR_CALENDAR_BAD_RESPONSE",
                    stage="CMR_CALENDAR_FETCH",
                    retriable=False,
                ) from exc

            history_by_date: dict[str, list[dict]] = {}
            for event in events:
                history_by_date.setdefault(event["date"], []).append(event)
            date_keys = sorted(history_by_date)
            payload = {
                "history_by_date": history_by_date,
                "selected_semester": semester_id or self._selected_semester,
                "range_start": date_keys[0] if date_keys else None,
                "range_end": date_keys[-1] if date_keys else None,
                "total_events": len(events),
                "college_id": self.college_id,
            }
            self._write_cache(self._calendar_cache, "all", payload)

        payload["selected_semester"] = semester_id or self._selected_semester
        if requested_date:
            return {
                "date": requested_date,
                "entries": list(payload["history_by_date"].get(requested_date, [])),
                "selected_semester": payload["selected_semester"],
                "range_start": payload["range_start"],
                "range_end": payload["range_end"],
                "college_id": self.college_id,
            }
        return payload

    def fetch_feed(self, force_refresh: bool = False) -> dict:
        self._ensure_authenticated()
        if not force_refresh:
            cached = self._read_cache(
                self._feed_cache,
                "feed",
                self._feed_cache_ttl_seconds,
            )
            if cached is not None:
                return cached

        feed_html = self._get_app_html(
            "feed",
            stage="CMR_FEED_FETCH",
            feature_label="feed",
            error_prefix="CMR_FEED",
        )
        try:
            posts = parse_feed(feed_html)
            self._feed_document_tokens = parse_feed_document_tokens(feed_html)
        except ValueError as exc:
            raise PortalNetworkError(
                "CMR feed response could not be parsed",
                code="CMR_FEED_BAD_RESPONSE",
                stage="CMR_FEED_FETCH",
                retriable=False,
            ) from exc

        payload = {
            "posts": posts,
            "categories": sorted({post["category"] for post in posts}),
            "total": len(posts),
            "college_id": self.college_id,
        }
        self._write_cache(self._feed_cache, "feed", payload)
        return payload

    def fetch_feed_document(self, document_hash: str) -> dict:
        self._ensure_authenticated()
        normalized_hash = str(document_hash or "").strip().lower()
        if not re.fullmatch(r"[0-9a-f]{32}", normalized_hash):
            raise PortalNetworkError(
                "Requested CMR feed document is invalid",
                code="INVALID_FEED_DOCUMENT",
                stage="CMR_FEED_DOCUMENT",
                retriable=False,
                http_status=400,
            )

        cached_url = self._feed_document_urls.get(normalized_hash)
        if cached_url:
            return {"url": cached_url, "hash": normalized_hash}

        if normalized_hash not in self._feed_document_tokens:
            self.fetch_feed(force_refresh=True)
        action_token = self._feed_document_tokens.get(normalized_hash)
        if not action_token:
            raise PortalNetworkError(
                "CMR feed document is not listed for this student",
                code="FEED_DOCUMENT_NOT_FOUND",
                stage="CMR_FEED_DOCUMENT",
                retriable=False,
                http_status=404,
            )

        try:
            response = self.session.post(
                urljoin(self.app_base_url, "helper.php"),
                data=encode_request_payload(
                    {
                        "hash": normalized_hash,
                        "gamaOne": "downloadFeedPostDocument",
                    }
                ),
                headers={
                    "Authorization": f"Bearer {action_token}",
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                timeout=self.request_timeout,
                allow_redirects=False,
            )
        except requests.RequestException as exc:
            raise PortalNetworkError(
                "Unable to fetch CMR feed document",
                code="CMR_FEED_DOCUMENT_UNREACHABLE",
                stage="CMR_FEED_DOCUMENT",
                retriable=True,
            ) from exc
        if response.status_code in {301, 302, 303, 307, 308}:
            raise PortalAuthenticationError(
                "CMR portal session expired while loading a feed document",
                code="SESSION_EXPIRED",
            )
        try:
            response.raise_for_status()
            response_html = decode_response_body(response.text)
            document_url = parse_feed_document_url(response_html)
        except requests.RequestException as exc:
            raise PortalNetworkError(
                "CMR feed document request failed",
                code="CMR_FEED_DOCUMENT_HTTP_ERROR",
                stage="CMR_FEED_DOCUMENT",
                retriable=True,
                http_status=response.status_code,
            ) from exc
        except (DhondiPayloadError, ValueError) as exc:
            raise PortalNetworkError(
                "CMR feed document response could not be decoded",
                code="CMR_FEED_DOCUMENT_BAD_RESPONSE",
                stage="CMR_FEED_DOCUMENT",
                retriable=False,
            ) from exc

        self._feed_document_urls[normalized_hash] = document_url
        return {"url": document_url, "hash": normalized_hash}

    def fetch_mid_examinations(
        self,
        exam_id: str | None = None,
        force_refresh: bool = False,
    ) -> dict:
        self._ensure_authenticated()
        requested_id = str(exam_id or "").strip().lower() or None
        cache_key = f"mid-exam:{requested_id or 'latest'}"
        if not force_refresh:
            cached = self._read_cache(
                self._marks_cache,
                cache_key,
                self._marks_cache_ttl_seconds,
            )
            if cached is not None:
                return cached

        list_html = self._get_app_html("mid-exams/", stage="CMR_MID_EXAM_LIST")
        exams = parse_exam_list(list_html, kind="mid")
        if not exams:
            payload = {
                "exams": [],
                "selected_exam": None,
                "title": "Mid Examinations",
                "subjects": [],
                "hall_ticket_available": False,
                "college_id": self.college_id,
            }
            self._write_cache(self._marks_cache, cache_key, payload)
            return payload

        selected = next(
            (exam for exam in exams if exam["id"] == requested_id),
            exams[0] if requested_id is None else None,
        )
        if selected is None:
            raise PortalNetworkError(
                "Requested CMR mid examination is not available",
                code="EXAM_NOT_FOUND",
                stage="CMR_MID_EXAM_DETAIL",
                retriable=False,
                http_status=404,
            )
        detail_html = self._get_app_html(
            f"mid-exam-applied/{selected['id']}",
            stage="CMR_MID_EXAM_DETAIL",
        )
        detail = parse_mid_exam_detail(detail_html, exam_id=selected["id"])
        payload = {
            "exams": exams,
            "selected_exam": selected["id"],
            "title": detail["title"] or selected["title"],
            "subjects": detail["subjects"],
            "hall_ticket_available": detail["hall_ticket_available"],
            "college_id": self.college_id,
        }
        self._write_cache(self._marks_cache, cache_key, payload)
        if requested_id is None:
            self._write_cache(self._marks_cache, f"mid-exam:{selected['id']}", payload)
        return payload

    def fetch_consolidated_marks(
        self,
        semester_id: str | None = None,
        force_refresh: bool = False,
        program_id: str | None = None,
    ) -> dict:
        del program_id
        exam_payload = self.fetch_mid_examinations(force_refresh=force_refresh)
        return {
            "subjects": exam_payload["subjects"],
            "semesters": list(self._known_semesters),
            "selected_semester": semester_id or self._selected_semester,
            "college_id": self.college_id,
            "exam_context": {
                "exams": exam_payload["exams"],
                "selected_exam": exam_payload["selected_exam"],
                "title": exam_payload["title"],
            },
        }

    def fetch_grade_list(self, force_refresh: bool = False) -> dict:
        del force_refresh
        raise PortalFeatureNotSupportedError("grades")

    def fetch_faculty_contacts(
        self,
        semester_id: str | None = None,
        force_refresh: bool = False,
        program_id: str | None = None,
    ) -> dict:
        del semester_id, force_refresh, program_id
        raise PortalFeatureNotSupportedError("faculty_contacts")
