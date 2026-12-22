"""
Regression tests for errors seen in the production logs (Dec 2026).
"""
from datetime import date, datetime, timedelta
from types import SimpleNamespace

import pytest
from cryptography.fernet import Fernet
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker


# ── Background fetch: status values must fit VARCHAR(16) ────────────────────

def test_stored_fetch_status_fits_column():
    from services.background_fetcher import _stored_status
    for status in ("success", "transient_failure", "invalid_credentials"):
        assert len(_stored_status(status)) <= 16


def test_undecryptable_password_is_left_untouched(monkeypatch):
    # A password the server's key can't read means the key changed; the saved
    # password must survive so it works again once the right key is back.
    import services.background_fetcher as bf
    marked = []
    monkeypatch.setattr(bf, "_mark_credential_invalid", marked.append)
    result = bf.process_single_fetch("24FMUCHH000001", "not-a-valid-token")
    assert result["status"] == "invalid_credentials"
    assert marked == []


# ── Encryption keys ─────────────────────────────────────────────────────────

def test_new_key_still_reads_dev_key_data_and_rotates():
    from services.crypto_service import CredentialCryptoService
    dev = CredentialCryptoService(key=None)
    token = dev.encrypt("secret")
    new_key = Fernet.generate_key().decode()
    svc = CredentialCryptoService(key=new_key)
    assert not svc.uses_dev_key_for_encryption
    assert svc.decrypt(token) == "secret"
    rotated = svc.rotate(token)
    assert Fernet(new_key.encode()).decrypt(rotated.encode()) == b"secret"


def test_unreadable_token_raises_crypto_error():
    from services.crypto_service import CredentialCryptoError, CredentialCryptoService
    other = Fernet(Fernet.generate_key()).encrypt(b"x").decode()
    with pytest.raises(CredentialCryptoError):
        CredentialCryptoService(key=Fernet.generate_key().decode()).decrypt(other)


# ── Firebase uses the bundled service-account file ─────────────────────────

def test_firebase_defaults_to_bundled_service_account(monkeypatch, tmp_path):
    import services.firebase_auth_service as fas
    monkeypatch.delenv("FIREBASE_SERVICE_ACCOUNT_FILE", raising=False)
    monkeypatch.delenv("GOOGLE_APPLICATION_CREDENTIALS", raising=False)
    path = fas._resolve_credentials_path()
    from pathlib import Path
    default = Path(fas.__file__).resolve().parent.parent / "firebase-service-account.json"
    assert path == (str(default) if default.exists() else None)


def test_firebase_skips_service_account_for_another_project(monkeypatch, tmp_path):
    import json
    import services.firebase_auth_service as fas
    monkeypatch.delenv("FIREBASE_SERVICE_ACCOUNT_FILE", raising=False)
    monkeypatch.delenv("GOOGLE_APPLICATION_CREDENTIALS", raising=False)
    key_file = tmp_path / "firebase-service-account.json"
    key_file.write_text(json.dumps({"type": "service_account", "project_id": "attend75-7914d"}))
    assert fas._resolve_credentials_path("attend75-534c2", key_file) is None
    assert fas._resolve_credentials_path("attend75-7914d", key_file) == str(key_file)
    assert fas._resolve_credentials_path(None, key_file) == str(key_file)


# ── Marks: an unfollowed redirect to login is a login redirect ──────────────

def test_unfollowed_login_redirect_detected():
    from scrapers.portal_scraper import PortalScraper
    scraper = PortalScraper.__new__(PortalScraper)
    moved = SimpleNamespace(status_code=302, headers={},
                            text='<h2>Object moved to <a href="%2fsz%2flogin.aspx">here</a>.</h2>')
    assert scraper._is_unfollowed_login_redirect(moved, moved.text)
    ok = SimpleNamespace(status_code=200, headers={}, text="<table></table>")
    assert not scraper._is_unfollowed_login_redirect(ok, ok.text)
    other = SimpleNamespace(status_code=302, headers={"Location": "/sz/Index.aspx"}, text="")
    assert not scraper._is_unfollowed_login_redirect(other, "")


# ── Database-backed tests ───────────────────────────────────────────────────

