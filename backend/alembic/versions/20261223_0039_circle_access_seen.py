"""add access_seen_at to circle_members and cmr_circle_members

Revision ID: 20261223_0039
Revises: 20261222_0038
Create Date: 2026-12-23

Additive: one nullable column per table. Students who already have access
are marked as having seen it, so only grants from now on show the
"Friend Circle unlocked" notice.
"""
from alembic import op
import sqlalchemy as sa


revision = "20261223_0039"
down_revision = "20261222_0038"
branch_labels = None
depends_on = None

_TABLES = ("circle_members", "cmr_circle_members")


def upgrade() -> None:
    for table in _TABLES:
        op.add_column(table, sa.Column("access_seen_at", sa.DateTime(), nullable=True))
        op.execute(
            f"UPDATE {table} SET access_seen_at = CURRENT_TIMESTAMP WHERE access_status = 'approved'"
        )


def downgrade() -> None:
    for table in _TABLES:
        op.drop_column(table, "access_seen_at")
