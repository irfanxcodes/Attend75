"""create career_profiles table

Revision ID: 20260829_0027
Revises: 20260824_0026
Create Date: 2026-08-29

Restored on 2026-12-08. The career feature and this file were removed on
2026-10-18, but the production database still records this revision in
alembic_version, so `alembic current` / `alembic upgrade` failed with
"Can't locate revision identified by '20260829_0027'". The table still exists
in production; upgrade() skips it when present.
"""
from alembic import op
import sqlalchemy as sa

revision = '20260829_0027'
down_revision = '20260824_0026'
branch_labels = None
depends_on = None


def upgrade() -> None:
    if sa.inspect(op.get_bind()).has_table('career_profiles'):
        return
    op.create_table(
        'career_profiles',
        sa.Column('roll_number', sa.String(32), primary_key=True, nullable=False),
        sa.Column('chosen_track_slug', sa.String(64), nullable=True),
        sa.Column('chosen_track_label', sa.String(255), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table('career_profiles')