@pytest.fixture
def db(monkeypatch, tmp_path):
    from db.models.notice import Notice
    from db.models.user_notice import UserNotice
    from db.models.push_subscription import PushSubscription
    engine = create_engine(f"sqlite:///{tmp_path / 'prod_fixes.db'}",
                           connect_args={"check_same_thread": False})
    for model in (Notice, UserNotice, PushSubscription):
        model.__table__.create(engine, checkfirst=True)
    Session = sessionmaker(bind=engine)
    import services.notice_service as notice_service
    import services.notice_scheduler as notice_scheduler
    import services.subscription_manager as subscription_manager
    for module in (notice_service, notice_scheduler, subscription_manager):
        monkeypatch.setattr(module, "SessionLocal", Session)
    return Session


def _notice(nid, status="done", updated=None, portal_date=None):
    from db.models.notice import Notice
    return Notice(notice_id=nid, title=f"Notice {nid}", portal_date=portal_date or date.today(),
                  processing_status=status, source_program="BBA", pdf_url_path=f"Notice/{nid}.pdf",
                  cleaned_text="Notice text", updated_at=updated or datetime.utcnow())


def test_failed_notices_are_retried_after_six_hours(db):
    from services.notice_scheduler import _filter_new_notices
    with db() as s:
        s.add_all([
            _notice(1, "done"),
            _notice(2, "failed", datetime.utcnow() - timedelta(hours=7)),
            _notice(3, "failed", datetime.utcnow() - timedelta(hours=1)),
            # Failed more than 30 days ago on the portal: no longer retried.
            _notice(5, "failed", datetime.utcnow() - timedelta(hours=7), date.today() - timedelta(days=45)),
        ])
        s.commit()
    got = [n["notice_id"] for n in _filter_new_notices([{"notice_id": i} for i in (1, 2, 3, 4, 5)])]
    assert got == [2, 4]


def test_user_notice_row_is_reused(db):
    from services.notice_service import _get_or_create_user_notice
    with db() as s:
        s.add(_notice(10))
        s.commit()
        first, created_first = _get_or_create_user_notice(s, "S1", 10, datetime.utcnow())
        s.commit()
        second, created_second = _get_or_create_user_notice(s, "S1", 10, datetime.utcnow())
        assert created_first and not created_second
        assert first.id == second.id


def test_feed_lists_failed_notices_on_the_portal_list(db, monkeypatch):
    import threading, time
    import services.notice_service as notice_service
    with db() as s:
        s.add_all([_notice(20, "done"), _notice(21, "failed"), _notice(22, "pending")])
        s.commit()
    record = SimpleNamespace(roll_number="S1", program_full="BBA", program_sn="BBA",
                             selected_semester_label="Semester - V", scraper=None,
                             scraper_lock=threading.RLock(), portal_notice_ids={20, 21, 22},
                             portal_notices_checked_at=time.time(), portal_notices_retry_after=0.0)
    monkeypatch.setattr(notice_service.session_store, "get", lambda token: record)
    monkeypatch.setattr(notice_service, "get_student_program", lambda roll: "BBA")
    ids = sorted(n["noticeId"] for n in notice_service.fetch_notices_for_user("tok", limit=50)["notices"])
    assert ids == [20, 21]


def test_push_uses_newest_decryptable_subscription(db):
    from db.models.push_subscription import PushSubscription
    from services.crypto_service import credential_crypto_service as c
    from services.subscription_manager import get_best_subscription_info_for_roll
    lost_key = Fernet(Fernet.generate_key())
    unreadable = lost_key.encrypt(b"https://push/old").decode()
    now = datetime.utcnow()
    with db() as s:
        s.add_all([
            PushSubscription(roll_number="S1", endpoint=c.encrypt("https://push/good"),
                             p256dh_key=c.encrypt("k"), auth_key=c.encrypt("a"),
                             consent_at=now, created_at=now - timedelta(days=30)),
            PushSubscription(roll_number="S1", endpoint=unreadable, p256dh_key=unreadable,
                             auth_key=unreadable, consent_at=now, created_at=now,
                             last_used_at=now),
        ])
        s.commit()
    info = get_best_subscription_info_for_roll("S1")
    assert info["endpoint"] == "https://push/good"
    assert get_best_subscription_info_for_roll("NOBODY") is None


# ── Alembic has a single head again ─────────────────────────────────────────

def test_alembic_single_head():
    from pathlib import Path
    from alembic.config import Config
    from alembic.script import ScriptDirectory
    root = Path(__file__).resolve().parent.parent
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "alembic"))
    # One head, so a new migration never forks the chain. The head itself moves
    # with every migration, so it is not pinned here.
    assert len(ScriptDirectory.from_config(cfg).get_heads()) == 1
