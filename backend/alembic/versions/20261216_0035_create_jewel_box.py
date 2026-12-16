"""create The Jewel Box tables and seed the pieces that were live before

Revision ID: 20261216_0035
Revises: 20261213_0034
Create Date: 2026-12-16

The shop used to read its pieces from frontend/src/constants/jewelBox.json.
These rows are that file as it was deployed, so the shop looks the same the
moment it starts reading from the API. Their photos stay where they were
(/shop/... on the frontend); photos added later go to backend/uploads/jewel_box.
"""
from datetime import date, datetime

from alembic import op
import sqlalchemy as sa

revision = "20261216_0035"
down_revision = "20261213_0034"
branch_labels = None
depends_on = None

CONTACT = {"whatsapp": '+917506119337', "phone": '+917506119337'}

PIECES = [{'name': 'Combo stud earrings',
  'collection': 'daily',
  'type': 'Earrings',
  'images': ['/shop/piece-971ada.jpg', '/shop/piece-8c97b1.jpg'],
  'price_min': 233,
  'price_max': 233,
  'stock': 'in_stock',
  'added_on': '2026-12-16',
  'description': 'Base Metal: Steel Plating: Oxidised Gold Sizing: Non-Adjustable Stone Type: No Stone Type: '
                 'Studs Net Quantity (N): 1 Combo set of 6 pairs of gold-toned earrings featuring 6 pairs',
  'details': ['Each pair comes with a clear rubber/ back stopper for comfor'],
  'position': 0},
 {'name': 'Meenakari earrings (3x combo)',
  'collection': 'daily',
  'type': 'Earrings',
  'images': ['/shop/piece-0689ca.jpg'],
  'price_min': 240,
  'price_max': 240,
  'stock': 'in_stock',
  'added_on': '2026-12-16',
  'description': 'Combo of 3 Enamel Pearl Drop Earrings featuring black bird floral rounds, red leaf-cutout '
                 'rounds, and white curved squares (Black, Red, and White)',
  'details': ['Care Instructions:',
              'Avoid water, perfumes, and harsh chemicals.',
              'Wipe with a soft, dry cloth after use.'],
  'position': 1},
 {'name': 'Tear Drop White Stone Pendant Chain',
  'collection': 'daily',
  'type': 'Necklaces',
  'images': ['/shop/piece-b4615e.jpg', '/shop/piece-735abe.jpg'],
  'price_min': 256,
  'price_max': 256,
  'stock': 'in_stock',
  'added_on': '2026-12-16',
  'description': 'Finished with a secure lobster clasp and adjustable extender chain for a comfortable fit, '
                 'it pairs effortlessly with both western and ethnic outfits for office wear, outings, or '
                 'gifting.',
  'details': ['Package Contains:1 x Gold-Plated Snake Chain with Teardrop W',
              'Care Instructions: Keep away from water, perfumes, deodorant'],
  'position': 2},
 {'name': 'Heart hugging stainless steel chain',
  'collection': 'daily',
  'type': 'Necklaces',
  'images': ['/shop/piece-17799d.jpg', '/shop/piece-450d57.jpg'],
  'price_min': 256,
  'price_max': 256,
  'stock': 'in_stock',
  'added_on': '2026-12-16',
  'description': 'Occasion: Great for daily wear, brunch dates, parties, birthdays, anniversaries, and '
                 'thoughtful gifting.',
  'details': ['Care Instructions:', 'Keep away from water, perfumes, and harsh chemicals.'],
  'position': 3},
 {'name': 'Heart stainless steel chain',
  'collection': 'daily',
  'type': 'Necklaces',
  'images': ['/shop/piece-1d31af.jpg', '/shop/piece-0e372f.jpg'],
  'price_min': 256,
  'price_max': 256,
  'stock': 'in_stock',
  'added_on': '2026-12-16',
  'description': 'Lightweight & Versatile: Comfortable for all-day wear and easy to pair with western '
                 'outfits, kurtis, or layered necklace stacks.',
  'details': ['Care Instructions:', 'Keep away from water, perfumes, and harsh chemicals. Wipe ge'],
  'position': 4},
 {'name': 'Gold-Plated Nail Design Cuff Bangle Bracelet',
  'collection': 'daily',
  'type': 'Bracelets',
  'images': ['/shop/piece-748ac7.jpg'],
  'price_min': 230,
  'price_max': 230,
  'stock': 'in_stock',
  'added_on': '2026-12-16',
  'description': 'Lightweight and comfortable on the wrist, it pairs well worn solo or stacked with a watch '
                 'for office wear, outings, or gifting.',
  'details': ['Keep away from water and perfumes, wipe gently with a soft d'],
  'position': 5},
 {'name': 'Mystery Jewellery Jar',
  'collection': 'daily',
  'type': 'Other',
  'images': ['/shop/piece-b1afef.jpg'],
  'price_min': 1499,
  'price_max': 1499,
  'stock': 'few_left',
  'added_on': '2026-12-16',
  'description': 'Each jar includes surprise designs in the same finish and style shown, so exact pieces and '
                 'jar lids may vary.',
  'details': ['Package Contains:', '3 x Pairs of Earrings', '2 x Anti-Tarnish Neck Chains'],
  'position': 6},
 {'name': 'Stainless Steel Bracelet',
  'collection': 'daily',
  'type': 'Bracelets',
  'images': ['/shop/piece-851fa8.jpg'],
  'price_min': 230,
  'price_max': 230,
  'stock': 'in_stock',
  'added_on': '2026-12-16',
  'description': 'Package Contains: 1 x Silver-Plated Screw-Motif Crystal Bangle Bracelet',
  'details': ['Care Instructions:',
              '\u2060* Avoid water, perfumes, and harsh chemicals.',
              '\u2060* Wipe with a soft, dry cloth after use.'],
  'position': 7},
 {'name': 'Tulip Bracelet',
  'collection': 'daily',
  'type': 'Bracelets',
  'images': ['/shop/piece-bae264.jpg'],
  'price_min': 260,
  'price_max': 260,
  'stock': 'in_stock',
  'added_on': '2026-12-16',
  'description': 'Package Contains: 1 x Tulip Vine Stone Bracelet',
  'details': ['Care Instructions:',
              '\u2060* Avoid water, perfumes, and harsh chemicals.',
              '\u2060* Wipe with a soft, dry cloth after use.'],
  'position': 8},
 {'name': 'Waist-chain',
  'collection': 'ethnic',
  'type': 'Other',
  'images': ['/shop/piece-dbc976.jpg', '/shop/waist-chain-f1e403.jpg'],
  'price_min': 395,
  'price_max': 395,
  'stock': 'few_left',
  'added_on': '2026-12-16',
  'description': '',
  'details': ['Lightweight', 'Adjustable size'],
  'position': 9}]


