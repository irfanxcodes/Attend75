from datetime import datetime, timedelta

from services.api_gateway_rotator import APIGatewayRotator
from services.tier_selector import lambda_login_enabled


def test_lambda_login_can_be_disabled_without_removing_configuration(monkeypatch):
    monkeypatch.setenv("AWS_LAMBDA_LOGIN_ENABLED", "false")
    assert lambda_login_enabled() is False

    monkeypatch.setenv("AWS_LAMBDA_LOGIN_ENABLED", "true")
    assert lambda_login_enabled() is True


def test_disabled_lambda_login_selects_api_gateway(monkeypatch):
    import services.api_gateway_rotator as api_module
    import services.lambda_rotator as lambda_module
    from services.tier_selector import get_scraper_config

    class ForbiddenLambda:
        def any_available(self):
            raise AssertionError("disabled Lambda must not be selected")

    class MumbaiGateway:
        def any_available(self):
            return True

        def get_gateway_url(self):
            return "https://mumbai.example/fireprox"

    monkeypatch.setenv("AWS_LAMBDA_LOGIN_ENABLED", "false")
    monkeypatch.setattr(lambda_module, "lambda_rotator", ForbiddenLambda())
    monkeypatch.setattr(api_module, "api_gateway_rotator", MumbaiGateway())

    assert get_scraper_config() == ("https://mumbai.example/fireprox/sz", "/fireprox")


def test_api_gateway_always_prefers_first_available_region(monkeypatch):
    monkeypatch.setenv(
        "AWS_API_GATEWAY_ENDPOINTS",
        "https://mumbai.example/fireprox,https://singapore.example/fireprox,https://virginia.example/fireprox",
    )
    rotator = APIGatewayRotator()
    rotator._current_index = 2
    rotator._usage_count = 999

    assert rotator.get_gateway_url() == "https://mumbai.example/fireprox"
    assert rotator._current_index == 0


def test_api_gateway_falls_back_in_priority_order(monkeypatch):
    monkeypatch.setenv(
        "AWS_API_GATEWAY_ENDPOINTS",
        "https://mumbai.example/fireprox,https://singapore.example/fireprox,https://virginia.example/fireprox",
    )
    rotator = APIGatewayRotator()
    rotator._blocked_until[0] = datetime.utcnow() + timedelta(minutes=5)

    assert rotator.get_gateway_url() == "https://singapore.example/fireprox"
    assert rotator._current_index == 1
