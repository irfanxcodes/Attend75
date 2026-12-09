"""create attendance circle tables
Revision ID: 20261209_0031
Revises: 20261209_0030
Create Date: 2026-12-09
"""
from alembic import op
import sqlalchemy as sa

revision = '20261209_0031'
down_revision = '20261209_0030'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'circle_members',
        sa.Column('roll_number', sa.String(32), primary_key=True),
        sa.Column('access_status', sa.String(16), nullable=False, server_default='pending'),
        sa.Column('payer_name', sa.String(120), nullable=True),
        sa.Column('utr_reference', sa.String(100), nullable=True),
        sa.Column('share_attendance', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('requested_at', sa.DateTime(), nullable=False, server_default=sa.text('CURRENT_TIMESTAMP')),
        sa.Column('decided_at', sa.DateTime(), nullable=True),
    )
    op.create_table(
        'circle_friendships',
        sa.Column('id', sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column('requester', sa.String(32), nullable=False),
        sa.Column('addressee', sa.String(32), nullable=False),
        sa.Column('status', sa.String(16), nullable=False, server_default='pending'),
        sa.Column('created_at', sa.DateTime(), nullable=False, server_default=sa.text('CURRENT_TIMESTAMP')),
        sa.UniqueConstraint('requester', 'addressee', name='uq_circle_friendship'),
    )
    op.create_index('ix_circle_friendships_requester', 'circle_friendships', ['requester'])
    op.create_index('ix_circle_friendships_addressee', 'circle_friendships', ['addressee'])


def downgrade() -> None:
    op.drop_table('circle_friendships')
    op.drop_table('circle_members')
