"""The Jewel Box: admin edits pieces and photos, everyone can read the shop."""
import io
import os
import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@pytest.fixture
def client(monkeypatch, tmp_path):
    from db.base import Base
    from db.models import jewel_box  # noqa: F401
    import services.jewel_box_service as svc
    from routers.jewel_box import router
    from services.admin_service import require_admin_user

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    monkeypatch.setattr(svc, "SessionLocal", sessionmaker(bind=engine))
    monkeypatch.setattr(svc, "PHOTO_DIR", tmp_path / "jewel_box")

    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[require_admin_user] = lambda: {"username": "admin"}
    test_client = TestClient(app)
    test_client.photo_dir = tmp_path / "jewel_box"
    test_client.public = TestClient(_public_only(router))
    return test_client


def _public_only(router):
    app = FastAPI()
    app.include_router(router)  # no auth override: admin routes must refuse
    return app


def _jpeg(width=1600, height=900, color=(200, 40, 90)):
    buffer = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buffer, "JPEG")
    return buffer.getvalue()


def _upload(client, contents, name="photo.jpg", kind="image/jpeg"):
    return client.post("/admin/jewel-box/photos", files={"file": (name, contents, kind)})


def _piece(**overrides):
    piece = {"name": "Oxidised Jhumkas", "collection": "ethnic", "type": "Earrings", "images": [], "price": {"min": 199, "max": 349}, "stock": "in_stock"}
    piece.update(overrides)
    return piece


def test_admin_routes_need_an_admin_session(client):
    assert client.public.get("/jewel-box").status_code == 200
    assert client.public.get("/admin/jewel-box").status_code in (401, 403, 503)
    assert client.public.post("/admin/jewel-box/pieces", json=_piece()).status_code in (401, 403, 503)
    assert client.public.post("/admin/jewel-box/photos", files={"file": ("a.jpg", _jpeg(), "image/jpeg")}).status_code in (401, 403, 503)


def test_photo_is_cropped_square_resized_and_stripped(client):
    response = _upload(client, _jpeg(1600, 900))
    assert response.status_code == 200
    path = response.json()["data"]["path"]
    assert path.startswith("/uploads/jewel_box/") and path.endswith(".jpg")
    with Image.open(client.photo_dir / os.path.basename(path)) as img:
        assert img.size == (900, 900)
        assert not img.getexif()
    big = _upload(client, _jpeg(2400, 3000)).json()["data"]["path"]
    with Image.open(client.photo_dir / os.path.basename(big)) as img:
        assert img.size == (1000, 1000)


def test_non_images_are_refused(client):
    response = _upload(client, b"<script>alert(1)</script>", name="x.jpg")
    assert response.status_code == 400
    assert "couldn't be opened" in response.json()["detail"]
    assert not any(client.photo_dir.glob("*")) if client.photo_dir.exists() else True


def test_add_edit_stock_delete_cycle(client):
    photo = _upload(client, _jpeg()).json()["data"]["path"]
    created = client.post("/admin/jewel-box/pieces", json=_piece(images=[photo], name="  Oxidised   Jhumkas ", price={"min": 349, "max": 199}, details=["a", "", "b", "c", "d"]))
    assert created.status_code == 200
    piece = created.json()["data"]["piece"]
    assert piece["name"] == "Oxidised Jhumkas"
    assert piece["price"] == {"min": 199, "max": 349}
    assert piece["details"] == ["a", "b", "c"]
    assert piece["addedOn"]

    newer = client.post("/admin/jewel-box/pieces", json=_piece(name="Bangles", price={"min": None, "max": None})).json()["data"]["piece"]
    shop = client.public.get("/jewel-box").json()["data"]
    assert [p["name"] for p in shop["items"]] == ["Bangles", "Oxidised Jhumkas"]  # newest first
    assert shop["items"][0]["price"] == {}

    assert client.patch(f"/admin/jewel-box/pieces/{piece['id']}/stock", json={"stock": "few_left"}).json()["data"]["piece"]["stock"] == "few_left"
    assert client.patch(f"/admin/jewel-box/pieces/{piece['id']}/stock", json={"stock": "lots"}).status_code == 400

    # Removing a photo from a piece deletes the file
    edited = client.put(f"/admin/jewel-box/pieces/{piece['id']}", json=_piece(images=[], stock="sold_out")).json()["data"]["piece"]
    assert edited["stock"] == "sold_out" and edited["images"] == []
    assert not (client.photo_dir / os.path.basename(photo)).exists()

    assert client.delete(f"/admin/jewel-box/pieces/{newer['id']}").status_code == 200
    assert client.delete(f"/admin/jewel-box/pieces/{newer['id']}").status_code == 404
    assert len(client.public.get("/jewel-box").json()["data"]["items"]) == 1


def test_invalid_pieces_are_refused_with_a_clear_message(client):
    cases = [
        (_piece(name="  "), "name"),
        (_piece(collection="party"), "Daily Essentials"),
        (_piece(type="Toe rings"), "type"),
        (_piece(images=["../../etc/passwd"]), "photos"),
        (_piece(images=["/uploads/jewel_box/" + "0" * 32 + ".jpg"]), "missing"),
        (_piece(price={"min": -5, "max": 10}), "between"),
    ]
    for body, words in cases:
        response = client.post("/admin/jewel-box/pieces", json=body)
        assert response.status_code == 400, body
        assert words in response.json()["detail"], response.json()


def test_shipped_photos_are_allowed(client):
    response = client.post("/admin/jewel-box/pieces", json=_piece(images=["/shop/piece-971ada.jpg"]))
    assert response.status_code == 200


def test_contact_numbers_are_cleaned_and_checked(client):
    saved = client.put("/admin/jewel-box/contact", json={"whatsapp": "+91 98765 43210", "phone": ""}).json()["data"]["contact"]
    assert saved == {"whatsapp": "+919876543210", "phone": ""}
    assert client.public.get("/jewel-box").json()["data"]["contact"]["whatsapp"] == "+919876543210"
    assert client.put("/admin/jewel-box/contact", json={"whatsapp": "12345"}).status_code == 400


def test_unused_uploads_are_removed_after_a_day(client):
    import services.jewel_box_service as svc

    used = _upload(client, _jpeg()).json()["data"]["path"]
    client.post("/admin/jewel-box/pieces", json=_piece(images=[used]))
    fresh = _upload(client, _jpeg()).json()["data"]["path"]
    old = _upload(client, _jpeg()).json()["data"]["path"]
    day_ago = time.time() - svc.ORPHAN_GRACE_SECONDS - 60
    for path in (used, old):
        os.utime(client.photo_dir / os.path.basename(path), (day_ago, day_ago))

    assert svc.remove_unused_photos() == 1
    names = {p.name for p in client.photo_dir.glob("*.jpg")}
    assert os.path.basename(used) in names and os.path.basename(fresh) in names
    assert os.path.basename(old) not in names
