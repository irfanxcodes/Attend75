"""The Jewel Box: validation, photo processing and storage for shop pieces.

Photos are re-encoded with Pillow on upload: EXIF rotation applied, cropped to a
centred square, at most 1000 px, saved as JPEG. That strips metadata (including
GPS from phone photos) and anything that isn't really an image.
"""
from __future__ import annotations

import io
import logging
import re
import time
import uuid
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from PIL import Image, ImageOps, UnidentifiedImageError

from db.models.jewel_box import JewelBoxPiece, JewelBoxSettings
from db.session import SessionLocal

logger = logging.getLogger(__name__)

PHOTO_DIR = Path(__file__).resolve().parent.parent / "uploads" / "jewel_box"
UPLOAD_PREFIX = "/uploads/jewel_box/"
COLLECTIONS = ("daily", "ethnic")
TYPES = ("Earrings", "Necklaces", "Rings", "Bangles", "Bracelets", "Sets", "Anklets", "Hair", "Other")
STOCK = ("in_stock", "few_left", "sold_out")
MAX_PHOTOS = 3
MAX_UPLOAD_BYTES = 12 * 1024 * 1024
MAX_SIDE = 1000
# Unused uploads (from a piece that was never saved) are kept this long so a
# piece being edited right now never loses a photo.
ORPHAN_GRACE_SECONDS = 24 * 60 * 60

_IST = ZoneInfo("Asia/Kolkata")
_UPLOAD_PATH = re.compile(r"^/uploads/jewel_box/[0-9a-f]{32}\.jpg$")
_SHIPPED_PATH = re.compile(r"^/shop/[a-z0-9][a-z0-9-]*\.(jpg|jpeg|png|webp)$")
_SPACES = re.compile(r"\s+")

Image.MAX_IMAGE_PIXELS = 50_000_000  # refuse decompression bombs


class JewelBoxError(ValueError):
    """A problem the admin can fix; the message is shown as is."""


def _text(value, limit: int) -> str:
    return _SPACES.sub(" ", str(value or "")).strip()[:limit]


def clean_number(value) -> str:
    """Digits with an optional leading +, or '' when empty. Raises when malformed."""
    raw = str(value or "").strip()
    if not raw:
        return ""
    digits = re.sub(r"\D", "", raw)
    if not 10 <= len(digits) <= 15:
        raise JewelBoxError("Phone numbers need 10 to 15 digits, with the country code.")
    return f"+{digits}" if raw.startswith("+") else digits


def _rupees(value):
    if value is None or value == "":
        return None
    try:
        number = round(float(value))
    except (TypeError, ValueError):
        raise JewelBoxError("Prices must be numbers.") from None
    if not 0 <= number <= 1_000_000:
        raise JewelBoxError("Prices must be between ₹0 and ₹10,00,000.")
    return number


def today_ist() -> date:
    return datetime.now(_IST).date()


def clean_piece(raw: dict) -> dict:
    """Validate a piece from the admin form. Returns column values."""
    name = _text(raw.get("name"), 80)
    if not name:
        raise JewelBoxError("Give the piece a name.")

    price = raw.get("price") or {}
    low, high = _rupees(price.get("min")), _rupees(price.get("max"))
    if low is None:
        low = high
    if high is None:
        high = low
    if low is not None and high < low:
        low, high = high, low

    images = []
    for path in raw.get("images") or []:
        path = str(path)
        if _UPLOAD_PATH.match(path):
            if not (PHOTO_DIR / Path(path).name).exists():
                raise JewelBoxError("One of the photos is missing. Remove it and upload it again.")
        elif not _SHIPPED_PATH.match(path):
            raise JewelBoxError("One of the photos isn't valid. Remove it and upload it again.")
        if path not in images:
            images.append(path)
    if len(images) > MAX_PHOTOS:
        raise JewelBoxError(f"A piece can have up to {MAX_PHOTOS} photos.")

    collection = raw.get("collection")
    piece_type = raw.get("type")
    stock = raw.get("stock") or "in_stock"
    if collection not in COLLECTIONS:
        raise JewelBoxError("Choose Daily Essentials or Ethnic Jewellery.")
    if piece_type not in TYPES:
        raise JewelBoxError("Choose a type for the piece.")
    if stock not in STOCK:
        raise JewelBoxError("Choose In stock, Few left or All gone.")

    details = [_text(d, 60) for d in (raw.get("details") or [])]
    return {
        "name": name,
        "collection": collection,
        "type": piece_type,
        "images": images,
        "price_min": low,
        "price_max": high,
        "stock": stock,
        "description": _text(raw.get("description"), 200),
        "details": [d for d in details if d][:3],
    }


def piece_to_dict(piece: JewelBoxPiece) -> dict:
    price = {} if piece.price_min is None else {"min": piece.price_min, "max": piece.price_max}
    return {
        "id": piece.id,
        "name": piece.name,
        "collection": piece.collection,
        "type": piece.type,
        "images": list(piece.images or []),
        "price": price,
        "stock": piece.stock,
        "addedOn": piece.added_on.isoformat(),
        "description": piece.description or "",
        "details": list(piece.details or []),
    }


