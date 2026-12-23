"""City Clash: most visits rules a spot, ties keep the ruler, nothing expires."""
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

IST = ZoneInfo("Asia/Kolkata")


def at(day: int, hour: int, minute: int = 0, month: int = 12) -> datetime:
    """A naive UTC timestamp for a given IST wall-clock time in December 2026."""
    return datetime(2026, month, day, hour, minute, tzinfo=IST).astimezone(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def city(monkeypatch):
    from db.base import Base
    from db.models import city as city_models  # noqa: F401
    import services.city_service as svc

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine, tables=[
        city_models.CityPlayer.__table__,
        city_models.CityVisit.__table__,
        city_models.CityQuestClaim.__table__,
    ])
    monkeypatch.setattr(svc, "SessionLocal", sessionmaker(bind=engine))
    monkeypatch.setenv("CITY_PUBLIC_DELAY_MINUTES", "60")
    svc.reset_attempts()
    return svc


def student(roll, college="icfai", name="Real Student Name"):
    return SimpleNamespace(roll_number=roll, college_id=college, user_name=name)


def visit(svc, who, place_id, when, *, offset=0.0, accuracy=12.0):
    from services.city_places import PLACES_BY_ID

    place = PLACES_BY_ID[place_id]
    return svc.check_in(who, place_id, place.lat + offset, place.lng, accuracy, now=when)


def place_state(svc, who, place_id, when):
    state = svc.get_state(who, now=when)
    return next(p for p in state["places"] if p["id"] == place_id), state


def test_catalog_has_53_curated_spots_and_no_campuses():
    from services.city_places import PLACES

    assert len(PLACES) == 53
    assert {p.category for p in PLACES} == {"cafe", "food", "heritage", "nature", "fun", "trip"}
    assert not any("campus" in p.id or "college" in p.name.lower() for p in PLACES)
    assert {p.rarity for p in PLACES} == {"common", "rare", "epic", "legendary"}


def test_spots_around_campus_are_common_and_never_overlap():
    from services.city_places import PLACES_BY_ID, haversine_m

    ids = ["hive-pallavi", "kadhambas-kakas", "bru-cafe-ibs", "maa-village", "kovfi-cafe-gelato"]
    spots = [PLACES_BY_ID[place_id] for place_id in ids]
    assert all(spot.rarity == "common" and spot.distance_from_campus_km < 5 for spot in spots)
    assert "Pallavi Teas & Snacks" in PLACES_BY_ID["hive-pallavi"].includes
    for index, a in enumerate(spots):
        for b in spots[index + 1:]:
            assert haversine_m(a.lat, a.lng, b.lat, b.lng) > a.radius_m + b.radius_m, (a.id, b.id)


def test_the_two_gate_spots_are_told_apart(city):
    from services.city_places import PLACES_BY_ID

    me = student("G1")
    city.set_alias(me, "Gate Regular", now=at(3, 9))
    hive = PLACES_BY_ID["hive-pallavi"]
    # With a good GPS fix, standing at the Hive is too far from Kadhamba's & Kaka's (about 90 m west).
    assert city.check_in(me, "kadhambas-kakas", hive.lat, hive.lng, 10.0, now=at(3, 10))["outcome"] == "too_far"
    assert visit(city, me, "kadhambas-kakas", at(3, 10, 5), accuracy=10.0)["outcome"] == "counted"


def test_aliases_are_validated_unique_and_rename_limited(city):
    asha = student("ASHA1")
    city.set_alias(asha, "  Neon   Nawab ", now=at(20, 10))
    assert city.get_state(asha, now=at(20, 10))["player"]["alias"] == "Neon Nawab"

    for bad in ("ab", "admin hero", "attend75 boss", "12345 king", "bc gang", "!!!"):
        with pytest.raises(city.CityError) as exc:
            city.set_alias(student("X1"), bad, now=at(20, 10))
        assert exc.value.code == "INVALID_ALIAS"

    with pytest.raises(city.CityError) as exc:
        city.set_alias(student("BILAL"), "neon_nawab", now=at(20, 10))
    assert exc.value.code == "ALIAS_TAKEN"

    city.set_alias(asha, "Chai Rider", now=at(20, 11))
    with pytest.raises(city.CityError) as exc:
        city.set_alias(asha, "Biryani Baron", now=at(20, 12))
    assert exc.value.code == "ALIAS_LOCKED"
    city.set_alias(asha, "Biryani Baron", now=at(21, 12))


