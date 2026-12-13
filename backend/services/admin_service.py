import os
import hmac
import hashlib
import secrets
import time
import threading
from services.college_scope import college_of, empty_like, registry_model
from datetime import date, timedelta
from typing import Annotated

from fastapi import Header, HTTPException
from sqlalchemy import func, text

from db.models.portal_credential import PortalCredential
from db.models.student_registry import StudentRegistry
from db.models.user import User
from db.session import SessionLocal
from services.feature_usage_event_service import get_mail_faculty_usage_summary
from services.feature_usage_metrics import get_feature_usage_snapshot
from services.feedback_service import feedback_count, list_feedback, unread_feedback_count, update_feedback_status
from services.request_metrics import get_request_metrics_snapshot
from services.scraper_metrics import get_scraper_metrics_snapshot
from services.session_store import session_store
from services.studyme_event_service import get_studyme_analytics


class AdminSessionStore:
    def __init__(self, ttl_seconds: int, max_sessions: int):
        self._ttl_seconds = ttl_seconds
        self._max_sessions = max_sessions
        self._sessions: dict[str, dict[str, object]] = {}
        self._lock = threading.Lock()

    def _prune_expired_locked(self, now: float) -> None:
        expired = [
            token for token, record in self._sessions.items()
            if now - float(record["created_at"]) > self._ttl_seconds
        ]
        for token in expired:
            self._sessions.pop(token, None)

    def create(self, username: str) -> str:
        now = time.time()
        with self._lock:
            self._prune_expired_locked(now)
            if len(self._sessions) >= self._max_sessions:
                oldest_token = min(self._sessions, key=lambda k: float(self._sessions[k]["created_at"]))
                self._sessions.pop(oldest_token, None)

            token = secrets.token_urlsafe(48)
            self._sessions[token] = {"username": username, "created_at": now}
            return token

    def get(self, token: str) -> dict[str, object] | None:
        now = time.time()
        with self._lock:
            self._prune_expired_locked(now)
            return self._sessions.get(token)

    def revoke(self, token: str) -> None:
        with self._lock:
            self._sessions.pop(token, None)


def _admin_username() -> str:
    return os.getenv("ADMIN_USERNAME", "admin").strip() or "admin"


def _admin_password_hash() -> str:
    return os.getenv("ADMIN_PASSWORD_HASH", "").strip()


def _admin_session_ttl_seconds() -> int:
    raw = os.getenv("ADMIN_SESSION_TTL_SECONDS", "43200").strip()
    try:
        value = int(raw)
    except ValueError:
        return 43200
    return max(900, min(value, 604800))


def _parse_pbkdf2_hash(encoded_hash: str) -> tuple[int, bytes, bytes]:
    try:
        algorithm, iterations_raw, salt_hex, digest_hex = encoded_hash.split("$", 3)
    except ValueError as exc:
        raise HTTPException(status_code=503, detail="Invalid ADMIN_PASSWORD_HASH format") from exc

    if algorithm != "pbkdf2_sha256":
        raise HTTPException(status_code=503, detail="Unsupported ADMIN_PASSWORD_HASH algorithm")

    try:
        iterations = int(iterations_raw)
        salt = bytes.fromhex(salt_hex)
        digest = bytes.fromhex(digest_hex)
    except ValueError as exc:
        raise HTTPException(status_code=503, detail="Invalid ADMIN_PASSWORD_HASH value") from exc

    if iterations < 100000:
        raise HTTPException(status_code=503, detail="ADMIN_PASSWORD_HASH iterations too low")

    return iterations, salt, digest


def _verify_password(password: str, encoded_hash: str) -> bool:
    iterations, salt, expected_digest = _parse_pbkdf2_hash(encoded_hash)
    candidate_digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return hmac.compare_digest(candidate_digest, expected_digest)


