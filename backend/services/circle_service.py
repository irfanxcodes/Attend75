"""
Friend Circle: student search, friend requests, and paid circles.

Rules:
- Anyone can search every student at their college by name. Search shows
  names only, never attendance or roll numbers (results carry an opaque id,
  see circle_ids). Students of your section come first, then the rest of your
  batch (same program and year).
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

from sqlalchemy import func, or_

from db.models.circle import CircleFriendship, CircleMember
from db.models.student_registry import StudentRegistry
from db.session import SessionLocal
from services.circle_ids import person_id, resolve_person

logger = logging.getLogger(__name__)

COLLEGE_ID = "icfai"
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


def _real_name(row) -> str | None:
    name = (row.display_name or "").strip()
    return name if name and name.upper() != row.roll_number.strip().upper() else None


def _display_name(row: StudentRegistry) -> str:
    """The student's real name, or their roll number when we have no name on file."""
    return _real_name(row) or row.roll_number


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


_JOINED = re.compile(r"^(\d{2})")


def _joining_year(roll) -> str | None:
    """'24FMUCHH014040' -> '24'. IBS roll numbers start with the year the student joined."""
    match = _JOINED.match(str(roll or "").strip())
    return match.group(1) if match else None


def _same_batch(viewer, other) -> bool:
    """
    Same program and the same year of joining. The saved semester is not used:
    it changes only when a student logs in, so for anyone who has not opened
    the app since the term changed it is a term behind. Roll numbers that do
    not start with a year fall back to comparing the saved semester.
    """
    if viewer is None or not viewer.program or viewer.program != other.program:
        return False
    mine, theirs = _joining_year(viewer.roll_number), _joining_year(other.roll_number)
    if mine and theirs:
        return mine == theirs
    a, b = semester_number(viewer.current_semester), semester_number(other.current_semester)
    return a is not None and a == b


GROUP_ORDER = {"section": 0, "batch": 1, None: 2}


def _group(viewer, other) -> str | None:
    """
    How `other` is related to the viewer:
    "section": same batch and same section, both read in the same semester
      (a section saved a semester ago may have changed since);
    "batch": same program and year of joining, any other or unknown section;
    None: anyone else.
    """
    if not _same_batch(viewer, other):
        return None
    term_mine = semester_number(viewer.section_semester)
    same_term = term_mine is not None and term_mine == semester_number(other.section_semester)
    if same_term and viewer.section and viewer.section == other.section:
        return "section"
    return "batch"


# ── Status and access ───────────────────────────────────────────────────────
def _access_is_news(member) -> bool:
    """Access was granted after the student last saw the "unlocked" notice."""
    if member is None or member.access_status != "approved":
        return False
    seen = member.access_seen_at
    return seen is None or (member.decided_at is not None and seen < member.decided_at)


def _latest_request(session, roll: str) -> dict | None:
    newest = session.query(CircleFriendship).filter(
        CircleFriendship.addressee == roll, CircleFriendship.status == "pending"
    ).order_by(CircleFriendship.created_at.desc(), CircleFriendship.id.desc()).first()
    if newest is None:
        return None
    sender = session.get(StudentRegistry, newest.requester)
    return {
        "rollNumber": newest.requester,
        "name": _display_name(sender) if sender is not None else newest.requester,
        "sentAt": newest.created_at.isoformat(timespec="milliseconds") + "Z",
    }


def get_status(roll: str) -> dict:
    with SessionLocal() as session:
        member = session.get(CircleMember, roll)
        pending_in = session.query(CircleFriendship).filter(
            CircleFriendship.addressee == roll, CircleFriendship.status == "pending"
        ).count()
        return {
            "access": member.access_status if member else "none",
            # True once after an admin grants or approves access, until the
            # app shows the "Friend Circle unlocked" notice (mark_access_seen).
            "accessGranted": _access_is_news(member),
            "incomingRequests": pending_in,
            # Newest request waiting for this student, for the in-app "X wants
            # to add you" banner. The app shows it once per new sentAt.
            "latestRequest": _latest_request(session, roll) if pending_in else None,
            "priceInr": CIRCLE_PRICE_INR,
        }


def mark_access_seen(roll: str) -> dict:
    """The student has seen the "Friend Circle unlocked" notice."""
    with SessionLocal() as session:
        member = session.get(CircleMember, roll)
        if member is not None and member.access_status == "approved":
            member.access_seen_at = datetime.utcnow()
            session.commit()
    return get_status(roll)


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


