"""
"Keep me signed in": saved sessions, automatic portal login renewal, and the
credential key guard.
"""
import requests
import pytest
from cryptography.fernet import Fernet
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import db.session as db_session_module
from colleges.contracts import PortalAuthenticationError, PortalNetworkError
from db.base import Base
from db.models.app_session import AppSession, EncryptionKeyCheck
from services import app_session_persistence, auth_service, credential_key_guard
from services import session_store as session_store_module
from services.crypto_service import CredentialCryptoService, credential_crypto_service


class FakeScraper:
    def __init__(self):
        self.session = requests.Session()
        self.on_authenticated = None
        self.logins = []
        self.login_error = None

    def login(self, roll_number, password):
        self.logins.append((roll_number, password))
        if self.login_error is not None:
            raise self.login_error
        self.session.cookies.set("ASP.NET_SessionId", "renewed-session", domain="", path="/")
        return {}


@pytest.fixture
def saved_db(monkeypatch, tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'sessions.db'}")
    Base.metadata.create_all(engine, tables=[AppSession.__table__, EncryptionKeyCheck.__table__])
    factory = sessionmaker(bind=engine)
    monkeypatch.setattr(db_session_module, "SessionLocal", factory)
    monkeypatch.setenv("SESSION_PERSISTENCE_ENABLED", "true")
    monkeypatch.setattr(app_session_persistence, "_build_scraper", lambda college_id: FakeScraper())
    # Run background saves inline so tests see them.
    monkeypatch.setattr(session_store_module.SessionStore, "_in_background", staticmethod(lambda f, *a: f(*a)))
    monkeypatch.setattr(credential_key_guard, "_status", "ok")
    return factory


def _new_session(store, keep_signed_in=True, password="portal-pass", college_id="icfai"):
    scraper = FakeScraper()
    scraper.session.cookies.set("ASP.NET_SessionId", "first-session", domain="", path="/")
    scraper.session.cookies.set("UserID", "24FMUCHH014059", domain="", path="/")
    return store.create(
        roll_number="24FMUCHH014059",
        scraper=scraper,
        user_name="Irfan Ansari",
        college_id=college_id,
        portal_login_id="24FMUCHH014059",
        encrypted_portal_password=credential_crypto_service.encrypt(password) if password else None,
        keep_signed_in=keep_signed_in,
    )


def test_session_survives_a_server_restart(saved_db):
    record = _new_session(session_store_module.SessionStore())
    restarted = session_store_module.SessionStore()  # empty memory, like after a restart
    restored = restarted.get(record.token)
    assert restored is not None
    assert restored.roll_number == "24FMUCHH014059"
    assert restored.user_name == "Irfan Ansari"
    assert restored.keep_signed_in is True
    assert restored.scraper.session.cookies.get("ASP.NET_SessionId") == "first-session"
    assert credential_crypto_service.decrypt(restored.encrypted_portal_password) == "portal-pass"


def test_only_a_hash_of_the_token_and_encrypted_secrets_are_stored(saved_db):
    record = _new_session(session_store_module.SessionStore())
    with saved_db() as db:
        row = db.query(AppSession).one()
    assert row.token_hash != record.token and len(row.token_hash) == 64
    assert "portal-pass" not in (row.encrypted_portal_password or "")
    assert "first-session" not in (row.encrypted_portal_cookies or "")


def test_keep_signed_in_session_lasts_and_extends_with_use(saved_db):
    store = session_store_module.SessionStore()
    record = _new_session(store)
    assert record.expires_at - record.created_at > 300 * 86400
    record.expires_at = record.created_at + 10
    assert store.get(record.token).expires_at - record.created_at > 300 * 86400


def test_password_is_not_saved_without_keep_signed_in(saved_db):
    record = _new_session(session_store_module.SessionStore(), keep_signed_in=False)
    restored = session_store_module.SessionStore().get(record.token)
    assert restored is not None and restored.encrypted_portal_password is None
    assert restored.expires_at - restored.created_at <= 86400


def test_password_is_not_saved_when_the_key_check_failed(saved_db, monkeypatch):
    monkeypatch.setattr(credential_key_guard, "_status", "mismatch")
    record = _new_session(session_store_module.SessionStore())
    restored = session_store_module.SessionStore().get(record.token)
    assert restored is not None and restored.encrypted_portal_password is None


def test_logout_deletes_the_saved_session_and_password(saved_db):
    store = session_store_module.SessionStore()
    record = _new_session(store)
    store.revoke(record.token)
    with saved_db() as db:
        assert db.query(AppSession).count() == 0
    assert session_store_module.SessionStore().get(record.token) is None


def _restored(saved_db, monkeypatch, **kwargs):
    record = _new_session(session_store_module.SessionStore(), **kwargs)
    store = session_store_module.SessionStore()
    monkeypatch.setattr(auth_service, "session_store", store)
    return store, store.get(record.token)


