"""CMR-only Arcade scores and leaderboards.

CMR scores are stored by roll number, so each student is already one player.
The ordering, tie and saving rules are the same as ICFAI's
(services/arcade_ranking.py and services/score_validator.py).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, func
from sqlalchemy.orm import Session

from colleges.cmr.models import CmrGameScore, CmrStudentRegistry
from services.arcade_ranking import LEADERBOARD_SIZE, Standing, board_entry, clean_name, merge_standings
from services.score_validator import DUPLICATE_WINDOW_SECONDS, check_score_value, should_save

COLLEGE_ID = "cmr"


def _roll(roll_number: str) -> str:
    return (roll_number or "").strip().upper()


def _standings(game_name: str, session: Session) -> list[Standing]:
    bests = session.query(
        CmrGameScore.roll_number.label("roll_number"),
        func.max(CmrGameScore.score).label("best"),
    ).filter(CmrGameScore.game_name == game_name).group_by(CmrGameScore.roll_number).subquery()
    rows = session.query(bests.c.roll_number, bests.c.best, func.min(CmrGameScore.created_at)).join(
        CmrGameScore,
        and_(
            CmrGameScore.roll_number == bests.c.roll_number,
            CmrGameScore.score == bests.c.best,
            CmrGameScore.game_name == game_name,
        ),
    ).group_by(bests.c.roll_number, bests.c.best).all()
    return merge_standings(rows)


def _names(rolls: list[str], session: Session) -> dict[str, str | None]:
    if not rolls:
        return {}
    rows = session.query(CmrStudentRegistry.roll_number, CmrStudentRegistry.display_name).filter(
        CmrStudentRegistry.roll_number.in_(rolls),
    ).all()
    return {roll: clean_name(name, roll) for roll, name in rows}


def _mine(roll: str, ordered: list[Standing]) -> tuple[int, Standing] | None:
    return next(((i, s) for i, s in enumerate(ordered, start=1) if s.player == roll), None)


def submit_score(
    roll_number: str,
    display_name: str | None,
    game_name: str,
    score: int,
    session: Session,
) -> dict:
    check_score_value(game_name, score)
    roll = _roll(roll_number)
    now = datetime.now(timezone.utc)
    student = session.get(CmrStudentRegistry, roll)
    if student is None:
        student = CmrStudentRegistry(
            roll_number=roll,
            display_name=clean_name(display_name, roll) or roll,
            first_seen_at=now.replace(tzinfo=None),
            last_seen_at=now.replace(tzinfo=None),
        )
        session.add(student)
        session.flush()

    mine = session.query(CmrGameScore).filter(
        CmrGameScore.roll_number == roll,
        CmrGameScore.game_name == game_name,
    )
    best = mine.with_entities(func.max(CmrGameScore.score)).scalar()
    # cmr_game_scores.created_at has no time zone; it holds UTC.
    since_dup = (now - timedelta(seconds=DUPLICATE_WINDOW_SECONDS)).replace(tzinfo=None)
    since_hour = (now - timedelta(hours=1)).replace(tzinfo=None)
    sent_just_now = mine.filter(
        CmrGameScore.score == score,
        CmrGameScore.created_at >= since_dup,
    ).first() is not None
    runs_last_hour = mine.filter(CmrGameScore.created_at >= since_hour).count()

    saved = should_save(score, best, sent_just_now, runs_last_hour)
    if saved:
        session.add(CmrGameScore(
            roll_number=roll,
            game_name=game_name,
            score=score,
            created_at=now.replace(tzinfo=None),
        ))
        session.flush()

    rank, standing = _mine(roll, _standings(game_name, session))
    return {"score": score, "personal_best": standing.best, "rank": rank, "saved": saved}


def get_leaderboard(game_name: str, session: Session, roll_number: str | None = None) -> dict:
    ordered = _standings(game_name, session)
    top = ordered[:LEADERBOARD_SIZE]
    roll = _roll(roll_number or "")
    mine = _mine(roll, ordered) if roll else None
    names = _names([s.player for s in top] + ([mine[1].player] if mine else []), session)
    return {
        "entries": [board_entry(COLLEGE_ID, rank, s, names.get(s.player)) for rank, s in enumerate(top, start=1)],
        "user_entry": board_entry(COLLEGE_ID, mine[0], mine[1], names.get(mine[1].player)) if mine else None,
        "metadata": {"college_id": "cmr"},
    }


def get_personal_best(roll_number: str, game_name: str, session: Session) -> dict | None:
    result = _mine(_roll(roll_number), _standings(game_name, session))
    if result is None:
        return None
    rank, standing = result
    return {"score": standing.best, "rank": rank}