def upgrade() -> None:
    pieces = op.create_table(
        "jewel_box_pieces",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("collection", sa.String(16), nullable=False, server_default="daily"),
        sa.Column("type", sa.String(24), nullable=False, server_default="Other"),
        sa.Column("images", sa.JSON(), nullable=False),
        sa.Column("price_min", sa.Integer(), nullable=True),
        sa.Column("price_max", sa.Integer(), nullable=True),
        sa.Column("stock", sa.String(16), nullable=False, server_default="in_stock"),
        sa.Column("added_on", sa.Date(), nullable=False),
        sa.Column("description", sa.String(200), nullable=False, server_default=""),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_jewel_box_pieces_id", "jewel_box_pieces", ["id"])
    op.create_index("ix_jewel_box_pieces_position", "jewel_box_pieces", ["position"])
    settings = op.create_table(
        "jewel_box_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("whatsapp", sa.String(20), nullable=False, server_default=""),
        sa.Column("phone", sa.String(20), nullable=False, server_default=""),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )

    now = datetime.utcnow()
    op.bulk_insert(settings, [{"id": 1, **CONTACT, "updated_at": now}])
    op.bulk_insert(pieces, [
        {**piece, "added_on": date.fromisoformat(piece["added_on"]), "created_at": now, "updated_at": now}
        for piece in PIECES
    ])


def downgrade() -> None:
    op.drop_table("jewel_box_settings")
    op.drop_index("ix_jewel_box_pieces_position", table_name="jewel_box_pieces")
    op.drop_index("ix_jewel_box_pieces_id", table_name="jewel_box_pieces")
    op.drop_table("jewel_box_pieces")
