"""
conftest.py — makes backend/ the root for all test imports.
Ensures `services`, `db`, `models`, etc. are importable from tests/.

Tests always run against a throw-away SQLite database. Some tests delete all
rows from tables they use, so they must never touch backend/attend75.db or a
DATABASE_URL loaded from .env. Set ATTEND75_TEST_DATABASE_URL to use a
different test database on purpose.
"""
import os
import sys
import tempfile

_test_db_dir = tempfile.mkdtemp(prefix="attend75-tests-")
os.environ["DATABASE_URL"] = (
    os.environ.get("ATTEND75_TEST_DATABASE_URL")
    or f"sqlite:///{os.path.join(_test_db_dir, 'attend75_test.db')}"
)

# Add the backend directory to sys.path so test files can import
# services, db, models, etc. without any package prefix.
sys.path.insert(0, os.path.dirname(__file__))