def test_check_in_needs_an_alias_and_a_real_nearby_fix(city):
    asha = student("ASHA1")
    with pytest.raises(city.CityError) as exc:
        visit(city, asha, "charminar", at(20, 10))
    assert exc.value.code == "ALIAS_REQUIRED"

    city.set_alias(asha, "Neon Nawab", now=at(20, 9))
    far = visit(city, asha, "charminar", at(20, 10), offset=0.02)
    assert far["outcome"] == "too_far" and far["distance_m"] > 2000
    assert visit(city, asha, "charminar", at(20, 10), accuracy=900)["outcome"] == "weak_signal"
    # 1–5 AM IST is paused for safety.
    paused = visit(city, asha, "charminar", at(21, 2))
    assert paused["outcome"] == "paused"

    counted = visit(city, asha, "charminar", at(20, 10))
    assert counted["outcome"] == "counted"
    assert counted["first_visit"] is True and counted["took_over"] is True
    assert counted["visit_xp"] == 25 + city.FIRST_VISIT_XP


def test_one_counted_visit_per_spot_per_game_day(city):
    asha = student("ASHA1")
    city.set_alias(asha, "Neon Nawab", now=at(20, 9))
    assert visit(city, asha, "paradise", at(20, 22, 30))["outcome"] == "counted"
    # 12:40 AM is still the same game day (days run 5 AM to 5 AM).
    assert visit(city, asha, "paradise", at(21, 0, 40))["outcome"] == "already_today"
    assert visit(city, asha, "paradise", at(21, 9))["outcome"] == "counted"
    spot, _ = place_state(city, asha, "paradise", at(21, 10))
    assert spot["my_visits"] == 2 and spot["visited_today"] is True


def test_most_visits_rules_ties_keep_the_ruler_and_nothing_expires(city):
    a, b = student("A1"), student("B1", college="cmr")
    city.set_alias(a, "Chai Rider", now=at(1, 9))
    city.set_alias(b, "Haleem Hunter", now=at(1, 9))

    for day in (1, 2):
        assert visit(city, a, "cafe-niloufer", at(day, 10))["outcome"] == "counted"
    first = visit(city, b, "cafe-niloufer", at(3, 10))
    assert first["took_over"] is False and first["visits_to_take_over"] == 2
    tie = visit(city, b, "cafe-niloufer", at(4, 10))
    assert tie["took_over"] is False and tie["ruler_after"]["alias"] == "Chai Rider"
    assert tie["visits_to_take_over"] == 1

    takeover = visit(city, b, "cafe-niloufer", at(5, 10))
    assert takeover["took_over"] is True
    assert takeover["ruler_before"] == {"alias": "Chai Rider", "college_id": "icfai", "is_me": False, "visits": 2}
    assert takeover["ruler_after"]["is_me"] is True and takeover["ruler_after"]["visits"] == 3

    # Weeks later the ruler is unchanged: there is no expiry or season reset.
    spot, state = place_state(city, a, "cafe-niloufer", at(28, 12))
    assert spot["ruler"]["alias"] == "Haleem Hunter" and spot["ruler"]["visits"] == 3
    assert [c["alias"] for c in spot["challengers"]] == ["Haleem Hunter", "Chai Rider"]
    colleges = {c["college_id"]: c["ruled"] for c in state["leaderboard"]["colleges"]}
    assert colleges == {"icfai": 0, "cmr": 1}


def test_each_college_gets_its_own_ranking(city):
    ibs_a, ibs_b, cmr_a = student("I1"), student("I2"), student("C1", college="cmr")
    for who, alias in ((ibs_a, "Chai Rider"), (ibs_b, "Pixel Peacock"), (cmr_a, "Haleem Hunter")):
        city.set_alias(who, alias, now=at(1, 8))
    visit(city, cmr_a, "paradise", at(1, 9))
    visit(city, cmr_a, "cafe-niloufer", at(1, 10))
    visit(city, ibs_a, "concu", at(1, 9))
    visit(city, ibs_b, "golconda-fort", at(1, 9))
    visit(city, ibs_b, "charminar", at(1, 10))

    board = city.get_state(ibs_a, now=at(2, 12))["leaderboard"]["by_college"]
    assert [(p["alias"], p["rank"], p["ruled"]) for p in board["icfai"]["players"]] == [("Pixel Peacock", 1, 2), ("Chai Rider", 2, 1)]
    assert board["icfai"]["me"]["rank"] == 2 and board["icfai"]["total_explorers"] == 2
    assert [(p["alias"], p["rank"]) for p in board["cmr"]["players"]] == [("Haleem Hunter", 1)]
    assert board["cmr"]["me"] is None and board["cmr"]["ruled"] == 2


