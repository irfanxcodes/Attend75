from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from db.models.background_fetch_state import BackgroundFetchState
from services import background_fetcher

IST = timezone(timedelta(hours=5, minutes=30))


class _FakeQuery:
    def __init__(self, result):
        self._result = result

    def join(self, *_args, **_kwargs):
        return self

    def filter(self, *_args, **_kwargs):
        return self

    def all(self):
        return self._result

    def one_or_none(self):
        return self._result


class _FakeDbSession:
    """SessionLocal() stand-in: the credential rows first, then one fetch state per row."""

    def __init__(self, rows, states):
        self._rows = rows
        self._states = iter(states)

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False

    def query(self, *entities):
        if entities and entities[0] is BackgroundFetchState:
            return _FakeQuery(next(self._states))
        return _FakeQuery(self._rows)


def test_as_utc_treats_naive_values_as_utc():
    assert background_fetcher._as_utc(None) is None
    assert background_fetcher._as_utc(datetime(2026, 7, 1, 12, 0)) == datetime(2026, 7, 1, 12, 0, tzinfo=timezone.utc)
    converted = background_fetcher._as_utc(datetime(2026, 7, 1, 17, 30, tzinfo=IST))
    assert converted == datetime(2026, 7, 1, 12, 0, tzinfo=timezone.utc)
    assert converted.tzinfo == timezone.utc


def test_eligible_students_sort_mixed_naive_aware_and_never_fetched(monkeypatch):
    now = datetime.now(timezone.utc)
    naive = lambda value: value.replace(tzinfo=None)  # noqa: E731 - SQLite returns naive UTC
    rows = [(roll, f"enc-{roll}", "valid") for roll in ("AWARE", "NEVER", "NAIVE", "PAUSED")]
    states = [
        # PostgreSQL timestamptz: aware, possibly in a non-UTC offset
        SimpleNamespace(last_fetch_at=(now - timedelta(hours=1)).astimezone(IST), next_eligible_at=now - timedelta(hours=1)),
        None,  # never fetched -> sorts first
        SimpleNamespace(last_fetch_at=naive(now - timedelta(hours=2)), next_eligible_at=naive(now - timedelta(hours=2))),
        # Paused until later; the naive value must still be compared, not crash
        SimpleNamespace(last_fetch_at=naive(now - timedelta(hours=3)), next_eligible_at=naive(now + timedelta(hours=5))),
    ]
    monkeypatch.setattr(background_fetcher, "SessionLocal", lambda: _FakeDbSession(rows, states))

    eligible = background_fetcher.get_eligible_students()

    assert [student["roll_number"] for student in eligible] == ["NEVER", "NAIVE", "AWARE"]
