"""create notice_baselines table
Revision ID: 20261209_0030
Revises: 20261208_0029
Create Date: 2026-12-09

Stores each student's one-time "newest 5 notices" starting point.
"""
from alembic import op
import sqlalchemy as sa

revision = '20261209_0030'
down_revision = '20261208_0029'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'notice_baselines',
        sa.Column('roll_number', sa.String(32), primary_key=True),
        sa.Column('baseline_notice_id', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False, server_default=sa.text('CURRENT_TIMESTAMP')),
    )


def downgrade() -> None:
    op.drop_table('notice_baselines')
