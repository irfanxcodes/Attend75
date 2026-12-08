"""merge the career (20260829_0027) and support-contributions (20250129_0028) branches

Revision ID: 20261208_0029
Revises: 20260829_0027, 20250129_0028
Create Date: 2026-12-08

Both 0027 revisions branch from 20260824_0026, and production has both
applied. This merge gives Alembic a single head again. No schema changes.
"""

revision = '20261208_0029'
down_revision = ('20260829_0027', '20250129_0028')
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
