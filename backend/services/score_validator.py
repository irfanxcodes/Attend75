"""Score rules for the Arcade, shared by the ICFAI and CMR leaderboards.

A score is rejected only when it can't be real: an unknown game, a score of
zero or less, or more than the game's ceiling. Everything else gets a
response with the player's best and rank, so the game-over screen is never
left without a result.

Two kinds of score are answered without saving a new row:
- the same score for the same game again within a few seconds, which is one
  run sent twice (a double tap or a retry), and
- more than ``HOURLY_RATE_LIMIT`` runs of one game in an hour, unless the
  score beats the player's best. A new best is always saved, so a busy
  player's leaderboard entry never falls behind.
"""

# --- Configuration ---

REGISTERED_GAMES: set[str] = {"flappy", "pacman", "stack", "geodash", "snake", "higherorlower"}

GAME_MAX_SCORES: dict[str, int] = {
    "flappy": 999,
    "pacman": 999999,  # scores scale with levels; real players regularly exceed 50k — cap at anti-cheat ceiling
    "stack": 200,
    "geodash": 99999,  # score = floor(dist/10), unbounded run — cap at a generous anti-cheat ceiling
    "snake": 9999,     # matches frontend maxScore cap
    "higherorlower": 9999,  # one point per correct guess; 9999 is a generous anti-cheat ceiling
}

# The same score again within this many seconds is treated as the same run.
DUPLICATE_WINDOW_SECONDS: int = 5
# Runs of one game per player per hour that are saved; later runs that are not
# a new best are answered without being stored. Quick games such as Flappy Bird
# can end every few seconds, so this is set well above a normal session.
HOURLY_RATE_LIMIT: int = 240


# --- Exception ---


class ScoreValidationError(Exception):
    """Raised when a score submission fails validation."""

    def __init__(self, status_code: int, error_code: str, message: str) -> None:
        self.status_code = status_code
        self.error_code = error_code
        self.message = message
        super().__init__(message)


# --- Rules ---


def check_score_value(game_name: str, score: int) -> None:
    """Reject scores that can't be real. Raises ScoreValidationError."""
    if game_name not in REGISTERED_GAMES:
        raise ScoreValidationError(
            status_code=404,
            error_code="GAME_NOT_FOUND",
            message=f"Game '{game_name}' is not registered.",
        )
    if score <= 0:
        raise ScoreValidationError(
            status_code=422,
            error_code="INVALID_SCORE",
            message="Score must be a positive integer.",
        )
    max_score = GAME_MAX_SCORES.get(game_name)
    if max_score is not None and score > max_score:
        raise ScoreValidationError(
            status_code=422,
            error_code="SCORE_TOO_HIGH",
            message=f"Score {score} exceeds the maximum allowed ({max_score}) for '{game_name}'.",
        )


def should_save(score: int, best: int | None, sent_just_now: bool, runs_last_hour: int) -> bool:
    """Whether a valid score is stored as a new run (see the module docstring)."""
    if sent_just_now:
        return False
    if runs_last_hour >= HOURLY_RATE_LIMIT and best is not None and score <= best:
        return False
    return True
