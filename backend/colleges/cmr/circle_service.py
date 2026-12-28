"""CMR-only Friend Circle service.

All reads and writes use cmr_* tables. No ICFAI registry, access or friendship
row is queried by this module.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta

from sqlalchemy import func, or_

from colleges.cmr.models import CmrCircleFriendship, CmrCircleMember, CmrStudentRegistry
from db.session import SessionLocal
from services.circle_ids import person_id, resolve_person

COLLEGE_ID = "cmr"

CIRCLE_PRICE_INR = 49
DISCOVER_LIMIT = 20
MIN_SEARCH_CHARS = 2
MAX_PENDING_SENT = 20
SEND_LOCKED_MESSAGE = "Unlock Friend Circle to send friend requests."
_MAX_NAME = 80
_ROMAN = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6, "VII": 7, "VIII": 8, "IX": 9, "X": 10}


class CmrCircleError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def _semester_number(label: str | None) -> int | None:
    text = re.sub(r"(?i)semester|sem|year", "", str(label or "")).strip(" -.")
    numbers = re.findall(r"\d+", text)
    if numbers:
        return int(numbers[-1])
    for token in reversed(text.upper().split()):
        if token in _ROMAN:
            return _ROMAN[token]
    return None


def _real_name(student) -> str | None:
    name = str(student.display_name or "").strip()
    return name if name and name.upper() != student.roll_number.upper() else None


def _display_name(student: CmrStudentRegistry | None) -> str:
    if student is None:
        return "Student"
    return _real_name(student) or student.roll_number


def _same_class(viewer: CmrStudentRegistry | None, other: CmrStudentRegistry) -> bool:
    if viewer is None:
        return False
    if not viewer.program or viewer.program != other.program:
        return False
    if not viewer.section or viewer.section != other.section:
        return False
    mine = _semester_number(viewer.current_semester)
    theirs = _semester_number(other.current_semester)
    return mine is not None and mine == theirs


def _is_approved(session, roll: str) -> bool:
    member = session.get(CmrCircleMember, roll)
    return bool(member and member.access_status == "approved")


def _require_approved(session, roll: str, message: str = "Friend Circle is a premium feature. Unlock it first.") -> None:
    if not _is_approved(session, roll):
        raise CmrCircleError(message, 403)


def _pair(session, first: str, second: str) -> CmrCircleFriendship | None:
    return session.query(CmrCircleFriendship).filter(or_(
        (CmrCircleFriendship.requester == first) & (CmrCircleFriendship.addressee == second),
        (CmrCircleFriendship.requester == second) & (CmrCircleFriendship.addressee == first),
    )).first()


def _friend_rolls(session, roll: str) -> set[str]:
    rows = session.query(CmrCircleFriendship).filter(
        CmrCircleFriendship.status == "accepted",
        or_(CmrCircleFriendship.requester == roll, CmrCircleFriendship.addressee == roll),
    ).all()
    return {row.addressee if row.requester == roll else row.requester for row in rows}


def _relation(pair: CmrCircleFriendship | None, roll: str) -> str:
    if pair is None:
        return "none"
    if pair.status == "accepted":
        return "friends"
    if pair.status == "declined":
        return "none" if pair.addressee == roll else "requested"
    return "requested" if pair.requester == roll else "incoming"


def _access_is_news(member) -> bool:
    """Access was granted after the student last saw the "unlocked" notice."""
    if member is None or member.access_status != "approved":
        return False
    seen = member.access_seen_at
    return seen is None or (member.decided_at is not None and seen < member.decided_at)


def _latest_request(session, roll: str) -> dict | None:
    newest = session.query(CmrCircleFriendship).filter(
        CmrCircleFriendship.addressee == roll,
        CmrCircleFriendship.status == "pending",
    ).order_by(CmrCircleFriendship.created_at.desc(), CmrCircleFriendship.id.desc()).first()
    if newest is None:
        return None
    return {
        "rollNumber": newest.requester,
        "name": _display_name(session.get(CmrStudentRegistry, newest.requester)),
        "sentAt": newest.created_at.isoformat(timespec="milliseconds") + "Z",
    }


def get_status(roll: str) -> dict:
    with SessionLocal() as session:
        member = session.get(CmrCircleMember, roll)
        incoming = session.query(CmrCircleFriendship).filter(
            CmrCircleFriendship.addressee == roll,
            CmrCircleFriendship.status == "pending",
        ).count()
        return {
            "access": member.access_status if member else "none",
            # True once after an admin grants or approves access, until the
            # app shows the "Friend Circle unlocked" notice (mark_access_seen).
            "accessGranted": _access_is_news(member),
            "incomingRequests": incoming,
            # Newest request waiting for this student, for the in-app "X wants
            # to add you" banner. The app shows it once per new sentAt.
            "latestRequest": _latest_request(session, roll) if incoming else None,
            "priceInr": CIRCLE_PRICE_INR,
        }


def mark_access_seen(roll: str) -> dict:
    """The student has seen the "Friend Circle unlocked" notice."""
    with SessionLocal() as session:
        member = session.get(CmrCircleMember, roll)
        if member is not None and member.access_status == "approved":
            member.access_seen_at = datetime.utcnow()
            session.commit()
    return get_status(roll)


def request_access(roll: str, payer_name: str, utr_reference: str | None) -> dict:
    name = " ".join((payer_name or "").split())
    if len(name) < 2 or len(name) > _MAX_NAME:
        raise CmrCircleError("Enter the name that shows in your PhonePe payment.")
    with SessionLocal() as session:
        if session.get(CmrStudentRegistry, roll) is None:
            raise CmrCircleError("CMR student profile is not registered yet. Log in again.", 404)
        member = session.get(CmrCircleMember, roll)
        if member is None:
            member = CmrCircleMember(roll_number=roll, access_status="pending")
            session.add(member)
        elif member.access_status == "approved":
            return get_status(roll)
        member.access_status = "pending"
        member.payer_name = name
        member.utr_reference = (utr_reference or "").strip()[:100] or None
        member.requested_at = datetime.utcnow()
        member.decided_at = None
        session.commit()
    return get_status(roll)


def _match_rank(name: str, q: str) -> int:
    """0: the name starts with the search, 1: a later word does, 2: it is inside a word."""
    lower = name.lower()
    if lower.startswith(q):
        return 0
    return 1 if any(word.startswith(q) for word in lower.split()) else 2


def discover(roll: str, query: str | None) -> list[dict]:
    """
    Search everyone at CMR by name; names only, never roll numbers or
    attendance. Classmates come first, then names that start with the search.
    A student with no name on file shows up, by roll number, only for their
    classmates.
    """
    q = (query or "").strip().lower()
    if len(q) < MIN_SEARCH_CHARS:
        return []
    with SessionLocal() as session:
        viewer = session.get(CmrStudentRegistry, roll)
        if viewer is None:
            return []
        candidates = session.query(
            CmrStudentRegistry.roll_number,
            CmrStudentRegistry.display_name,
            CmrStudentRegistry.program,
            CmrStudentRegistry.section,
            CmrStudentRegistry.current_semester,
        ).filter(
            CmrStudentRegistry.roll_number != roll,
            or_(
                func.lower(CmrStudentRegistry.display_name).contains(q, autoescape=True),
                func.lower(CmrStudentRegistry.roll_number).contains(q, autoescape=True),
            ),
        ).all()
        pairs = {}
        for pair in session.query(CmrCircleFriendship).filter(or_(
            CmrCircleFriendship.requester == roll,
            CmrCircleFriendship.addressee == roll,
        )):
            other = pair.addressee if pair.requester == roll else pair.requester
            pairs[other] = pair
        ranked = []
        for other in candidates:
            classmate = _same_class(viewer, other)
            name = _real_name(other)
            if name is None and not classmate:
                continue
            name = name or other.roll_number
            if q not in name.lower():
                continue
            ranked.append(((not classmate, _match_rank(name, q), name.lower()), other.roll_number, name, classmate))
        ranked.sort()
        return [
            {
                "id": person_id(COLLEGE_ID, other_roll),
                "name": name,
                "relation": _relation(pairs.get(other_roll), roll),
                "classmate": classmate,
            }
            for _, other_roll, name, classmate in ranked[:DISCOVER_LIMIT]
        ]


def send_request(roll: str, target: str) -> dict:
    """Ask anyone at CMR to join your circle. `target` is a search id or a roll number."""
    target = resolve_person(COLLEGE_ID, target).upper()
    if not target or target == roll.upper():
        raise CmrCircleError("Pick someone to add.")
    with SessionLocal() as session:
        other = session.get(CmrStudentRegistry, target)
        if other is None:
            raise CmrCircleError("That student is not available.", 404)
        pair = _pair(session, roll, target)
        if pair is not None:
            if pair.status == "accepted":
                return {"relation": "friends"}
            if pair.status == "pending" and pair.addressee == roll:
                pair.status = "accepted"
                session.commit()
                return {"relation": "friends"}
            if pair.status == "pending":
                return {"relation": "requested"}
            if pair.requester == roll:
                return {"relation": "requested"}
            _require_approved(session, roll, SEND_LOCKED_MESSAGE)
            session.delete(pair)
            session.flush()
        _require_approved(session, roll, SEND_LOCKED_MESSAGE)
        waiting = session.query(CmrCircleFriendship).filter(
            CmrCircleFriendship.requester == roll,
            CmrCircleFriendship.status == "pending",
        ).count()
        if waiting >= MAX_PENDING_SENT:
            raise CmrCircleError("You have too many requests waiting. Wait for replies first.")
        session.add(CmrCircleFriendship(requester=roll, addressee=target, status="pending"))
        session.commit()
    return {"relation": "requested"}


def respond(roll: str, requester: str, accept: bool) -> dict:
    requester = resolve_person(COLLEGE_ID, requester).upper()
    with SessionLocal() as session:
        pair = session.query(CmrCircleFriendship).filter(
            CmrCircleFriendship.requester == requester,
            CmrCircleFriendship.addressee == roll,
            CmrCircleFriendship.status == "pending",
        ).first()
        if pair is None:
            raise CmrCircleError("That request no longer exists.", 404)
        pair.status = "accepted" if accept else "declined"
        session.commit()
    return {"relation": "friends" if accept else "none"}


def remove_friend(roll: str, other: str) -> dict:
    with SessionLocal() as session:
        pair = _pair(session, roll, resolve_person(COLLEGE_ID, other).upper())
        if pair is not None and pair.status == "accepted":
            session.delete(pair)
            session.commit()
    return {"relation": "none"}


def _pending(session, roll: str, *, incoming: bool) -> list[dict]:
    column = CmrCircleFriendship.addressee if incoming else CmrCircleFriendship.requester
    rows = session.query(CmrCircleFriendship).filter(
        column == roll,
        CmrCircleFriendship.status == "pending",
    ).all()
    others = [row.requester if incoming else row.addressee for row in rows]
    names = {
        student.roll_number: _display_name(student)
        for student in session.query(CmrStudentRegistry).filter(
            CmrStudentRegistry.roll_number.in_(others or {""})
        )
    }
    return [{"rollNumber": other, "name": names.get(other, other)} for other in others]


def circle_overview(roll: str) -> dict:
    with SessionLocal() as session:
        friend_rolls = _friend_rolls(session, roll)
        unlocked = _is_approved(session, roll)
        friends = []
        if unlocked:
            for student in session.query(CmrStudentRegistry).filter(
                CmrStudentRegistry.roll_number.in_(friend_rolls or {""})
            ):
                friends.append({
                    "rollNumber": student.roll_number,
                    "name": _display_name(student),
                    "attendancePercent": student.last_attendance_percent,
                    "updatedAt": student.attendance_updated_at.isoformat() if student.attendance_updated_at else None,
                })
            friends.sort(key=lambda item: (
                item["attendancePercent"] is None,
                -(item["attendancePercent"] or 0),
            ))
        return {
            "locked": not unlocked,
            "friendCount": len(friend_rolls),
            "friends": friends,
            "incoming": _pending(session, roll, incoming=True),
            "outgoing": _pending(session, roll, incoming=False),
        }


def incoming_requests(roll: str) -> list[dict]:
    with SessionLocal() as session:
        return _pending(session, roll, incoming=True)


def admin_summary() -> dict:
    now = datetime.utcnow()
    with SessionLocal() as session:
        members = session.query(CmrCircleMember).filter(CmrCircleMember.access_status != "none").all()
        by_status = {"pending": 0, "approved": 0, "rejected": 0}
        new_24h = approved_7d = 0
        for member in members:
            by_status[member.access_status] = by_status.get(member.access_status, 0) + 1
            if member.requested_at and now - member.requested_at < timedelta(hours=24):
                new_24h += 1
            if member.access_status == "approved" and member.decided_at and now - member.decided_at < timedelta(days=7):
                approved_7d += 1
        pairs = session.query(CmrCircleFriendship).all()
        accepted = [pair for pair in pairs if pair.status == "accepted"]
        students = {pair.requester for pair in accepted} | {pair.addressee for pair in accepted}
        return {
            "collegeId": "cmr",
            "pending": by_status["pending"],
            "approved": by_status["approved"],
            "rejected": by_status["rejected"],
            "newRequests24h": new_24h,
            "approvedLast7d": approved_7d,
            "estimatedRevenueInr": by_status["approved"] * CIRCLE_PRICE_INR,
            "priceInr": CIRCLE_PRICE_INR,
            "friendPairs": len(accepted),
            "studentsInACircle": len(students),
            "friendRequestsWaiting": sum(1 for pair in pairs if pair.status == "pending"),
            "friendRequestsDeclined": sum(1 for pair in pairs if pair.status == "declined"),
        }


def admin_list(status: str | None, query: str | None = None) -> list[dict]:
    q = (query or "").strip().lower()
    with SessionLocal() as session:
        members = session.query(CmrCircleMember).filter(CmrCircleMember.access_status != "none").all()
        students = {
            row.roll_number: row
            for row in session.query(CmrStudentRegistry).filter(
                CmrStudentRegistry.roll_number.in_([member.roll_number for member in members] or {""})
            )
        }
        by_utr: dict[str, list[str]] = {}
        for member in members:
            utr = (member.utr_reference or "").strip().lower()
            if utr:
                by_utr.setdefault(utr, []).append(member.roll_number)
        member_rolls = {member.roll_number for member in members}
        sent: dict[str, int] = {}
        received: dict[str, int] = {}
        friends: dict[str, int] = {}
        if member_rolls:
            for pair in session.query(CmrCircleFriendship).filter(or_(
                CmrCircleFriendship.requester.in_(member_rolls),
                CmrCircleFriendship.addressee.in_(member_rolls),
            )):
                if pair.requester in member_rolls:
                    sent[pair.requester] = sent.get(pair.requester, 0) + 1
                if pair.addressee in member_rolls:
                    received[pair.addressee] = received.get(pair.addressee, 0) + 1
                if pair.status == "accepted":
                    for participant in (pair.requester, pair.addressee):
                        friends[participant] = friends.get(participant, 0) + 1
        rows = []
        for member in members:
            if status and member.access_status != status:
                continue
            student = students.get(member.roll_number)
            name = _display_name(student) if student else member.roll_number
            haystack = " ".join([
                member.roll_number,
                name,
                member.payer_name or "",
                member.utr_reference or "",
            ]).lower()
            if q and q not in haystack:
                continue
            rows.append({
                "collegeId": "cmr",
                "rollNumber": member.roll_number,
                "studentName": name,
                "program": student.program if student else None,
                "semester": student.current_semester if student else None,
                "section": student.section if student else None,
                "lastSeenAt": student.last_seen_at.isoformat() if student and student.last_seen_at else None,
                "payerName": member.payer_name,
                "utrReference": member.utr_reference,
                "utrAlsoUsedBy": [
                    other for other in by_utr.get((member.utr_reference or "").strip().lower(), [])
                    if other != member.roll_number
                ],
                "status": member.access_status,
                "requestedAt": member.requested_at.isoformat() if member.requested_at else None,
                "decidedAt": member.decided_at.isoformat() if member.decided_at else None,
                "friends": friends.get(member.roll_number, 0),
                "requestsSent": sent.get(member.roll_number, 0),
                "requestsReceived": received.get(member.roll_number, 0),
            })
        rows.sort(key=lambda row: row["requestedAt"] or "", reverse=(status != "pending"))
        return rows[:500]


def admin_decide(roll: str, status: str) -> dict | None:
    if status not in {"approved", "rejected", "pending"}:
        raise CmrCircleError("status must be approved, rejected or pending")
    with SessionLocal() as session:
        member = session.get(CmrCircleMember, roll.strip().upper())
        if member is None or member.access_status == "none":
            return None
        member.access_status = status
        member.decided_at = datetime.utcnow() if status != "pending" else None
        session.commit()
    return {"collegeId": "cmr", "rollNumber": roll.strip().upper(), "status": status}


def admin_grant(roll: str, payer_name: str | None = None) -> dict:
    normalized = str(roll or "").strip().upper()
    with SessionLocal() as session:
        if not normalized or session.get(CmrStudentRegistry, normalized) is None:
            raise CmrCircleError("No CMR student with that roll number has logged in yet.", 404)
        member = session.get(CmrCircleMember, normalized)
        now = datetime.utcnow()
        if member is None:
            member = CmrCircleMember(roll_number=normalized, requested_at=now)
            session.add(member)
        member.access_status = "approved"
        member.payer_name = " ".join((payer_name or "").split())[:_MAX_NAME] or member.payer_name or "Added by admin"
        member.decided_at = now
        session.commit()
    return {"collegeId": "cmr", "rollNumber": normalized, "status": "approved"}
