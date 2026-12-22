"""
Re-encrypt saved passwords, saved sessions and push subscriptions with the current key.

Changing the key is never automatic. To change it on purpose:

    1. In the server .env, set CREDENTIAL_ENCRYPTION_KEY to the new key and
       add the old key to CREDENTIAL_ENCRYPTION_OLD_KEYS (comma-separated).
    2. cd /opt/attend75/backend
       set -a && . ./.env && set +a
       .venv/bin/python scripts/rotate_encryption_key.py            # dry run: counts only
       .venv/bin/python scripts/rotate_encryption_key.py --apply    # write changes
    3. Restart the service. Keep the old key in CREDENTIAL_ENCRYPTION_OLD_KEYS.

The script refuses to run unless the configured keys can read the key check
(services/credential_key_guard.py), i.e. the key the saved passwords were
locked with is still listed. Rows that no key can decrypt are left exactly as
they are and counted; nothing is marked invalid or deleted.

Prints counts only, never passwords, cookies, endpoints or keys.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from db.models.app_session import AppSession, EncryptionKeyCheck  # noqa: E402
from db.models.portal_credential import PortalCredential  # noqa: E402
from db.models.push_subscription import PushSubscription  # noqa: E402
from db.session import SessionLocal  # noqa: E402
from services.credential_key_guard import KEY_CHECK_NAME, KEY_CHECK_VALUE  # noqa: E402
from services.crypto_service import CredentialCryptoError, credential_crypto_service  # noqa: E402


def main(apply: bool) -> int:
    if credential_crypto_service.uses_dev_key_for_encryption:
        print("CREDENTIAL_ENCRYPTION_KEY is not set; refusing to rotate onto the public development key.")
        return 1

    counts = {
        "cred_rotated": 0, "cred_unreadable": 0,
        "session_rotated": 0, "session_unreadable": 0,
        "sub_rotated": 0, "sub_unreadable": 0,
    }
    with SessionLocal() as session:
        check = session.get(EncryptionKeyCheck, KEY_CHECK_NAME)
        if check is not None:
            try:
                readable = credential_crypto_service.decrypt(check.encrypted_value) == KEY_CHECK_VALUE
            except CredentialCryptoError:
                readable = False
            if not readable:
                print("The key that locked the saved passwords is not in CREDENTIAL_ENCRYPTION_KEY or "
                      "CREDENTIAL_ENCRYPTION_OLD_KEYS. Add it to CREDENTIAL_ENCRYPTION_OLD_KEYS; nothing was changed.")
                return 1
            check.encrypted_value = credential_crypto_service.encrypt(KEY_CHECK_VALUE)

        for cred in session.query(PortalCredential).all():
            try:
                cred.encrypted_password = credential_crypto_service.rotate(cred.encrypted_password)
                counts["cred_rotated"] += 1
            except CredentialCryptoError:
                counts["cred_unreadable"] += 1

        for saved in session.query(AppSession).all():
            try:
                rotated = {
                    field: credential_crypto_service.rotate(getattr(saved, field))
                    for field in ("encrypted_portal_cookies", "encrypted_portal_password")
                    if getattr(saved, field)
                }
            except CredentialCryptoError:
                counts["session_unreadable"] += 1
                continue
            for field, value in rotated.items():
                setattr(saved, field, value)
            counts["session_rotated"] += 1

        for sub in session.query(PushSubscription).all():
            try:
                rotated = {
                    field: credential_crypto_service.rotate(getattr(sub, field))
                    for field in ("endpoint", "p256dh_key", "auth_key")
                    if getattr(sub, field)
                }
            except CredentialCryptoError:
                counts["sub_unreadable"] += 1
                continue
            for field, value in rotated.items():
                setattr(sub, field, value)
            counts["sub_rotated"] += 1

        if apply:
            session.commit()
        else:
            session.rollback()

    mode = "APPLIED" if apply else "DRY RUN (nothing written; pass --apply)"
    print(f"{mode}: {counts}")
    return 0


if __name__ == "__main__":
    sys.exit(main(apply="--apply" in sys.argv[1:]))