def _match_rank(name: str, q: str) -> int:
    """0: the name starts with the search, 1: a later word does, 2: it is inside a word."""
    lower = name.lower()
    if lower.startswith(q):
        return 0
    return 1 if any(word.startswith(q) for word in lower.split()) else 2


def discover(roll: str, query: str | None) -> list[dict]:
    """
    Search everyone at the college by name. Free for everyone; names only.
    Your section comes first, then the rest of your batch (same program, same
    year of joining), then names that start with the search. A student with no
    name on file shows up, by roll number, only for their batch.
    """
    q = (query or "").strip().lower()
    if len(q) < MIN_SEARCH_CHARS:
        return []
    with SessionLocal() as session:
        me = session.get(StudentRegistry, roll)
        if me is None:
            return []
        # Only the columns needed, filtered in SQL: the college has thousands of students.
        candidates = session.query(
            StudentRegistry.roll_number,
            StudentRegistry.display_name,
            StudentRegistry.program,
            StudentRegistry.current_semester,
            StudentRegistry.section,
            StudentRegistry.section_semester,
        ).filter(
            StudentRegistry.roll_number != roll,
            or_(
                func.lower(StudentRegistry.display_name).contains(q, autoescape=True),
                func.lower(StudentRegistry.roll_number).contains(q, autoescape=True),
            ),
        ).all()
        # One query for all of this student's pairs, instead of one per match.
        pairs = {}
        for pair in session.query(CircleFriendship).filter(
            or_(CircleFriendship.requester == roll, CircleFriendship.addressee == roll)
        ):
            pairs[pair.addressee if pair.requester == roll else pair.requester] = pair
        ranked = []
        for other in candidates:
            group = _group(me, other)
            name = _real_name(other)
            if name is None and group is None:
                continue
            name = name or other.roll_number
            if q not in name.lower():
                continue
            ranked.append(((GROUP_ORDER[group], _match_rank(name, q), name.lower()), other.roll_number, name, group))
        ranked.sort()
        return [
            {
                "id": person_id(COLLEGE_ID, other_roll),
                "name": name,
                "relation": _relation(pairs.get(other_roll), roll),
                # "section" or "batch" (see _group). `classmate` is kept for
                # app versions from before `group`.
                "group": group,
                "classmate": group is not None,
            }
            for _, other_roll, name, group in ranked[:DISCOVER_LIMIT]
        ]


def send_request(roll: str, target: str) -> dict:
    """
    Ask anyone at the college to join your circle. Needs paid access. Notifies
    them by push. `target` is a search id or a roll number. Answering a request
    someone already sent you is accepting, so it is free.
    """
    target = resolve_person(COLLEGE_ID, target)
    if not target or target.lower() == roll.lower():
        raise CircleError("Pick someone to add.")
    notify_name = None
    with SessionLocal() as session:
        me = session.get(StudentRegistry, roll)
        other = session.get(StudentRegistry, target)
        if me is None:
            raise CircleError("Your profile is not set up yet. Log in again.", 404)
        if other is None:
            raise CircleError("That student is not available.", 404)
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
    requester = resolve_person(COLLEGE_ID, requester)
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
    other = resolve_person(COLLEGE_ID, other)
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
                    # UTC. The page turns this into "2 h ago" and flags old numbers.
                    "updatedAt": row.attendance_updated_at.isoformat() if row.attendance_updated_at else None,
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
def admin_summary() -> dict:
    """Numbers for the admin overview: money, queue, and how much the feature is used."""
    from datetime import timedelta

    now = datetime.utcnow()
    with SessionLocal() as session:
        members = session.query(CircleMember).filter(CircleMember.access_status != "none").all()
        by_status = {"pending": 0, "approved": 0, "rejected": 0}
        new_24h = approved_7d = 0
        for m in members:
            by_status[m.access_status] = by_status.get(m.access_status, 0) + 1
            if m.requested_at and now - m.requested_at < timedelta(hours=24):
                new_24h += 1
            if m.access_status == "approved" and m.decided_at and now - m.decided_at < timedelta(days=7):
                approved_7d += 1
        pairs = session.query(CircleFriendship).all()
        accepted = [p for p in pairs if p.status == "accepted"]
        in_circle = {p.requester for p in accepted} | {p.addressee for p in accepted}
        return {
            "pending": by_status["pending"],
            "approved": by_status["approved"],
            "rejected": by_status["rejected"],
            "newRequests24h": new_24h,
            "approvedLast7d": approved_7d,
            # Approved students x price. A guide only: the real total is in PhonePe.
            "estimatedRevenueInr": by_status["approved"] * CIRCLE_PRICE_INR,
            "priceInr": CIRCLE_PRICE_INR,
            "friendPairs": len(accepted),
            "studentsInACircle": len(in_circle),
            "friendRequestsWaiting": sum(1 for p in pairs if p.status == "pending"),
            "friendRequestsDeclined": sum(1 for p in pairs if p.status == "declined"),
        }


