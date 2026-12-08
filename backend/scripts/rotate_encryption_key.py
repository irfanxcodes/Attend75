"""
Re-encrypt stored portal passwords and push subscriptions with the current key.

Run once after setting CREDENTIAL_ENCRYPTION_KEY in the server .env:

    cd /opt/attend75/backend
    set -a && . ./.env && set +a
    .venv/bin/python scripts/rotate_encryption_key.py            # dry run: counts only
    .venv/bin/python scripts/rotate_encryption_key.py --apply    # write changes

Rows that no key can decrypt are left alone and counted:
- portal_credentials rows are marked status="invalid" (with --apply), so the
  student is asked to link their portal account again.
- push_subscriptions rows are kept; the app registers a fresh subscription
  the next time the student opens it with notifications on.

Prints counts only, never passwords, endpoints or keys.
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from db.models.portal_credential import PortalCredential  # noqa: E402
from db.models.push_subscription import PushSubscription  # noqa: E402
from db.session import SessionLocal  # noqa: E402
from services.crypto_service import CredentialCryptoError, credential_crypto_service  # noqa: E402


def main(apply: bool) -> int:
    if credential_crypto_service.uses_dev_key_for_encryption:
        print("CREDENTIAL_ENCRYPTION_KEY is not set; refusing to rotate onto the public development key.")
        return 1

    counts = {"cred_rotated": 0, "cred_unreadable": 0, "sub_rotated": 0, "sub_unreadable": 0}
    with SessionLocal() as session:
        for cred in session.query(PortalCredential).all():
            try:
                cred.encrypted_password = credential_crypto_service.rotate(cred.encrypted_password)
                counts["cred_rotated"] += 1
            except CredentialCryptoError:
                counts["cred_unreadable"] += 1
                cred.status = "invalid"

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
