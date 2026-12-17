"""
The Jewel Box router.

GET    /jewel-box                            public: contact numbers and every piece
GET    /admin/jewel-box                      admin: same data for the editor
PUT    /admin/jewel-box/contact              admin: WhatsApp and phone numbers
POST   /admin/jewel-box/photos               admin: upload one photo, returns its path
POST   /admin/jewel-box/pieces               admin: add a piece
PUT    /admin/jewel-box/pieces/{id}          admin: change a piece
PATCH  /admin/jewel-box/pieces/{id}/stock    admin: change only the stock
DELETE /admin/jewel-box/pieces/{id}          admin: remove a piece and its photos
"""
import logging
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from models.schemas import ApiResponse
from services import jewel_box_service as shop
from services.admin_service import require_admin_user

router = APIRouter(tags=["jewel-box"])
logger = logging.getLogger(__name__)


class ContactIn(BaseModel):
    whatsapp: str = ""
    phone: str = ""


class PriceIn(BaseModel):
    min: float | None = None
    max: float | None = None


class PieceIn(BaseModel):
    name: str = Field(default="", max_length=200)
    collection: str = "daily"
    type: str = "Other"
    images: list[str] = Field(default_factory=list, max_length=10)
    price: PriceIn = Field(default_factory=PriceIn)
    stock: str = "in_stock"
    description: str = Field(default="", max_length=500)
    details: list[str] = Field(default_factory=list, max_length=10)


class StockIn(BaseModel):
    stock: str


def _ok(message: str, data: dict[str, Any]) -> ApiResponse:
    return ApiResponse(status="success", message=message, data=data)


async def _run(fn, *args):
    """Run blocking DB/file work off the event loop; turn validation errors into 400s."""
    try:
        return await run_in_threadpool(fn, *args)
    except shop.JewelBoxError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None


@router.get("/jewel-box", response_model=ApiResponse)
async def public_shop():
    data = await _run(shop.get_shop)
    # Short browser cache: stock changes show up within a minute
    return JSONResponse(
        content={"status": "success", "message": "ok", "data": data},
        headers={"Cache-Control": "public, max-age=60"},
    )


@router.get("/admin/jewel-box", response_model=ApiResponse)
async def admin_shop(_admin=Depends(require_admin_user)):
    return _ok("ok", await _run(shop.get_shop))


@router.put("/admin/jewel-box/contact", response_model=ApiResponse)
async def admin_contact(body: ContactIn, _admin=Depends(require_admin_user)):
    contact = await _run(shop.update_contact, body.whatsapp, body.phone)
    return _ok("Contact saved.", {"contact": contact})


@router.post("/admin/jewel-box/photos", response_model=ApiResponse)
async def admin_photo(file: UploadFile = File(...), _admin=Depends(require_admin_user)):
    contents = await file.read(shop.MAX_UPLOAD_BYTES + 1)
    path = await _run(shop.save_photo, contents)
    return _ok("Photo saved.", {"path": path})


@router.post("/admin/jewel-box/pieces", response_model=ApiResponse)
async def admin_create(body: PieceIn, _admin=Depends(require_admin_user)):
    piece = await _run(shop.create_piece, body.model_dump())
    logger.info("Jewel Box: added piece %s", piece["id"])
    return _ok("Piece added.", {"piece": piece})


@router.put("/admin/jewel-box/pieces/{piece_id}", response_model=ApiResponse)
async def admin_update(piece_id: int, body: PieceIn, _admin=Depends(require_admin_user)):
    piece = await _run(shop.update_piece, piece_id, body.model_dump())
    if piece is None:
        raise HTTPException(status_code=404, detail="That piece no longer exists.")
    return _ok("Piece saved.", {"piece": piece})


@router.patch("/admin/jewel-box/pieces/{piece_id}/stock", response_model=ApiResponse)
async def admin_stock(piece_id: int, body: StockIn, _admin=Depends(require_admin_user)):
    piece = await _run(shop.set_stock, piece_id, body.stock)
    if piece is None:
        raise HTTPException(status_code=404, detail="That piece no longer exists.")
    return _ok("Stock saved.", {"piece": piece})


@router.delete("/admin/jewel-box/pieces/{piece_id}", response_model=ApiResponse)
async def admin_delete(piece_id: int, _admin=Depends(require_admin_user)):
    if not await _run(shop.delete_piece, piece_id):
        raise HTTPException(status_code=404, detail="That piece no longer exists.")
    logger.info("Jewel Box: deleted piece %s", piece_id)
    return _ok("Piece deleted.", {})
