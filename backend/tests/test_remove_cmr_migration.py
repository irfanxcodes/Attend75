"""The CMR removal migration deletes CMR data and never touches ICFAI rows."""
import importlib.util
from pathlib import Path

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect


def _load_migration():
    path = next(Path(__file__).resolve().parents[1].joinpath("alembic", "versions").glob("*_0042_remove_cmr.py"))
    spec = importlib.util.spec_from_file_location("remove_cmr_migration", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _run(engine, migration):
    with engine.begin() as connection:
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()


def _seed(engine):
    with engine.begin() as c:
        for table in ("cmr_game_scores", "cmr_circle_friendships", "cmr_circle_members", "cmr_student_registry"):
            c.execute(sa.text(f"CREATE TABLE {table} (id INTEGER PRIMARY KEY)"))
        c.execute(sa.text("CREATE TABLE city_players (id INTEGER PRIMARY KEY, college_id TEXT)"))
        c.execute(sa.text("CREATE TABLE city_visits (id INTEGER PRIMARY KEY, player_id INTEGER)"))
        c.execute(sa.text("CREATE TABLE city_quest_claims (id INTEGER PRIMARY KEY, player_id INTEGER)"))
        c.execute(sa.text("CREATE TABLE feedback_entries (id TEXT PRIMARY KEY, college_id TEXT)"))
        c.execute(sa.text("INSERT INTO city_players VALUES (1, 'icfai'), (2, 'cmr')"))
        c.execute(sa.text("INSERT INTO city_visits VALUES (1, 1), (2, 2)"))
        c.execute(sa.text("INSERT INTO city_quest_claims VALUES (1, 1), (2, 2)"))
        c.execute(sa.text("INSERT INTO feedback_entries VALUES ('a', 'icfai'), ('b', 'cmr'), ('c', 'icfai')"))


def test_removes_cmr_tables_and_rows_and_keeps_icfai(tmp_path):
    migration = _load_migration()
    assert migration.down_revision == "20261230_0041"
    engine = create_engine(f"sqlite:///{tmp_path / 'remove_cmr.db'}")
    _seed(engine)

    _run(engine, migration)

    tables = set(inspect(engine).get_table_names())
    assert not {t for t in tables if t.startswith("cmr_")}
    with engine.connect() as c:
        assert c.execute(sa.text("SELECT id FROM city_players")).scalars().all() == [1]
        assert c.execute(sa.text("SELECT id FROM city_visits")).scalars().all() == [1]
        assert c.execute(sa.text("SELECT id FROM city_quest_claims")).scalars().all() == [1]
        assert sorted(c.execute(sa.text("SELECT id FROM feedback_entries")).scalars().all()) == ["a", "c"]


def test_is_safe_to_run_twice_and_on_a_database_without_cmr(tmp_path):
    migration = _load_migration()
    engine = create_engine(f"sqlite:///{tmp_path / 'fresh.db'}")
    _run(engine, migration)          # nothing exists yet
    _seed(engine)
    _run(engine, migration)
    _run(engine, migration)          # second run changes nothing
    with engine.connect() as c:
        assert c.execute(sa.text("SELECT COUNT(*) FROM feedback_entries")).scalar() == 2