def test_expired_portal_login_is_renewed_with_the_saved_password(saved_db, monkeypatch):
    store, record = _restored(saved_db, monkeypatch)
    assert auth_service._try_refresh_portal_session(record) is True
    assert record.scraper.logins == [("24FMUCHH014059", "portal-pass")]
    # Old cookies are cleared first, as a normal login starts clean
    assert record.scraper.session.cookies.get("UserID") is None
    again = session_store_module.SessionStore().get(record.token)
    assert again.scraper.session.cookies.get("ASP.NET_SessionId") == "renewed-session"


def test_rejected_password_is_removed_and_the_student_logs_in_again(saved_db, monkeypatch):
    store, record = _restored(saved_db, monkeypatch)
    record.scraper.login_error = PortalAuthenticationError("wrong", code="INCORRECT_PASSWORD")
    assert auth_service._try_refresh_portal_session(record) is False
    assert record.encrypted_portal_password is None
    assert session_store_module.SessionStore().get(record.token).encrypted_portal_password is None


@pytest.mark.parametrize("error", [
    PortalNetworkError("portal down", code="PORTAL_UNREACHABLE"),
    PortalAuthenticationError("captcha", code="LOGIN_FAILED"),
])
def test_portal_trouble_keeps_the_student_signed_in(saved_db, monkeypatch, error):
    store, record = _restored(saved_db, monkeypatch)
    record.scraper.login_error = error
    with pytest.raises(PortalNetworkError):
        auth_service._try_refresh_portal_session(record)
    assert record.encrypted_portal_password is not None
    # Waits before trying the portal login again
    with pytest.raises(PortalNetworkError):
        auth_service._try_refresh_portal_session(record)
    assert len(record.scraper.logins) == 1


def test_session_check_stays_signed_in_when_the_portal_is_down(saved_db, monkeypatch):
    store, record = _restored(saved_db, monkeypatch)

    def portal_says_expired(**_kwargs):
        raise PortalAuthenticationError("expired", code="SESSION_EXPIRED")

    record.scraper.fetch_attendance_for_semester = portal_says_expired
    record.scraper.login_error = PortalNetworkError("portal down", code="PORTAL_UNREACHABLE")
    monkeypatch.setattr(auth_service, "_run_with_network_retry", lambda op, **_: op())
    result = auth_service.get_session_status(record.token)
    assert result["session_status"] == "unknown"
    assert store.get(record.token) is not None


def test_unreadable_saved_password_is_left_untouched(saved_db, monkeypatch):
    store, record = _restored(saved_db, monkeypatch)
    record.encrypted_portal_password = CredentialCryptoService(Fernet.generate_key().decode()).encrypt("x")
    locked = record.encrypted_portal_password
    assert auth_service._try_refresh_portal_session(record) is False
    assert record.encrypted_portal_password == locked
    assert record.scraper.logins == []


def test_key_check_detects_a_changed_key_and_changes_nothing(saved_db, monkeypatch):
    monkeypatch.setattr(credential_key_guard, "_status", "unchecked")
    server_key = CredentialCryptoService(Fernet.generate_key().decode())
    server_key.uses_dev_key_for_encryption = False
    monkeypatch.setattr(credential_key_guard, "credential_crypto_service", server_key)
    assert credential_key_guard.check_credential_key() == "ok"
    # Restarting with the same key still passes
    assert credential_key_guard.check_credential_key() == "ok"
    assert credential_key_guard.can_save_passwords()
    with saved_db() as db:
        stored = db.get(EncryptionKeyCheck, "credential").encrypted_value

    other_key = CredentialCryptoService(Fernet.generate_key().decode())
    other_key.uses_dev_key_for_encryption = False
    monkeypatch.setattr(credential_key_guard, "credential_crypto_service", other_key)
    assert credential_key_guard.check_credential_key() == "mismatch"
    assert not credential_key_guard.can_save_passwords()
    with saved_db() as db:
        assert db.get(EncryptionKeyCheck, "credential").encrypted_value == stored


def test_server_shutdown_keeps_delivered_logins(monkeypatch):
    import time
    from services import async_login_jobs as jobs_module
    monkeypatch.setenv("LOGIN_MAX_WORKERS", "1")
    monkeypatch.setenv("LOGIN_MAX_PENDING", "2")
    revoked = []
    monkeypatch.setattr(jobs_module.session_store, "revoke", revoked.append)
    manager = jobs_module.AsyncLoginJobManager()
    now = time.time()
    delivered = jobs_module.LoginJob(job_id="delivered", created_at=now, updated_at=now,
                                     status="success", data={"token": "student-token"})
    delivered.delivered_at = now
    unclaimed = jobs_module.LoginJob(job_id="unclaimed", created_at=now, updated_at=now,
                                     status="success", data={"token": "never-received"})
    manager._jobs.update({"delivered": delivered, "unclaimed": unclaimed})
    manager.shutdown()
    assert revoked == ["never-received"]
