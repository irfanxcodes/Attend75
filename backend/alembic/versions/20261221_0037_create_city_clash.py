"""create City Clash players, visits and quest claims

Revision ID: 20261221_0037
Revises: 20261217_0036
Create Date: 2026-12-21

Additive only: three new tables, no changes to existing rows.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261221_0037"
down_revision = "20261217_0036"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "city_players",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("college_id", sa.String(16), nullable=False),
        sa.Column("roll_number", sa.String(40), nullable=False),
        sa.Column("alias", sa.String(24), nullable=False),
        sa.Column("alias_key", sa.String(24), nullable=False),
        sa.Column("alias_changed_at", sa.DateTime(), nullable=True),
        sa.Column("seen_ruled", sa.JSON(), nullable=False, server_default=sa.text("'[]'")),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.UniqueConstraint("college_id", "roll_number", name="uq_city_players_student"),
        sa.UniqueConstraint("alias_key", name="uq_city_players_alias_key"),
    )
    op.create_table(
        "city_visits",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "player_id",
            sa.Integer(),
            sa.ForeignKey("city_players.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("place_id", sa.String(48), nullable=False),
        sa.Column("game_day", sa.Date(), nullable=False),
        sa.Column("visited_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("distance_m", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("accuracy_m", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("xp", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("first_visit", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.UniqueConstraint("player_id", "place_id", "game_day", name="uq_city_visits_daily"),
    )
    op.create_index("ix_city_visits_place_time", "city_visits", ["place_id", "visited_at"])
    op.create_index("ix_city_visits_player_time", "city_visits", ["player_id", "visited_at"])
    op.create_table(
        "city_quest_claims",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "player_id",
            sa.Integer(),
            sa.ForeignKey("city_players.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("game_day", sa.Date(), nullable=False),
        sa.Column("quest_id", sa.String(32), nullable=False),
        sa.Column("xp", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("claimed_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.UniqueConstraint("player_id", "game_day", "quest_id", name="uq_city_quest_claims_daily"),
    )
    op.create_index("ix_city_quest_claims_player_time", "city_quest_claims", ["player_id", "claimed_at"])


def downgrade() -> None:
    op.drop_index("ix_city_quest_claims_player_time", table_name="city_quest_claims")
    op.drop_table("city_quest_claims")
    op.drop_index("ix_city_visits_player_time", table_name="city_visits")
    op.drop_index("ix_city_visits_place_time", table_name="city_visits")
    op.drop_table("city_visits")
    op.drop_table("city_players")
