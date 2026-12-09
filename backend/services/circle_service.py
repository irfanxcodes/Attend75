"""
Friend Circle: classmate search, friend requests, and paid circles.

Rules:
- Anyone can search classmates by name. Search shows names only, never
  attendance, and is limited to the viewer's own program and semester.
- Sending a request and viewing the circle need paid access. A free student
  who is asked can accept or decline without paying.
- The person asked decides. Attendance is visible only between accepted friends,
  and only to a friend who has paid.
- A declined request cannot be sent again, and each student can have only so
  many requests waiting, so nobody can be spammed.
"""
import logging
import re
from datetime import datetime

from sqlalchemy import or_

from db.models.circle import CircleFriendship, CircleMember
from db.models.student_registry import StudentRegistry
from db.session import SessionLocal

logger = logging.getLogger(__name__)

CIRCLE_PRICE_INR = 49  # shown on the paywall; change here to reprice
DISCOVER_LIMIT = 20
MIN_SEARCH_CHARS = 2
MAX_PENDING_SENT = 20
SEND_LOCKED_MESSAGE = "Unlock Friend Circle to send friend requests."
_MAX_NAME = 80

_ROMAN = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6, "VII": 7, "VIII": 8, "IX": 9, "X": 10}


class CircleError(Exception):
    """A rule was broken; message is safe to show the student."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def semester_number(label: str | None) -> int | None:
    """'Semester - V', 'Semester III', 'Sem 5' -> 5, 3, 5."""
    text = re.sub(r"(?i)semester|sem", "", str(label or "")).strip(" -.")
    if text.isdigit():
        return int(text)
    return _ROMAN.get(text.upper())


def _display_name(row: StudentRegistry) -> str:
    return (row.display_name or "").strip() or row.roll_number


def _is_approved(session, roll: str) -> bool:
    member = session.get(CircleMember, roll)
    return bool(member and member.access_status == "approved")


def _require_approved(session, roll: str, message: str = "Friend Circle is a premium feature. Unlock it first.") -> None:
    if not _is_approved(session, roll):
        raise CircleError(message, 403)


def _friend_rolls(session, roll: str) -> set[str]:
    rows = session.query(CircleFriendship).filter(
        CircleFriendship.status == "accepted",
        or_(CircleFriendship.requester == roll, CircleFriendship.addressee == roll),
    ).all()
    return {r.addressee if r.requester == roll else r.requester for r in rows}


def _pair(session, a: str, b: str) -> CircleFriendship | None:
    return session.query(CircleFriendship).filter(
        or_(
            (CircleFriendship.requester == a) & (CircleFriendship.addressee == b),
            (CircleFriendship.requester == b) & (CircleFriendship.addressee == a),
        )
    ).first()


def _same_class(viewer: StudentRegistry | None, other: StudentRegistry) -> bool:
    if viewer is None or not viewer.program or viewer.program != other.program:
        return False
    mine, theirs = semester_number(viewer.current_semester), semester_number(other.current_semester)
    return mine is not None and mine == theirs


# ── Status and access ───────────────────────────────────────────────────────
def get_status(roll: str) -> dict:
    with SessionLocal() as session:
        member = session.get(CircleMember, roll)
        pending_in = session.query(CircleFriendship).filter(
            CircleFriendship.addressee == roll, CircleFriendship.status == "pending"
        ).count()
        return {
            "access": member.access_status if member else "none",
            "incomingRequests": pending_in,
            "priceInr": CIRCLE_PRICE_INR,
        }


def request_access(roll: str, payer_name: str, utr_reference: str | None) -> dict:
    name = " ".join((payer_name or "").split())
    if len(name) < 2 or len(name) > _MAX_NAME:
        raise CircleError("Enter the name that shows in your PhonePe payment.")
    utr = (utr_reference or "").strip()[:100] or None
    with SessionLocal() as session:
        member = session.get(CircleMember, roll)
        if member is None:
            member = CircleMember(roll_number=roll, access_status="pending")
            session.add(member)
        elif member.access_status == "approved":
            return get_status(roll)
        member.access_status = "pending"
        member.payer_name = name
        member.utr_reference = utr
        member.requested_at = datetime.utcnow()
        member.decided_at = None
        session.commit()
    return get_status(roll)


# ── Discover and friends ────────────────────────────────────────────────────
def _relation(pair: CircleFriendship | None, roll: str) -> str:
    if pair is None:
        return "none"
    if pair.status == "accepted":
        return "friends"
    if pair.status == "declined":
        # The person who declined may still add them; the one declined sees "requested".
        return "none" if pair.addressee == roll else "requested"
    return "requested" if pair.requester == roll else "incoming"


def discover(roll: str, query: str | None) -> list[dict]:
    """Search classmates by name. Free for everyone; names only."""
    q = (query or "").strip().lower()
    if len(q) < MIN_SEARCH_CHARS:
        return []
    with SessionLocal() as session:
        me = session.get(StudentRegistry, roll)
        if me is None or not me.program:
            return []
        candidates = session.query(StudentRegistry).filter(
            StudentRegistry.program == me.program,
            StudentRegistry.roll_number != roll,
        ).all()
        # One query for all of this student's pairs, instead of one per match.
        pairs = {}
        for pair in session.query(CircleFriendship).filter(
            or_(CircleFriendship.requester == roll, CircleFriendship.addressee == roll)
        ):
            pairs[pair.addressee if pair.requester == roll else pair.requester] = pair
        results = []
        for other in candidates:
            if not _same_class(me, other):
                continue
            name = _display_name(other)
            if q not in name.lower():
                continue
            relation = _relation(pairs.get(other.roll_number), roll)
            results.append({"rollNumber": other.roll_number, "name": name, "relation": relation})
        results.sort(key=lambda r: r["name"].lower())
        return results[:DISCOVER_LIMIT]


def send_request(roll: str, target: str) -> dict:
    """
    Ask a classmate to join your circle. Needs paid access. Notifies them by push.
    Answering a request someone already sent you is accepting, so it is free.
    """
    target = (target or "").strip()
    if not target or target.lower() == roll.lower():
        raise CircleError("Pick a classmate to add.")
    notify_name = None
    with SessionLocal() as session:
        me = session.get(StudentRegistry, roll)
        other = session.get(StudentRegistry, target)
        if other is None or not _same_class(me, other):
            raise CircleError("That classmate is not available.", 404)
        pair = _pair(session, roll, target)
        if pair is not None:
            if pair.status == "accepted":
                return {"relation": "friends"}
            if pair.status == "pending" and pair.addressee == roll:
                pair.status = "accepted"  # they already asked you
                session.commit()
                return {"relation": "friends"}
            if pair.status == "pending":
                return {"relation": "requested"}
            if pair.requester == roll:
                return {"relation": "requested"}  # declined earlier: never ask twice
            _require_approved(session, roll, SEND_LOCKED_MESSAGE)
            session.delete(pair)  # you declined them before; a new ask from you is fine
            session.flush()
        _require_approved(session, roll, SEND_LOCKED_MESSAGE)
        waiting = session.query(CircleFriendship).filter(
            CircleFriendship.requester == roll, CircleFriendship.status == "pending"
        ).count()
        if waiting >= MAX_PENDING_SENT:
            raise CircleError("You have too many requests waiting. Wait for replies first.")
        session.add(CircleFriendship(requester=roll, addressee=target, status="pending"))
        notify_name = _display_name(me)
        session.commit()
    _notify_request(target, roll, notify_name)
    return {"relation": "requested"}


def _notify_request(addressee: str, requester: str, requester_name: str) -> None:
    """Push the person who was asked. Best effort: a failure never blocks the request."""
    try:
        from services import notification_queue
        from services.notification_policy import CIRCLE_REQUEST
        from services.payload_builder import build_payload

        payload = build_payload(
            "circle",
            "New Circle request",
            f"{requester_name} wants to add you to their Friend Circle.",
            deep_link="/app/circle",
            kind=CIRCLE_REQUEST,
            dedupe_key=f"circle:{requester}:{addressee}",
        )
        notification_queue.enqueue(
            "push_send",
            {"roll_number": addressee.strip().upper(), "notification": payload},
            target_roll=addressee.strip().upper(),
        )
    except Exception:
        logger.warning("Circle: could not queue request notification for %s", addressee, exc_info=True)


def respond(roll: str, requester: str, accept: bool) -> dict:
    with SessionLocal() as session:
        pair = session.query(CircleFriendship).filter(
            CircleFriendship.requester == requester,
            CircleFriendship.addressee == roll,
            CircleFriendship.status == "pending",
        ).first()
        if pair is None:
            raise CircleError("That request no longer exists.", 404)
        if accept:
            pair.status = "accepted"  # free: the asker is the one who paid
        else:
            pair.status = "declined"  # kept, so the same person cannot ask again
        session.commit()
    return {"relation": "friends" if accept else "none"}


def remove_friend(roll: str, other: str) -> dict:
    with SessionLocal() as session:
        pair = _pair(session, roll, other)
        if pair is not None and pair.status == "accepted":
            session.delete(pair)
            session.commit()
    return {"relation": "none"}


def circle_overview(roll: str) -> dict:
    """
    Requests are free to see. The friends list and their attendance need paid
    access; before that only the count is returned.
    """
    with SessionLocal() as session:
        friend_rolls = _friend_rolls(session, roll)
        unlocked = _is_approved(session, roll)
        friends = []
        if unlocked:
            for row in session.query(StudentRegistry).filter(StudentRegistry.roll_number.in_(friend_rolls or {""})):
                friends.append({
                    "rollNumber": row.roll_number,
                    "name": _display_name(row),
                    "attendancePercent": row.last_attendance_percent,
                })
            friends.sort(key=lambda f: (f["attendancePercent"] is None, -(f["attendancePercent"] or 0)))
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


def _pending(session, roll: str, incoming: bool) -> list[dict]:
    col = CircleFriendship.addressee if incoming else CircleFriendship.requester
    rows = session.query(CircleFriendship).filter(col == roll, CircleFriendship.status == "pending").all()
    others = [r.requester if incoming else r.addressee for r in rows]
    names = {s.roll_number: _display_name(s)
             for s in session.query(StudentRegistry).filter(StudentRegistry.roll_number.in_(others or {""}))}
    return [{"rollNumber": o, "name": names.get(o, o)} for o in others]


# ── Admin ───────────────────────────────────────────────────────────────────
def admin_list(status: str | None) -> list[dict]:
    with SessionLocal() as session:
        query = session.query(CircleMember).filter(CircleMember.access_status != "none")
        if status:
            query = query.filter(CircleMember.access_status == status)
        members = query.order_by(CircleMember.requested_at.desc()).limit(500).all()
        regs = {s.roll_number: s for s in session.query(StudentRegistry).filter(
            StudentRegistry.roll_number.in_([m.roll_number for m in members] or {""}))}
        return [{
            "rollNumber": m.roll_number,
            "studentName": _display_name(regs[m.roll_number]) if m.roll_number in regs else m.roll_number,
            "program": regs[m.roll_number].program if m.roll_number in regs else None,
            "semester": regs[m.roll_number].current_semester if m.roll_number in regs else None,
            "payerName": m.payer_name,
            "utrReference": m.utr_reference,
            "status": m.access_status,
            "requestedAt": m.requested_at.isoformat() if m.requested_at else None,
            "decidedAt": m.decided_at.isoformat() if m.decided_at else None,
        } for m in members]


def admin_decide(roll: str, status: str) -> dict | None:
    if status not in ("approved", "rejected", "pending"):
        raise CircleError("status must be approved, rejected or pending")
    with SessionLocal() as session:
        member = session.get(CircleMember, roll)
        if member is None or member.access_status == "none":
            return None
        member.access_status = status
        member.decided_at = datetime.utcnow() if status != "pending" else None
        session.commit()
    return {"rollNumber": roll, "status": status}
