"""add adaptive StudyMe compiler jobs and college scope
Revision ID: 20261217_0036
Revises: 20261216_0035
"""
from alembic import op
import sqlalchemy as sa
revision="20261217_0036"; down_revision="20261216_0035"; branch_labels=None; depends_on=None


def upgrade():
    with op.batch_alter_table("chapter_uploads") as b:
        b.add_column(sa.Column("college_id",sa.String(16),nullable=False,server_default="icfai")); b.create_index("ix_chapter_uploads_college_id",["college_id"]); b.create_index("ix_chapter_uploads_college_subject_chapter",["college_id","subject_id","chapter_key"])
    with op.batch_alter_table("course_handouts") as b:
        b.add_column(sa.Column("college_id",sa.String(16),nullable=False,server_default="icfai")); b.create_index("ix_course_handouts_college_id",["college_id"]); b.create_index("ix_course_handouts_college_subject_active",["college_id","subject_id","is_active"])
    upload_id_type=next((c["type"] for c in sa.inspect(op.get_bind()).get_columns("chapter_uploads") if c["name"]=="id"),sa.String(36))
    op.create_table("study_compilations",
        sa.Column("id",sa.String(36),primary_key=True), sa.Column("upload_id",upload_id_type,sa.ForeignKey("chapter_uploads.id",ondelete="CASCADE"),nullable=False), sa.Column("college_id",sa.String(16),nullable=False,server_default="icfai"),
        sa.Column("status",sa.String(24),nullable=False,server_default="waiting_legacy"), sa.Column("stage",sa.String(32),nullable=False,server_default="queued"), sa.Column("source_path",sa.String(512)), sa.Column("source_document",sa.JSON()), sa.Column("chapter_map",sa.JSON()),
        sa.Column("compiled_topics",sa.JSON(),nullable=False), sa.Column("topic_states",sa.JSON(),nullable=False), sa.Column("normalization_results",sa.JSON(),nullable=False), sa.Column("diagnostics",sa.JSON(),nullable=False), sa.Column("publish_report",sa.JSON(),nullable=False), sa.Column("compiler_version",sa.String(32),nullable=False,server_default="adaptive-v1"),
        sa.Column("attempts",sa.Integer(),nullable=False,server_default="0"), sa.Column("max_attempts",sa.Integer(),nullable=False,server_default="3"), sa.Column("progress_current",sa.Integer(),nullable=False,server_default="0"), sa.Column("progress_total",sa.Integer(),nullable=False,server_default="0"), sa.Column("last_error",sa.Text()),
        sa.Column("scheduled_at",sa.DateTime(),nullable=False), sa.Column("heartbeat_at",sa.DateTime()), sa.Column("started_at",sa.DateTime()), sa.Column("completed_at",sa.DateTime()), sa.Column("created_at",sa.DateTime(),nullable=False), sa.Column("updated_at",sa.DateTime(),nullable=False))
    op.create_index("ix_study_compilations_upload_id","study_compilations",["upload_id"],unique=True); op.create_index("ix_study_compilations_college_id","study_compilations",["college_id"]); op.create_index("ix_study_compilations_status","study_compilations",["status"]); op.create_index("ix_study_compilations_scheduled_at","study_compilations",["scheduled_at"]); op.create_index("ix_study_compilations_queue","study_compilations",["status","scheduled_at"])


def downgrade():
    for name in ["ix_study_compilations_queue","ix_study_compilations_scheduled_at","ix_study_compilations_status","ix_study_compilations_college_id","ix_study_compilations_upload_id"]: op.drop_index(name,table_name="study_compilations")
    op.drop_table("study_compilations")
    with op.batch_alter_table("course_handouts") as b: b.drop_index("ix_course_handouts_college_subject_active"); b.drop_index("ix_course_handouts_college_id"); b.drop_column("college_id")
    with op.batch_alter_table("chapter_uploads") as b: b.drop_index("ix_chapter_uploads_college_subject_chapter"); b.drop_index("ix_chapter_uploads_college_id"); b.drop_column("college_id")
