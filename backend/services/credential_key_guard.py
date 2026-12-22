"""
Guard against a changed or missing CREDENTIAL_ENCRYPTION_KEY.

Saved portal passwords can only be read with the key they were locked with.
If the key in the server settings is ever lost or replaced by mistake, the
saved passwords must stay untouched so they work again once the right key is
put back. So:

- The first time a real key is used, a known value is encrypted with it and
  stored in encryption_key_checks.
- At every startup that value is decrypted. If it can't be, the key is wrong:
  saving passwords is switched off and an error is logged. Nothing saved is
  changed or deleted.
- Code that fails to decrypt a saved password never marks or deletes it.

Nothing in the app creates or changes the key. Changing it on purpose means
running scripts/rotate_encryption_key.py with the old key still listed in
CREDENTIAL_ENCRYPTION_OLD_KEYS.
"""
import logging
import threading

from services.crypto_service import CredentialCryptoError, credential_crypto_service

logger = logging.getLogger(__name__)

KEY_CHECK_NAME = "credential"
KEY_CHECK_VALUE = "attend75-credential-key-check-v1"

# "ok": the key matches the one saved passwords use.
# "mismatch": the key is different from the one used before.
# "dev_key": no key is configured (public development key in use).
# "unchecked": the check has not run, or could not reach the database.
_status = "unchecked"
_lock = threading.Lock()


def check_credential_key() -> str:
    """Compare the configured key with the stored key check. Returns the status."""
    global _status
    from db.models.app_session import EncryptionKeyCheck
    from db.session import IS_SQLITE, SessionLocal

    with _lock:
        if credential_crypto_service.uses_dev_key_for_encryption and not IS_SQLITE:
            _status = "dev_key"
            logger.error(
                "CREDENTIAL_ENCRYPTION_KEY is not set. Saving passwords for 'Keep me signed in' "
                "is switched off; saved passwords are left untouched."
            )
            return _status
        try:
            with SessionLocal() as db:
                row = db.get(EncryptionKeyCheck, KEY_CHECK_NAME)
                if row is None:
                    db.add(EncryptionKeyCheck(
                        name=KEY_CHECK_NAME,
                        encrypted_value=credential_crypto_service.encrypt(KEY_CHECK_VALUE),
                    ))
                    db.commit()
                    _status = "ok"
                    logger.info("Credential key check created")
                    return _status
                try:
                    matches = credential_crypto_service.decrypt(row.encrypted_value) == KEY_CHECK_VALUE
                except CredentialCryptoError:
                    matches = False
        except Exception:
            _status = "unchecked"
            logger.warning("Credential key check could not run", exc_info=True)
            return _status
        if matches:
            _status = "ok"
        else:
            _status = "mismatch"
            logger.critical(
                "CREDENTIAL_ENCRYPTION_KEY is not the key saved passwords were locked with. "
                "Saving passwords is switched off and saved passwords are left untouched. "
                "Put the original key back in the server .env and restart."
            )
        return _status


def credential_key_status() -> str:
    return _status


def can_save_passwords() -> bool:
    """Whether new passwords may be encrypted and saved with the current key."""
    return _status == "ok"