def test_public_delay_defaults_to_five_seconds(city, monkeypatch):
    monkeypatch.delenv("CITY_PUBLIC_DELAY_SECONDS", raising=False)
    monkeypatch.delenv("CITY_PUBLIC_DELAY_MINUTES", raising=False)
    assert city.public_delay() == timedelta(seconds=5)


def test_other_players_visits_appear_after_the_privacy_delay(city):
    a, b = student("A1"), student("B1")
    city.set_alias(a, "Chai Rider", now=at(1, 9))
    city.set_alias(b, "Haleem Hunter", now=at(1, 9))
    visit(city, a, "golconda-fort", at(1, 10))
    visit(city, b, "golconda-fort", at(2, 10))
    visit(city, b, "golconda-fort", at(3, 10))

    # B sees their own takeover at once.
    spot_b, _ = place_state(city, b, "golconda-fort", at(3, 10, 5))
    assert spot_b["ruler"]["is_me"] is True
    # A still sees the old map picture for an hour, so nobody can be tracked live.
    spot_a, _ = place_state(city, a, "golconda-fort", at(3, 10, 30))
    assert spot_a["ruler"]["alias"] == "Chai Rider"
    # The aggregate leaderboard is live, so a friend's takeover shows at once.
    _, state_a = place_state(city, a, "golconda-fort", at(3, 10, 30))
    assert state_a["leaderboard"]["by_college"]["icfai"]["players"][0]["alias"] == "Haleem Hunter"
    assert state_a["leaderboard"]["by_college"]["icfai"]["players"][0]["ruled"] == 1
    spot_a, _ = place_state(city, a, "golconda-fort", at(3, 11, 1))
    assert spot_a["ruler"]["alias"] == "Haleem Hunter"


def test_lost_spots_are_reported_once(city):
    a, b = student("A1"), student("B1")
    city.set_alias(a, "Chai Rider", now=at(1, 9))
    city.set_alias(b, "Haleem Hunter", now=at(1, 9))
    visit(city, a, "kbr-park", at(1, 7))
    assert city.get_state(a, now=at(1, 8))["lost"] == []
    visit(city, b, "kbr-park", at(2, 7))
    visit(city, b, "kbr-park", at(3, 7))

    lost = city.get_state(a, now=at(3, 12))["lost"]
    assert [entry["place_id"] for entry in lost] == ["kbr-park"]
    assert lost[0]["new_ruler"]["alias"] == "Haleem Hunter"
    assert city.get_state(a, now=at(3, 13))["lost"] == []


def test_state_never_exposes_real_names_rolls_or_times(city):
    a = student("23STUQ0001", name="Asha Rao")
    b = student("9876543210", college="cmr", name="Bilal Khan")
    city.set_alias(a, "Chai Rider", now=at(1, 9))
    city.set_alias(b, "Haleem Hunter", now=at(1, 9))
    visit(city, a, "charminar", at(1, 10))
    visit(city, b, "paradise", at(1, 10))
    text = json.dumps(city.get_state(a, now=at(2, 12)))
    for secret in ("23STUQ0001", "9876543210", "Asha Rao", "Bilal Khan", "visited_at", "distance_m", "accuracy"):
        assert secret not in text


def test_anti_cheat_cooldown_speed_and_hourly_cap(city):
    a = student("A1")
    city.set_alias(a, "Chai Rider", now=at(1, 9))
    assert visit(city, a, "charminar", at(1, 10))["outcome"] == "counted"
    assert visit(city, a, "chowmahalla-palace", at(1, 10, 2))["outcome"] == "cooldown"
    # About 17 km in 5 minutes is far faster than any road trip.
    assert visit(city, a, "gandipet-lakefront", at(1, 10, 5))["outcome"] == "too_fast"

    old_city = ["chowmahalla-palace", "pista-house", "shadab", "hotel-nayaab",
                "salar-jung-museum", "moazzam-jahi-market", "subhan-bakery", "gokul-chat"]
    outcomes = [visit(city, a, place, at(1, 10, 6 + 4 * i))["outcome"] for i, place in enumerate(old_city)]
    assert outcomes[:7] == ["counted"] * 7
    assert outcomes[7] == "hourly_limit"


