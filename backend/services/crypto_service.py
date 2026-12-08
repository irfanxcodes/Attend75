import logging
import os

from cryptography.fernet import Fernet, InvalidToken, MultiFernet

logger = logging.getLogger(__name__)

# Development-only fallback key. It is public (committed to git), so it must
# not protect production data. Production sets CREDENTIAL_ENCRYPTION_KEY; the
# fallback stays in the decrypt list only so data written while the server had
# no key (Aug 2026 onward) can still be read and re-encrypted with
# scripts/rotate_encryption_key.py.
_DEFAULT_DEV_KEY = "4D4BAQv4ai8ujln1Q0x6u6Nvh6v7Gc0Je6gVVO5jvMg="


class CredentialCryptoError(Exception):
    pass


def _configured_keys(explicit_key: str | None = None) -> list[str]:
    """
    Keys in priority order. The first encrypts; all of them decrypt.

    - CREDENTIAL_ENCRYPTION_KEY: the current key.
    - CREDENTIAL_ENCRYPTION_OLD_KEYS: comma-separated keys that are still
      accepted for decryption (use when rotating).
    - The development key, last, so older rows keep working until rotated.
    """
    keys: list[str] = []
    primary = (explicit_key or os.getenv("CREDENTIAL_ENCRYPTION_KEY") or "").strip()
    if primary:
        keys.append(primary)
    for old in (os.getenv("CREDENTIAL_ENCRYPTION_OLD_KEYS") or "").split(","):
        old = old.strip()
        if old and old not in keys:
            keys.append(old)
    if _DEFAULT_DEV_KEY not in keys:
        keys.append(_DEFAULT_DEV_KEY)
    return keys


class CredentialCryptoService:
    def __init__(self, key: str | None = None):
        keys = _configured_keys(key)
        self.uses_dev_key_for_encryption = keys[0] == _DEFAULT_DEV_KEY
        if self.uses_dev_key_for_encryption and not os.getenv("DATABASE_URL", "").startswith("sqlite"):
            logger.error(
                "CREDENTIAL_ENCRYPTION_KEY is not set: portal passwords and push subscriptions are being "
                "encrypted with the public development key. Set it in the server .env and run "
                "scripts/rotate_encryption_key.py."
            )
        self._fernet = MultiFernet([Fernet(k.encode("utf-8")) for k in keys])

    def encrypt(self, plain_text: str) -> str:
        cleaned = (plain_text or "").strip()
        if not cleaned:
            raise CredentialCryptoError("password must not be empty")
        encrypted = self._fernet.encrypt(cleaned.encode("utf-8"))
        return encrypted.decode("utf-8")

    def decrypt(self, encrypted_text: str) -> str:
        token = (encrypted_text or "").strip()
        if not token:
            raise CredentialCryptoError("encrypted password must not be empty")
        try:
            decrypted = self._fernet.decrypt(token.encode("utf-8"))
        except InvalidToken as exc:
            raise CredentialCryptoError("unable to decrypt credentials") from exc
        return decrypted.decode("utf-8")

    def rotate(self, encrypted_text: str) -> str:
        """Re-encrypt a token with the current key. Raises CredentialCryptoError if unreadable."""
        try:
            return self._fernet.rotate((encrypted_text or "").strip().encode("utf-8")).decode("utf-8")
        except InvalidToken as exc:
            raise CredentialCryptoError("unable to decrypt credentials") from exc


credential_crypto_service = CredentialCryptoService()
