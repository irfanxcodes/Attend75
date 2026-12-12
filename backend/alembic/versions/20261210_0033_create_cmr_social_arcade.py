"""create isolated CMR social and Arcade tables
Revision ID: 20261210_0033
Revises: 20261209_0032
Create Date: 2026-12-10

This migration is additive. It does not alter or copy any ICFAI rows.
"""

from alembic import op
import sqlalchemy as sa

revision = "20261210_0033"
down_revision = "20261209_0032"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "cmr_student_registry",
        sa.Column("roll_number", sa.String(32), primary_key=True),
        sa.Column("display_name", sa.String(255), nullable=True),
        sa.Column("program", sa.String(255), nullable=True),
        sa.Column("current_semester", sa.String(64), nullable=True),
        sa.Column("section", sa.String(64), nullable=True),
        sa.Column("first_seen_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("last_seen_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("login_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("last_attendance_percent", sa.Float(), nullable=True),
        sa.Column("attendance_updated_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_cmr_student_registry_program", "cmr_student_registry", ["program"])
    op.create_index("ix_cmr_student_registry_semester", "cmr_student_registry", ["current_semester"])
    op.create_index("ix_cmr_student_registry_section", "cmr_student_registry", ["section"])

    op.create_table(
        "cmr_circle_members",
        sa.Column(
            "roll_number",
            sa.String(32),
            sa.ForeignKey("cmr_student_registry.roll_number", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("access_status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("payer_name", sa.String(120), nullable=True),
        sa.Column("utr_reference", sa.String(100), nullable=True),
        sa.Column("requested_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("decided_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "cmr_circle_friendships",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "requester",
            sa.String(32),
            sa.ForeignKey("cmr_student_registry.roll_number", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "addressee",
            sa.String(32),
            sa.ForeignKey("cmr_student_registry.roll_number", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.UniqueConstraint("requester", "addressee", name="uq_cmr_circle_friendship"),
    )
    op.create_index(
        "ix_cmr_circle_requester_status",
        "cmr_circle_friendships",
        ["requester", "status"],
    )
    op.create_index(
        "ix_cmr_circle_addressee_status",
        "cmr_circle_friendships",
        ["addressee", "status"],
    )

    op.create_table(
        "cmr_game_scores",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "roll_number",
            sa.String(32),
            sa.ForeignKey("cmr_student_registry.roll_number", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("game_name", sa.String(50), nullable=False),
        sa.Column("score", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
    )
    op.create_index(
        "ix_cmr_game_scores_leaderboard",
        "cmr_game_scores",
        ["game_name", "score"],
    )
    op.create_index(
        "ix_cmr_game_scores_personal",
        "cmr_game_scores",
        ["roll_number", "game_name"],
    )


def downgrade() -> None:
    op.drop_table("cmr_game_scores")
    op.drop_table("cmr_circle_friendships")
    op.drop_table("cmr_circle_members")
    op.drop_table("cmr_student_registry")