def test_daily_quests_award_xp_once(city):
    a = student("A1")
    city.set_alias(a, "Chai Rider", now=at(1, 9))
    first = visit(city, a, "concu", at(1, 10))
    assert {"id": "anywhere", "title": "Check in anywhere", "xp": 20} in first["quests_completed"]
    state = city.get_state(a, now=at(1, 11))
    quests = {q["id"]: q for q in state["quests"]}
    assert len(quests) == 3 and quests["anywhere"]["done"] is True
    assert state["player"]["xp"] == first["xp_gained"]
    second = visit(city, a, "roastery-coffee-house", at(1, 10, 10))
    assert all(q["id"] != "anywhere" for q in second["quests_completed"])


def test_account_deletion_removes_city_data(city):
    a = student("A1")
    city.set_alias(a, "Chai Rider", now=at(1, 9))
    visit(city, a, "charminar", at(1, 10))
    assert city.delete_player_data("icfai", "a1") == 1
    assert city.get_state(a, now=at(1, 11))["player"] is None


@pytest.fixture
def api(city, monkeypatch):
    import routers.city as city_router

    sessions = {"tok-a": student("A1"), "tok-b": student("B1", college="cmr")}
    monkeypatch.setattr(city_router, "session_store", SimpleNamespace(get=sessions.get))
    monkeypatch.setattr(city, "utc_now", lambda: at(20, 12))
    app = FastAPI()
    app.include_router(city_router.router)
    return TestClient(app)


def test_api_flow_and_errors(api, monkeypatch):
    from services.city_places import PLACES_BY_ID

    assert api.post("/city/state", json={"token": "nope"}).status_code == 401
    state = api.post("/city/state", json={"token": "tok-a"}).json()["data"]
    assert state["player"] is None and len(state["places"]) == 53

    spot = PLACES_BY_ID["ikea-hitec"]
    body = {"token": "tok-a", "place_id": "ikea-hitec", "latitude": spot.lat, "longitude": spot.lng, "accuracy": 10}
    blocked = api.post("/city/check-in", json=body)
    assert blocked.status_code == 409 and blocked.json()["error_code"] == "ALIAS_REQUIRED"

    assert api.post("/city/alias", json={"token": "tok-a", "alias": "Chai Rider"}).status_code == 200
    taken = api.post("/city/alias", json={"token": "tok-b", "alias": "chai-rider"})
    assert taken.status_code == 409 and taken.json()["error_code"] == "ALIAS_TAKEN"

    counted = api.post("/city/check-in", json=body).json()["data"]
    assert counted["outcome"] == "counted" and counted["took_over"] is True
    assert api.post("/city/check-in", json={**body, "place_id": "nowhere"}).status_code == 404
    assert api.post("/city/check-in", json={**body, "latitude": 123}).status_code == 422

    monkeypatch.setenv("CITY_CLASH_ENABLED", "false")
    assert api.post("/city/state", json={"token": "tok-a"}).status_code == 503


def test_migration_matches_models(tmp_path):
    import importlib.util
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    path = next((p for p in __import__("pathlib").Path(__file__).resolve().parents[1].joinpath("alembic", "versions").glob("*_0037_create_city_clash.py")))
    spec = importlib.util.spec_from_file_location("city_migration", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    assert migration.down_revision == "20261217_0036"

    engine = create_engine(f"sqlite:///{tmp_path / 'migration.db'}")
    with engine.begin() as connection:
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
    inspector = inspect(engine)
    assert {"city_players", "city_visits", "city_quest_claims"} <= set(inspector.get_table_names())
    columns = {c["name"] for c in inspector.get_columns("city_visits")}
    assert {"player_id", "place_id", "game_day", "visited_at", "distance_m", "accuracy_m", "xp", "first_visit"} <= columns
    assert "latitude" not in columns and "longitude" not in columns

    with engine.begin() as connection:
        with Operations.context(MigrationContext.configure(connection)):
            migration.downgrade()
    assert not {"city_players", "city_visits", "city_quest_claims"} & set(inspect(engine).get_table_names())
