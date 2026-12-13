"""tag shared analytics rows with the college they came from
Revision ID: 20261213_0034
Revises: 20261210_0033
Create Date: 2026-12-13

feature_usage_events, user_ratings and feedback_entries are written by
students of every college. Without a college column the admin console cannot
show IBS and CMR numbers separately.

Existing rows become 'icfai'. Before this migration CMR had launched with one
student and no CMR roll number appeared in either table, so that is correct
for every attributable row.
"""

from alembic import op
import sqlalchemy as sa

revision = "20261213_0034"
down_revision = "20261210_0033"
branch_labels = None
depends_on = None

_TABLES = ("feature_usage_events", "user_ratings", "feedback_entries")


def upgrade() -> None:
    for table in _TABLES:
        op.add_column(
            table,
            sa.Column("college_id", sa.String(16), nullable=False, server_default="icfai"),
        )
        op.create_index(f"ix_{table}_college_id", table, ["college_id"])


def downgrade() -> None:
    for table in _TABLES:
        op.drop_index(f"ix_{table}_college_id", table_name=table)
        op.drop_column(table, "college_id")
