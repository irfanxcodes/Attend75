"""create dashboard_posts (club events and messages for the dashboard slot)

Revision ID: 20261225_0040
Revises: 20261223_0039
Create Date: 2026-12-25

Additive only: one new table, no changes to existing rows.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261225_0040"
down_revision = "20261223_0039"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "dashboard_posts",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("college_id", sa.String(16), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("club", sa.String(60), nullable=True),
        sa.Column("title", sa.String(80), nullable=True),
        sa.Column("event_date", sa.Date(), nullable=True),
        sa.Column("start_time", sa.String(5), nullable=True),
        sa.Column("end_time", sa.String(5), nullable=True),
        sa.Column("place", sa.String(60), nullable=True),
        sa.Column("details", sa.Text(), nullable=True),
        sa.Column("show_until", sa.DateTime(), nullable=True),
        sa.Column("text", sa.Text(), nullable=True),
        sa.Column("anonymous", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("author_name", sa.String(120), nullable=True),
        sa.Column("author_roll", sa.String(40), nullable=True),
        sa.Column("author_key", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("decided_at", sa.DateTime(), nullable=True),
        sa.Column("removed_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_dashboard_posts_board", "dashboard_posts", ["college_id", "kind", "status"])
    op.create_index("ix_dashboard_posts_author_time", "dashboard_posts", ["author_key", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_dashboard_posts_author_time", table_name="dashboard_posts")
    op.drop_index("ix_dashboard_posts_board", table_name="dashboard_posts")
    op.drop_table("dashboard_posts")