def _extract_bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise HTTPException(status_code=401, detail="Missing Authorization header")

    prefix = "Bearer "
    if not authorization.startswith(prefix):
        raise HTTPException(status_code=401, detail="Invalid Authorization header")

    token = authorization[len(prefix):].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Missing bearer token")

    return token


admin_session_store = AdminSessionStore(ttl_seconds=_admin_session_ttl_seconds(), max_sessions=20)


def login_admin_with_password(username: str, password: str) -> dict[str, str | int]:
    configured_hash = _admin_password_hash()
    if not configured_hash:
        raise HTTPException(status_code=503, detail="Admin authentication is not configured")

    expected_username = _admin_username()
    if not hmac.compare_digest(username, expected_username):
        raise HTTPException(status_code=401, detail="Invalid admin credentials")

    if not _verify_password(password, configured_hash):
        raise HTTPException(status_code=401, detail="Invalid admin credentials")

    session_token = admin_session_store.create(username)
    return {
        "session_token": session_token,
        "username": username,
        "session_ttl_seconds": _admin_session_ttl_seconds(),
    }


def logout_admin_session(token: str) -> None:
    admin_session_store.revoke(token)


def require_admin_session(
    authorization: Annotated[str | None, Header()] = None,
) -> dict[str, object]:
    token = _extract_bearer_token(authorization)
    session = admin_session_store.get(token)
    if not session:
        raise HTTPException(status_code=401, detail="Admin session is invalid or expired")

    return {"session_token": token, **session}


def require_admin_user(
    authorization: Annotated[str | None, Header()] = None,
) -> dict:
    return require_admin_session(authorization)


def _build_failed_request_insights(request_metrics: dict) -> list[dict[str, str | int]]:
    insights: list[dict[str, str | int]] = []

    for item in request_metrics.get("topFailedPaths", []) or []:
        path = str(item.get("path") or "")
        failed_count = int(item.get("failedCount") or 0)
        client_errors = int(item.get("clientErrorCount") or 0)
        server_errors = int(item.get("serverErrorCount") or 0)

        if failed_count <= 0:
            continue

        if path in {"/", "/robots.txt", "/favicon.ico", "/apple-touch-icon.png", "/sitemap.xml"}:
            reason = "Bot/crawler or generic internet probe traffic is hitting unsupported routes."
            fix = "Handle these routes explicitly (200/204) or filter them at reverse proxy/firewall to reduce telemetry noise."
        elif path in {"/marks/consolidate", "/marks/consolidated"}:
            if client_errors > 0 and server_errors == 0:
                reason = "Clients are using stale or invalid marks endpoints/payloads, causing non-server failures."
                fix = "Align frontend and backend deployments; stop retrying on 4xx non-retriable marks responses."
            else:
                reason = "Marks endpoint is experiencing server-side failures in the current deployment."
                fix = "Inspect marks router/scraper logs for 5xx/502 failures and add guarded retries only for network errors."
        elif path.startswith("/attendance"):
            if server_errors > 0:
                reason = "Attendance requests are failing server-side (likely portal/network/scraper instability), not only auth expiry."
                fix = "Review backend logs for 5xx/502 causes, tighten scraper error handling, and add short bounded retries for network faults."
            else:
                reason = "Expired or invalid session tokens are causing client-side auth failures on attendance routes."
                fix = "Force re-login on SESSION_EXPIRED and prevent retries with expired tokens."
        elif path.startswith("/auth/firebase"):
            if server_errors > 0:
                reason = "Firebase auth flow is failing due to backend/service-side errors."
                fix = "Check Firebase Admin SDK initialization, credential file availability, and upstream portal dependency health."
            else:
                reason = "Google sign-in token verification or credential-link flow is failing for some requests."
                fix = "Verify Firebase Admin credentials, token audience, and linked portal credentials integrity."
        elif path.startswith("/admin"):
            reason = "Admin calls are being made with missing/expired bearer tokens."
            fix = "Renew admin sessions and avoid background polling after logout/session expiry."
        elif path == "/login":
            if server_errors > 0:
                reason = "Login route has server-side failures (portal/network or internal exceptions)."
                fix = "Inspect backend login logs and upstream portal availability; alert on repeated 5xx/502."
            else:
                reason = "Invalid credentials or malformed login requests are producing expected client-side failures."
                fix = "Throttle repeated invalid attempts and show clear validation to reduce repeated bad requests."
        else:
            if server_errors > 0:
                reason = "Unknown endpoint is generating backend failures that need investigation."
                fix = "Inspect logs for this path and add explicit route handling or proxy rules."
            else:
                reason = "Unknown or unsupported endpoint traffic is inflating failed request counters."
                fix = "Block noisy probes at edge/firewall and enforce valid route rewrites."

        insights.append(
            {
                "path": path,
                "failedCount": failed_count,
                "clientErrorCount": client_errors,
                "serverErrorCount": server_errors,
                "likelyCause": reason,
                "recommendedFix": fix,
            }
        )

    return insights


