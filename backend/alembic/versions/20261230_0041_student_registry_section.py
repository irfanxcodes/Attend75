"""add section and section_semester to student_registry

Revision ID: 20261230_0041
Revises: 20261225_0040
Create Date: 2026-12-30

Additive only: two nullable columns. They fill in as students open the app.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261230_0041"
down_revision = "20261225_0040"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("student_registry", sa.Column("section", sa.String(32), nullable=True))
    op.add_column("student_registry", sa.Column("section_semester", sa.String(64), nullable=True))


def downgrade() -> None:
    op.drop_column("student_registry", "section_semester")
    op.drop_column("student_registry", "section")
