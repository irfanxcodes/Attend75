"""create app_sessions and encryption_key_checks

Revision ID: 20261222_0038
Revises: 20261221_0037
Create Date: 2026-12-22

Additive only: two new tables, no changes to existing rows.
- app_sessions: Attend75 sessions saved so restarts don't log students out.
- encryption_key_checks: detects a changed CREDENTIAL_ENCRYPTION_KEY.
"""
from alembic import op
import sqlalchemy as sa


revision = "20261222_0038"
down_revision = "20261221_0037"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "app_sessions",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("roll_number", sa.String(40), nullable=False),
        sa.Column("college_id", sa.String(16), nullable=False),
        sa.Column("portal_login_id", sa.String(64), nullable=True),
        sa.Column("user_name", sa.String(255), nullable=True),
        sa.Column("photo_url", sa.Text(), nullable=True),
        sa.Column("program_sn", sa.String(64), nullable=True),
        sa.Column("program_full", sa.String(255), nullable=True),
        sa.Column("selected_semester_label", sa.String(64), nullable=True),
        sa.Column("user_agent", sa.Text(), nullable=True),
        sa.Column("keep_signed_in", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("encrypted_portal_cookies", sa.Text(), nullable=True),
        sa.Column("encrypted_portal_password", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("last_used_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_app_sessions_roll_number", "app_sessions", ["roll_number"])
    op.create_index("ix_app_sessions_expires_at", "app_sessions", ["expires_at"])
    op.create_table(
        "encryption_key_checks",
        sa.Column("name", sa.String(32), primary_key=True),
        sa.Column("encrypted_value", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
    )


def downgrade() -> None:
    op.drop_table("encryption_key_checks")
    op.drop_index("ix_app_sessions_expires_at", table_name="app_sessions")
    op.drop_index("ix_app_sessions_roll_number", table_name="app_sessions")
    op.drop_table("app_sessions")