def _build_page_health(top_failed_paths: list[dict]) -> list[dict[str, str | int]]:
    endpoint_to_page = {
        "/attendance": "Dashboard",
        "/attendance/history": "History",
        "/marks/consolidated": "Marks",
        "/marks/consolidate": "Marks",
        "/auth/firebase/login": "Login",
        "/auth/firebase/link-credentials": "Login",
        "/login": "Login",
    }

    pages: dict[str, dict[str, str | int]] = {}

    for item in top_failed_paths:
        path = str(item.get("path") or "")
        page = endpoint_to_page.get(path)
        if not page:
            continue

        failed_count = int(item.get("failedCount") or 0)
        if failed_count <= 0:
            continue

        server_errors = int(item.get("serverErrorCount") or 0)
        if server_errors <= 0:
            continue

        pages[page] = {
            "page": page,
            "endpoint": path,
            "failedCount": server_errors,
            "reason": "server-side errors",
        }

    return list(pages.values())


def _build_client_side_issues(top_failed_paths: list[dict]) -> list[dict[str, str | int]]:
    endpoint_to_page = {
        "/attendance": "Dashboard",
        "/attendance/history": "History",
        "/marks/consolidated": "Marks",
        "/marks/consolidate": "Marks",
        "/auth/firebase/login": "Login",
        "/auth/firebase/link-credentials": "Login",
        "/login": "Login",
    }

    issues: list[dict[str, str | int]] = []

    for item in top_failed_paths:
        path = str(item.get("path") or "")
        page = endpoint_to_page.get(path)
        if not page:
            continue

        client_errors = int(item.get("clientErrorCount") or 0)
        if client_errors <= 0:
            continue

        reason = "expired or invalid client requests"
        if path in {"/marks/consolidate", "/marks/consolidated"}:
            reason = "stale endpoint usage or expired session token"
        elif path == "/login":
            reason = "invalid credentials or malformed login request"

        issues.append(
            {
                "page": page,
                "endpoint": path,
                "failedCount": client_errors,
                "reason": reason,
            }
        )

    return issues


