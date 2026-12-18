"""Persistent jobs and publish-gated artifacts for adaptive StudyMe lessons."""
import uuid
from datetime import datetime
from sqlalchemy import Column, DateTime, ForeignKey, Integer, JSON, String, Text
from db.base import Base


def _new_uuid(): return str(uuid.uuid4())


class StudyCompilation(Base):
    __tablename__ = "study_compilations"
    id = Column(String(36), primary_key=True, default=_new_uuid)
    upload_id = Column(String(36), ForeignKey("chapter_uploads.id", ondelete="CASCADE"), nullable=False, unique=True, index=True)
    college_id = Column(String(16), nullable=False, default="icfai", index=True)
    status = Column(String(24), nullable=False, default="waiting_legacy", index=True)
    stage = Column(String(32), nullable=False, default="queued")
    source_path = Column(String(512), nullable=True)
    source_document = Column(JSON, nullable=True)
    chapter_map = Column(JSON, nullable=True)
    compiled_topics = Column(JSON, nullable=False, default=dict)
    topic_states = Column(JSON, nullable=False, default=dict)
    normalization_results = Column(JSON, nullable=False, default=dict)
    diagnostics = Column(JSON, nullable=False, default=dict)
    publish_report = Column(JSON, nullable=False, default=dict)
    compiler_version = Column(String(32), nullable=False, default="adaptive-v1")
    attempts = Column(Integer, nullable=False, default=0)
    max_attempts = Column(Integer, nullable=False, default=3)
    progress_current = Column(Integer, nullable=False, default=0)
    progress_total = Column(Integer, nullable=False, default=0)
    last_error = Column(Text, nullable=True)
    scheduled_at = Column(DateTime, nullable=False, default=datetime.utcnow, index=True)
    heartbeat_at = Column(DateTime, nullable=True)
    started_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)
