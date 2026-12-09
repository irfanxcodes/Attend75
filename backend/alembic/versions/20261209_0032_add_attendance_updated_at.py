"""add student_registry.attendance_updated_at
Revision ID: 20261209_0032
Revises: 20261209_0031
Create Date: 2026-12-09

Records when each student's saved attendance % was last refreshed. Existing
rows start from last_seen_at, the last time we know a login saved a number.
"""
from alembic import op
import sqlalchemy as sa

revision = '20261209_0032'
down_revision = '20261209_0031'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('student_registry', sa.Column('attendance_updated_at', sa.DateTime(), nullable=True))
    op.execute(
        "UPDATE student_registry SET attendance_updated_at = last_seen_at "
        "WHERE last_attendance_percent IS NOT NULL"
    )


def downgrade() -> None:
    op.drop_column('student_registry', 'attendance_updated_at')