def _settings(db) -> JewelBoxSettings:
    row = db.get(JewelBoxSettings, 1)
    if row is None:
        row = JewelBoxSettings(id=1, whatsapp="", phone="")
        db.add(row)
        db.flush()
    return row


def get_shop() -> dict:
    with SessionLocal() as db:
        settings = db.get(JewelBoxSettings, 1)
        pieces = db.query(JewelBoxPiece).order_by(JewelBoxPiece.position.asc(), JewelBoxPiece.id.desc()).all()
        return {
            "contact": {"whatsapp": settings.whatsapp if settings else "", "phone": settings.phone if settings else ""},
            "items": [piece_to_dict(p) for p in pieces],
        }


def update_contact(whatsapp, phone) -> dict:
    values = {"whatsapp": clean_number(whatsapp), "phone": clean_number(phone)}
    with SessionLocal() as db:
        row = _settings(db)
        row.whatsapp, row.phone = values["whatsapp"], values["phone"]
        db.commit()
    return values


def _remove_photos(paths) -> None:
    for path in paths:
        if _UPLOAD_PATH.match(str(path)):
            try:
                (PHOTO_DIR / Path(path).name).unlink(missing_ok=True)
            except OSError as exc:
                logger.warning("Could not delete Jewel Box photo %s: %s", path, exc)


def create_piece(raw: dict) -> dict:
    values = clean_piece(raw)
    with SessionLocal() as db:
        top = db.query(JewelBoxPiece.position).order_by(JewelBoxPiece.position.asc()).first()
        piece = JewelBoxPiece(**values, added_on=today_ist(), position=(top[0] - 1) if top else 0)
        db.add(piece)
        db.commit()
        db.refresh(piece)
        return piece_to_dict(piece)


def update_piece(piece_id: int, raw: dict) -> dict | None:
    values = clean_piece(raw)
    with SessionLocal() as db:
        piece = db.get(JewelBoxPiece, piece_id)
        if piece is None:
            return None
        dropped = [p for p in (piece.images or []) if p not in values["images"]]
        for key, value in values.items():
            setattr(piece, key, value)
        db.commit()
        db.refresh(piece)
        result = piece_to_dict(piece)
    _remove_photos(dropped)
    return result


def set_stock(piece_id: int, stock: str) -> dict | None:
    if stock not in STOCK:
        raise JewelBoxError("Choose In stock, Few left or All gone.")
    with SessionLocal() as db:
        piece = db.get(JewelBoxPiece, piece_id)
        if piece is None:
            return None
        piece.stock = stock
        db.commit()
        db.refresh(piece)
        return piece_to_dict(piece)


def delete_piece(piece_id: int) -> bool:
    with SessionLocal() as db:
        piece = db.get(JewelBoxPiece, piece_id)
        if piece is None:
            return False
        photos = list(piece.images or [])
        db.delete(piece)
        db.commit()
    _remove_photos(photos)
    return True


def save_photo(contents: bytes) -> str:
    """Re-encode an uploaded photo as a square JPEG. Returns its public path."""
    if not contents:
        raise JewelBoxError("That file is empty.")
    if len(contents) > MAX_UPLOAD_BYTES:
        raise JewelBoxError("That photo is too large. Use one under 12 MB.")
    try:
        with Image.open(io.BytesIO(contents)) as img:
            img = ImageOps.exif_transpose(img)
            side = min(img.size)
            left, top = (img.width - side) // 2, (img.height - side) // 2
            img = img.crop((left, top, left + side, top + side))
            if side > MAX_SIDE:
                img = img.resize((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
            if img.mode != "RGB":
                background = Image.new("RGB", img.size, (255, 255, 255))
                rgba = img.convert("RGBA")
                background.paste(rgba, mask=rgba.split()[-1])
                img = background
            out = io.BytesIO()
            img.save(out, "JPEG", quality=84, optimize=True, progressive=True)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, ValueError):
        raise JewelBoxError("That file couldn't be opened as a photo. Please use a JPG or PNG.") from None

    PHOTO_DIR.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}.jpg"
    (PHOTO_DIR / name).write_bytes(out.getvalue())
    remove_unused_photos()
    return f"{UPLOAD_PREFIX}{name}"


def remove_unused_photos(now: float | None = None) -> int:
    """Delete uploads no piece uses, once they are older than the grace period."""
    if not PHOTO_DIR.exists():
        return 0
    now = now or time.time()
    with SessionLocal() as db:
        used = {Path(p).name for (images,) in db.query(JewelBoxPiece.images).all() for p in (images or [])}
    removed = 0
    for file in PHOTO_DIR.glob("*.jpg"):
        if file.name not in used and now - file.stat().st_mtime > ORPHAN_GRACE_SECONDS:
            file.unlink(missing_ok=True)
            removed += 1
    return removed