def get_admin_overview(college_id: str = "icfai") -> dict:
    """
    Admin overview for one college. Student counts, growth, the users table,
    active sessions, feedback and feature usage are that college's only.
    Request, latency and scraper metrics are measured for the whole server.
    """
    college_id = college_of(college_id)
    is_icfai = college_id == "icfai"
    Registry = registry_model(college_id)
    db_connected = False

    with SessionLocal() as session:
        try:
            db_connected = bool(session.execute(text("SELECT 1")).scalar())
        except Exception:
            db_connected = False

        # ===== Student Registry (source of truth for total users) =====
        # student_registry tracks ALL logins (guest + Google) by unique roll_number
        total_students = int(
            session.query(func.count(Registry.roll_number)).scalar() or 0
        )
        # Google linking exists only for ICFAI students.
        google_linked_students = int(
            session.query(func.count(StudentRegistry.roll_number))
            .filter(StudentRegistry.has_google_linked == True)
            .scalar() or 0
        ) if is_icfai else 0
        guest_only_students = total_students - google_linked_students

        # DAU: students who logged in today
        active_users_today = int(
            session.query(func.count(Registry.roll_number))
            .filter(func.date(Registry.last_seen_at) == date.today().isoformat())
            .scalar() or 0
        )

        # For backward compat: Firebase users table
        # Firebase users and portal credentials are ICFAI-only tables.
        total_user_rows = int(session.query(func.count(User.id)).scalar() or 0) if is_icfai else 0
        unique_google_users = int(
            session.query(func.count(func.distinct(User.email)))
            .filter(User.email.isnot(None))
            .scalar() or 0
        ) if is_icfai else 0
        unique_roll_numbers = int(
            session.query(func.count(func.distinct(PortalCredential.roll_number)))
            .scalar() or 0
        ) if is_icfai else 0
        unique_linked = unique_roll_numbers

        # Use total_students as the primary "total users" metric
        total_users = total_students if total_students > 0 else unique_google_users

        # Student registry rows for the users table
        student_rows = (
            session.query(Registry)
            .order_by(Registry.last_seen_at.desc())
            .all()
        )

        # Also get Firebase user info (name, email) for students who have linked Google
        firebase_info_by_roll = {}
        if student_rows and is_icfai:
            firebase_rows = (
                session.query(PortalCredential.roll_number, User.display_name, User.email, User.id)
                .join(User, User.id == PortalCredential.user_id)
                .all()
            )
            for row in firebase_rows:
                roll = str(row.roll_number or "").strip().upper()
                if roll:
                    firebase_info_by_roll[roll] = {
                        "name": row.display_name,
                        "email": row.email,
                        "userId": row.id,
                    }

        growth_window_days = 14
        growth_start_date = date.today() - timedelta(days=growth_window_days - 1)

        daily_new_user_rows = (
            session.query(func.date(Registry.first_seen_at).label("created_day"), func.count(Registry.roll_number))
            .filter(func.date(Registry.first_seen_at) >= growth_start_date.isoformat())
            .group_by(func.date(Registry.first_seen_at))
            .all()
        )

        daily_new_user_map: dict[str, int] = {
            str(created_day): int(count)
            for created_day, count in daily_new_user_rows
        }

        users_before_window = int(
            session.query(func.count(Registry.roll_number))
            .filter(func.date(Registry.first_seen_at) < growth_start_date.isoformat())
            .scalar()
            or 0
        )

    feedback_items = list_feedback(limit=100, college_id=college_id)
    total_feedback_count = feedback_count(college_id)
    session_stats = session_store.stats(college_id)
    active_sessions_list = [
        item for item in session_store.active_sessions_list()
        if (item.get("collegeId") or "icfai") == college_id
    ]
    request_metrics = get_request_metrics_snapshot()
    scraper_metrics = get_scraper_metrics_snapshot()
    feature_usage = get_feature_usage_snapshot(college_id)
    mail_faculty_usage = get_mail_faculty_usage_summary(limit_subjects=5, college_id=college_id)
    # StudyMe is an ICFAI feature; CMR gets the same shape with zeros.
    studyme_analytics = get_studyme_analytics()
    if not is_icfai:
        studyme_analytics = empty_like(studyme_analytics)
    request_failure_rate_percent = float(request_metrics.get("requestFailureRatePercent", 0.0))
    app_error_rate_percent = float(request_metrics.get("appErrorRatePercent", 0.0))
    failed_request_insights = _build_failed_request_insights(request_metrics)
    non_working_pages = _build_page_health(request_metrics.get("topFailedPaths", []) or [])
    client_side_issues = _build_client_side_issues(request_metrics.get("topFailedPaths", []) or [])

    health_status = {
        "backendStatus": "up",
        "apiLatencyMs": float(request_metrics.get("averageResponseTimeMs", 0.0)),
        "p50ResponseTimeMs": float(request_metrics.get("p50ResponseTimeMs", 0.0)),
        "p95ResponseTimeMs": float(request_metrics.get("p95ResponseTimeMs", 0.0)),
        "errorRatePercent": app_error_rate_percent,
        "requestFailureRatePercent": request_failure_rate_percent,
        "lastErrorTimestamp": request_metrics.get("lastErrorTimestamp"),
        "uptimeSeconds": int(request_metrics.get("uptimeSeconds", 0)),
        "databaseConnectivity": "connected" if db_connected else "disconnected",
    }

    growth_series: list[dict[str, int | str]] = []
    cumulative_users = users_before_window
    for offset in range(growth_window_days):
        current_day = growth_start_date + timedelta(days=offset)
        day_key = current_day.isoformat()
        new_users = int(daily_new_user_map.get(day_key, 0))
        cumulative_users += new_users
        growth_series.append(
            {
                "date": day_key,
                "newUsers": new_users,
                "cumulativeUsers": cumulative_users,
            }
        )

    # Build users table from student_registry (one row per unique roll number)
    users_table = []
    for index, student in enumerate(student_rows):
        roll = student.roll_number
        fb_info = firebase_info_by_roll.get(roll, {})
        name = fb_info.get("name") or student.display_name or roll
        email = fb_info.get("email") or None
        user_id = fb_info.get("userId") or None

        users_table.append({
            "serialNo": index + 1,
            "id": user_id,
            "name": name,
            "emailId": email,
            "rollNumber": roll,
            "photoUrl": f"https://api.attend75.xyz/photo/{roll}" if roll and is_icfai else None,
            "lastSeen": student.last_seen_at.isoformat() if student.last_seen_at else None,
            "loginCount": student.login_count,
            "authMethod": "google" if getattr(student, "has_google_linked", False) else "guest",
            "attendancePercent": student.last_attendance_percent,
            "device": getattr(student, "last_device", None),
            "program": student.program,
        })

    # Match the KPI to what the live feed actually lists: recently-active,
    # deduplicated-by-student sessions. The raw session-store count includes
    # stale sessions (within the 24h TTL but idle past the 10h display
    # threshold) and duplicate logins from the same student (multiple tabs
    # or devices), so it reads higher than the feed below it.
    active_sessions_count = len(active_sessions_list)
    user_analytics = {
        "totalUsers": total_users,
        "activeSessions": active_sessions_count,
        "userGrowth": {
            "windowDays": growth_window_days,
            "series": growth_series,
        },
        "usersTable": users_table,
        "unavailableMetrics": [
            {
                "name": "Daily Active Users (DAU)",
                "reason": "No persistent per-user daily activity event tracking is currently stored.",
            },
            {
                "name": "Weekly Active Users (WAU)",
                "reason": "No persistent per-user weekly activity event tracking is currently stored.",
            },
            {
                "name": "Login Count (Guest vs Google)",
                "reason": "Login attempts are not persisted with auth-type counters in the database.",
            },
            {
                "name": "Most Active User",
                "reason": "No per-user activity frequency timeline is currently persisted.",
            },
        ],
    }

    return {
        "collegeId": college_id,
        # Which parts of this payload are not specific to the selected college.
        "scope": {
            "serverWide": ["healthStatus", "instrumentation.requestMetrics", "scraperPerformance"],
            "notTracked": [] if is_icfai else ["googleUsers", "studyMeAnalytics"],
        },
        "homepage": {
            "totalUsers": total_users,
            "activeUsersToday": active_users_today,
            "activeSessions": active_sessions_count,
            "feedbackCount": total_feedback_count,
            "failedRequestCount": int(request_metrics.get("failedRequestCount", 0)),
            "failedRequestInsights": failed_request_insights,
            "averageResponseTimeMs": float(request_metrics.get("averageResponseTimeMs", 0.0)),
            "scraperSuccessRate": request_metrics.get("scraperSuccessRate"),
        },
        "users": {
            "total": total_users,
            "googleUsers": google_linked_students,
            "guestOnly": guest_only_students,
            "linkedCredentials": unique_linked,
            "unlinkedGoogle": max(unique_google_users - unique_linked, 0),
            "totalUserRows": total_user_rows,
        },
        "sessions": session_stats,
        "activeSessions": active_sessions_list,
        "feedback": {
            "totalRecent": len(feedback_items),
            "latest": feedback_items[0] if feedback_items else None,
        },
        "health": {
            "api": "healthy",
        },
        "healthStatus": health_status,
        "userAnalytics": user_analytics,
        "instrumentation": {
            "requestMetrics": request_metrics,
            "deviceBreakdown": "pending",
            "featureUsage": feature_usage,
        },
        "scraperPerformance": {
            "totalAttempts": int(scraper_metrics.get("totalAttempts", 0)),
            "successRatePercent": float(scraper_metrics.get("successRatePercent", 0.0)),
            "failureRatePercent": float(scraper_metrics.get("failureRatePercent", 0.0)),
            "averageScrapeTimeMs": float(scraper_metrics.get("averageScrapeTimeMs", 0.0)),
            "lastFailureTimestamp": scraper_metrics.get("lastFailureTimestamp"),
            "lastFailureCode": scraper_metrics.get("lastFailureCode"),
            "portalDowntimeDetected": bool(scraper_metrics.get("portalDowntimeDetected", False)),
            "consecutiveNetworkFailures": int(scraper_metrics.get("consecutiveNetworkFailures", 0)),
            "downtimeHeuristic": "Portal downtime is flagged when 3 or more consecutive network failures occur within a 10-minute window.",
            "topFailureCodes": scraper_metrics.get("topFailureCodes", []),
        },
        "featureUsage": {
            "syncAttendanceCount": int(feature_usage.get("syncAttendanceCount", 0)),
            "historyOpenCount": int(feature_usage.get("historyOpenCount", 0)),
            "marksOpenCount": int(feature_usage.get("marksOpenCount", 0)),
            "mostViewedSemester": feature_usage.get("mostViewedSemester"),
            "mostViewedSemesterLabel": feature_usage.get("mostViewedSemesterLabel"),
            "mostViewedSemesterCount": int(feature_usage.get("mostViewedSemesterCount", 0)),
            "totalSemesterInteractions": int(feature_usage.get("totalSemesterInteractions", 0)),
            "mailFacultyComposeOpenedCount": int(mail_faculty_usage.get("composeOpenedCount", 0)),
            "mailFacultySendConfirmedCount": int(mail_faculty_usage.get("sendConfirmedCount", 0)),
            "mailFacultyUniqueUsersCount": int(mail_faculty_usage.get("uniqueUsersCount", 0)),
            "mailFacultyTopSubjects": mail_faculty_usage.get("topSubjects", []),
            "nonWorkingPages": non_working_pages,
            "clientSideIssues": client_side_issues,
        },
        "studyMeAnalytics": studyme_analytics,
    }


def get_feedback_log(
    limit: int = 50,
    query: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    status: str | None = None,
    sort: str = "latest",
    college_id: str | None = None,
) -> list[dict[str, str]]:
    return list_feedback(
        limit=limit,
        query=query,
        start_date=start_date,
        end_date=end_date,
        status=status,
        sort=sort,
        college_id=college_id,
    )


def set_feedback_status(feedback_id: str, status: str) -> dict[str, str] | None:
    return update_feedback_status(feedback_id=feedback_id, status=status)


def get_feedback_counts(college_id: str | None = None) -> dict[str, int]:
    """Totals for one college's feedback (None = every college), independent
    of whatever page size the admin feedback list is currently showing."""
    return {"total": feedback_count(college_id), "unread": unread_feedback_count(college_id)}
