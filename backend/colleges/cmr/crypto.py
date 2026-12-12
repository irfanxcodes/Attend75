"""DHONDI's browser-compatible payload encoding.

The keys are public constants shipped in DHONDI's JavaScript. HTTPS provides
transport security; this encoding only matches the portal's wire protocol.
"""

from __future__ import annotations

import base64
import json
from collections.abc import Mapping
from typing import Any

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.padding import PKCS7


REQUEST_KEY = b"yrxytcDAUQcJU95crZAydNIxCI8Ors37"
RESPONSE_KEY = b"e6Bi2d9AxIR1GLbDPNaNuvUQLfVXFhc3"


class DhondiPayloadError(ValueError):
    pass


def _aes_ecb_encrypt(plaintext: bytes, key: bytes) -> bytes:
    padder = PKCS7(128).padder()
    padded = padder.update(plaintext) + padder.finalize()
    encryptor = Cipher(algorithms.AES(key), modes.ECB()).encryptor()
    return encryptor.update(padded) + encryptor.finalize()


def _aes_ecb_decrypt(ciphertext: bytes, key: bytes) -> bytes:
    decryptor = Cipher(algorithms.AES(key), modes.ECB()).decryptor()
    padded = decryptor.update(ciphertext) + decryptor.finalize()
    unpadder = PKCS7(128).unpadder()
    return unpadder.update(padded) + unpadder.finalize()


def encode_request_payload(fields: Mapping[str, Any]) -> str:
    """Return the exact compact JSON body expected by DHONDI helper.php."""
    plaintext = json.dumps(dict(fields), separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    encoded_ciphertext = base64.b64encode(_aes_ecb_encrypt(plaintext, REQUEST_KEY))
    return json.dumps({"data": encoded_ciphertext.hex()}, separators=(",", ":"))


def decode_response_body(body: str) -> str:
    """Decrypt helper responses when wrapped; pass ordinary HTML through."""
    text = str(body or "")
    try:
        parsed = json.loads(text)
    except (TypeError, ValueError):
        return text

    if not isinstance(parsed, dict) or not isinstance(parsed.get("response"), str):
        return text

    try:
        encoded_ciphertext = bytes.fromhex(parsed["response"]).decode("ascii")
        ciphertext = base64.b64decode(encoded_ciphertext, validate=True)
        return _aes_ecb_decrypt(ciphertext, RESPONSE_KEY).decode("utf-8")
    except (ValueError, UnicodeError) as exc:
        raise DhondiPayloadError("DHONDI returned an invalid encrypted response") from exc
