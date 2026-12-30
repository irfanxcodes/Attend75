"""remove CMR College data

Revision ID: 20261231_0042
Revises: 20261230_0041
Create Date: 2026-12-31

CMR was never opened to students and is removed from the app. This drops the
CMR-only tables and deletes every row tagged with college_id = 'cmr' in the
shared tables. ICFAI rows are never touched: each delete is filtered on
college_id = 'cmr' and nothing else.

Idempotent: tables and columns that do not exist are skipped, so it is safe on
a fresh database and safe to run twice.

The data is intentionally not restorable. downgrade() does nothing, so
downgrading past this revision is unsupported.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261231_0042"
down_revision = "20261230_0041"
branch_labels = None
depends_on = None

_CMR_TABLES = (
    "cmr_game_scores",
    "cmr_circle_friendships",
    "cmr_circle_members",
    "cmr_student_registry",
)

# Shared tables that carry a college_id column.
_SHARED_TABLES = (
    "app_sessions",
    "dashboard_posts",
    "feature_usage_events",
    "feedback_entries",
    "user_ratings",
    "chapter_uploads",
    "course_handouts",
    "study_compilations",
)


def _has_column(inspector, table: str, column: str) -> bool:
    return table in inspector.get_table_names() and any(
        item["name"] == column for item in inspector.get_columns(table)
    )


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    # City Clash: remove CMR explorers together with their visits and quest
    # claims. Deleted explicitly because SQLite does not enforce ON DELETE CASCADE.
    if "city_players" in tables and _has_column(inspector, "city_players", "college_id"):
        cmr_players = "SELECT id FROM city_players WHERE college_id = 'cmr'"
        for dependent in ("city_visits", "city_quest_claims"):
            if dependent in tables:
                bind.execute(sa.text(f"DELETE FROM {dependent} WHERE player_id IN ({cmr_players})"))
        bind.execute(sa.text("DELETE FROM city_players WHERE college_id = 'cmr'"))

    for table in _SHARED_TABLES:
        if _has_column(inspector, table, "college_id"):
            bind.execute(sa.text(f"DELETE FROM {table} WHERE college_id = 'cmr'"))

    for table in _CMR_TABLES:
        if table in tables:
            op.drop_table(table)


def downgrade() -> None:
    # Deleted CMR data cannot be restored.
    pass
