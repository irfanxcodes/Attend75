"""
Attend75 sessions saved in the database.

The live session store is in memory, so a server restart used to log every
student out. Each session is also saved here and loaded back when the server
does not have it in memory.

Only a SHA-256 hash of the session token is stored, never the token itself.
Portal cookies and (for "Keep me signed in") the portal password are
encrypted with CREDENTIAL_ENCRYPTION_KEY. Logging out deletes the row.
"""
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from db.base import Base


class AppSession(Base):
    __tablename__ = "app_sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    roll_number: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    college_id: Mapped[str] = mapped_column(String(16), nullable=False)
    portal_login_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    user_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    photo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    program_sn: Mapped[str | None] = mapped_column(String(64), nullable=True)
    program_full: Mapped[str | None] = mapped_column(String(255), nullable=True)
    selected_semester_label: Mapped[str | None] = mapped_column(String(64), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(Text, nullable=True)
    keep_signed_in: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Fernet tokens (see services/crypto_service.py)
    encrypted_portal_cookies: Mapped[str | None] = mapped_column(Text, nullable=True)
    encrypted_portal_password: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
    last_used_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)

    __table_args__ = (Index("ix_app_sessions_expires_at", "expires_at"),)


class EncryptionKeyCheck(Base):
    """
    A known value encrypted with the credential key when it was first used.

    At startup the server decrypts it. If that fails, the key in the server
    settings is not the key the saved passwords were locked with, so saving
    passwords is switched off and nothing already saved is changed.
    """

    __tablename__ = "encryption_key_checks"

    name: Mapped[str] = mapped_column(String(32), primary_key=True)
    encrypted_value: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
