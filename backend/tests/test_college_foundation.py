import pytest
from pydantic import ValidationError

from colleges.icfai.scraper import (
    PortalAuthenticationError as IcfaiAuthenticationError,
    PortalNetworkError as IcfaiNetworkError,
    PortalScraper as IcfaiPortalScraper,
)
from colleges.registry import (
    DEFAULT_COLLEGE_ID,
    get_college_definition,
    is_college_login_enabled,
    list_colleges,
    resolve_login_college_id,
)
from models.schemas import LoginRequest
from scrapers.portal_scraper import (
    PortalAuthenticationError as LegacyAuthenticationError,
    PortalNetworkError as LegacyNetworkError,
    PortalScraper as LegacyPortalScraper,
)


def test_legacy_login_payload_defaults_to_icfai_without_changing_credentials():
    payload = LoginRequest.model_validate({"roll_number": " 24ABC123 ", "password": " secret "})

    assert payload.college_id == "icfai"
    assert payload.roll_number == "24ABC123"
    assert payload.password == "secret"


def test_existing_login_aliases_still_default_to_icfai():
    payload = LoginRequest.model_validate({"username": "ROLL1", "passcode": "pw"})

    assert payload.model_dump() == {
        "roll_number": "ROLL1",
        "password": "pw",
        "college_id": "icfai",
        "keep_signed_in": False,
    }


def test_explicit_icfai_and_camel_case_college_alias_are_supported():
    payload = LoginRequest.model_validate(
        {"login_id": "ROLL1", "password": "pw", "collegeId": "ICFAI"}
    )

    assert payload.college_id == "icfai"


def test_unknown_college_is_rejected_instead_of_defaulted():
    with pytest.raises(ValidationError, match="Unknown college_id"):
        LoginRequest.model_validate(
            {"roll_number": "ROLL1", "password": "pw", "college_id": "unknown"}
        )


def test_registry_has_icfai_enabled_by_default():
    assert DEFAULT_COLLEGE_ID == "icfai"
    assert [college.college_id for college in list_colleges()] == ["icfai"]
    assert get_college_definition().login_enabled is True
    assert is_college_login_enabled("icfai") is True
    assert resolve_login_college_id("icfai") == "icfai"


def test_legacy_scraper_import_is_the_same_icfai_implementation():
    assert LegacyPortalScraper is IcfaiPortalScraper
    assert LegacyAuthenticationError is IcfaiAuthenticationError
    assert LegacyNetworkError is IcfaiNetworkError
