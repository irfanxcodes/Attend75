"""
Local preview of Friend Circle. Never touches production or attend75.db.

    cd backend && ../.venv/bin/python scripts/dev_circle_preview.py

Starts the API on http://127.0.0.1:8001 with a throwaway SQLite database,
sample classmates, and two ready-made logins:

  FREE   (not paid) token: preview-free   (Esha, a paid student, asked them: accept is free)
  PAID   (approved) token: preview-paid   (2 friends, 1 request from Dev)

Serve the frontend with ../frontend/scripts or the commands in the PR notes
(build with VITE_API_BASE_URL=http://127.0.0.1:8001), then paste the
snippet this script prints into the browser console to sign in.
"""
import json
import os
import sys
import tempfile
import types
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

_tmp = tempfile.mkdtemp(prefix="attend75_circle_preview_")
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/preview.db"

import uvicorn  # noqa: E402

from app import app  # noqa: E402,F401
from db.models.circle import CircleFriendship, CircleMember  # noqa: E402
from db.models.student_registry import StudentRegistry  # noqa: E402
from db.session import SessionLocal, init_database  # noqa: E402
from services.admin_service import require_admin_user  # noqa: E402
from services.session_store import session_store  # noqa: E402

PORT = int(os.getenv("PREVIEW_PORT", "8001"))  # 8000 is the dev-prod proxy
PROGRAM = "Bachelor of Business Administration"
STUDENTS = [
    ("PREVIEWFREE", "Asha Rao", "Semester - V", 74.2),
    ("PREVIEWPAID", "Ibran Ansari", "Semester - V", 81.0),
    ("S002", "Bilal Khan", "Semester - V", 68.5),
    ("S003", "Chitra Nair", "Semester - V", 92.3),
    ("S004", "Dev Malhotra", "Semester - V", 59.8),
    ("S005", "Esha Verma", "Semester - V", 77.0),
    ("S006", "Farhan Ali", "Semester - I", 88.0),   # other semester: never shown
]


def seed() -> None:
    init_database()
    now = datetime.utcnow()
    with SessionLocal() as s:
        for roll, name, sem, pct in STUDENTS:
            # How long ago each student's number was saved: one fresh, one old, to show both labels.
            saved_minutes_ago = {"S002": 120, "S003": 6 * 1440}.get(roll, 30)
            s.add(StudentRegistry(
                roll_number=roll, display_name=name, program=PROGRAM, current_semester=sem,
                last_attendance_percent=pct, attendance_updated_at=now - timedelta(minutes=saved_minutes_ago),
                last_login_method="guest", created_via="guest", first_seen_at=now, last_seen_at=now))
        # Only paid students can send requests, so every sender here is approved.
        for roll, payer in (("PREVIEWPAID", "Ibran Ansari"), ("S004", "Dev Malhotra"), ("S005", "Esha Verma")):
            s.add(CircleMember(roll_number=roll, access_status="approved", payer_name=payer,
                               requested_at=now, decided_at=now))
        # Payment claims for the admin page. S002 and S003 reuse one transaction ID on purpose.
        for roll, payer, utr, ago in (("S002", "BILAL A KHAN", "T2612091001", 2), ("S003", "CHITRA NAIR", "T2612091001", 25),
                                      ("S006", "FARHAN ALI", None, 70)):
            s.add(CircleMember(roll_number=roll, access_status="pending", payer_name=payer, utr_reference=utr,
                               requested_at=now - timedelta(minutes=ago)))
        s.add(CircleFriendship(requester="PREVIEWPAID", addressee="S002", status="accepted"))
        s.add(CircleFriendship(requester="S003", addressee="PREVIEWPAID", status="accepted"))
        s.add(CircleFriendship(requester="S004", addressee="PREVIEWPAID", status="pending"))
        s.add(CircleFriendship(requester="S005", addressee="PREVIEWFREE", status="pending"))  # free user: Accept asks to pay
        s.commit()


def login(token: str, roll: str, name: str) -> dict:
    record = session_store.create(
        roll_number=roll, scraper=types.SimpleNamespace(), user_name=name,
        program_sn="BBA", program_full=PROGRAM, selected_semester_label="Semester - V")
    session_store._sessions[token] = session_store._sessions.pop(record.token)
    session_store._sessions[token].token = token
    expires = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat().replace("+00:00", "Z")
    session_store._sessions[token].expires_at = datetime.now(timezone.utc).timestamp() + 86400
    return {
        "token": token, "rollNumber": roll, "name": name, "portalName": name, "authProvider": "guest",
        "semesters": [], "selectedSemester": None, "programs": [], "selectedProgram": None,
        "programFull": PROGRAM, "programSn": "BBA", "expiresAt": expires,
    }


if __name__ == "__main__":
    seed()
    # Preview only: skip the admin password so the admin page can be looked at.
    app.dependency_overrides[require_admin_user] = lambda: {"username": "preview-admin"}
    for token, roll, name in (("preview-free", "PREVIEWFREE", "Asha Rao"), ("preview-paid", "PREVIEWPAID", "Ibran Ansari")):
        payload = login(token, roll, name)
        print(f"\n{name} ({'approved' if roll == 'PREVIEWPAID' else 'locked'}). Paste in the browser console, then open /app/circle:")
        print(f"localStorage.setItem('attend75.persistedSession', {json.dumps(json.dumps(payload))}); location.href='/app/circle'")
    print(f"\nAPI: http://127.0.0.1:{PORT}   (Ctrl+C to stop)\n")
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