def admin_list(status: str | None, query: str | None = None) -> list[dict]:
    """
    Access requests with what an admin needs to decide: who paid, which
    transaction, any other student using the same UTR, and how they use the
    circle. Pending requests come oldest first so nobody waits behind newer ones.
    """
    q = (query or "").strip().lower()
    with SessionLocal() as session:
        everyone = session.query(CircleMember).filter(CircleMember.access_status != "none").all()
        by_utr: dict[str, list[str]] = {}
        for m in everyone:
            if (m.utr_reference or "").strip():
                by_utr.setdefault(m.utr_reference.strip().lower(), []).append(m.roll_number)

        members = [m for m in everyone if not status or m.access_status == status]
        regs = {s.roll_number: s for s in session.query(StudentRegistry).filter(
            StudentRegistry.roll_number.in_([m.roll_number for m in members] or {""}))}

        rolls = [m.roll_number for m in members]
        sent: dict[str, int] = {}
        received: dict[str, int] = {}
        friends: dict[str, int] = {}
        if rolls:
            for p in session.query(CircleFriendship).filter(
                or_(CircleFriendship.requester.in_(rolls), CircleFriendship.addressee.in_(rolls))
            ):
                if p.requester in rolls:
                    sent[p.requester] = sent.get(p.requester, 0) + 1
                if p.addressee in rolls:
                    received[p.addressee] = received.get(p.addressee, 0) + 1
                if p.status == "accepted":
                    for r in (p.requester, p.addressee):
                        friends[r] = friends.get(r, 0) + 1

        rows = []
        for m in members:
            reg = regs.get(m.roll_number)
            student_name = _display_name(reg) if reg else m.roll_number
            same_utr = [r for r in by_utr.get((m.utr_reference or "").strip().lower(), []) if r != m.roll_number]
            haystack = " ".join([m.roll_number, student_name, m.payer_name or "", m.utr_reference or ""]).lower()
            if q and q not in haystack:
                continue
            rows.append({
                "rollNumber": m.roll_number,
                "studentName": student_name,
                "program": reg.program if reg else None,
                "semester": reg.current_semester if reg else None,
                "lastSeenAt": reg.last_seen_at.isoformat() if reg and reg.last_seen_at else None,
                "payerName": m.payer_name,
                "utrReference": m.utr_reference,
                # Another student used the same transaction ID: check before approving.
                "utrAlsoUsedBy": same_utr,
                "status": m.access_status,
                "requestedAt": m.requested_at.isoformat() if m.requested_at else None,
                "decidedAt": m.decided_at.isoformat() if m.decided_at else None,
                "friends": friends.get(m.roll_number, 0),
                "requestsSent": sent.get(m.roll_number, 0),
                "requestsReceived": received.get(m.roll_number, 0),
            })
        rows.sort(key=lambda r: r["requestedAt"] or "", reverse=(status != "pending"))
        return rows[:500]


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


def admin_grant(roll: str, payer_name: str | None = None) -> dict:
    """
    Approve a student directly. For people who paid and messaged on Instagram
    instead of using the form. The student must have logged in at least once.
    """
    roll = (roll or "").strip().upper()
    with SessionLocal() as session:
        if not roll or session.get(StudentRegistry, roll) is None:
            raise CircleError("No student with that roll number has logged in yet.", 404)
        member = session.get(CircleMember, roll)
        now = datetime.utcnow()
        if member is None:
            member = CircleMember(roll_number=roll, requested_at=now)
            session.add(member)
        name = " ".join((payer_name or "").split())[:_MAX_NAME]
        member.access_status = "approved"
        member.payer_name = name or member.payer_name or "Added by admin"
        member.decided_at = now
        session.commit()
    return {"rollNumber": roll, "status": "approved"}
