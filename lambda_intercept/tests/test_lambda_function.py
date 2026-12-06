import json
import logging
import sys
import types
from urllib.parse import parse_qs

import pytest
from urllib3._collections import HTTPHeaderDict

from lambda_intercept import lambda_function as subject


SECRET = "intercept-secret-value"
ROLL = "24FMUCHH014059"
PASSWORD = "password-secret-value"
CAPTCHA = "A1B2C"


class FakeResponse:
    def __init__(self, status=200, data=b"", headers=None):
        self.status = status
        self.data = data
        self.headers = HTTPHeaderDict()
        for name, value in headers or []:
            self.headers.add(name, value)


class FakeHttp:
    def __init__(self, responses):
        self.responses = list(responses)
        self.requests = []

    def request(self, method, url, **kwargs):
        self.requests.append((method, url, kwargs))
        response = self.responses.pop(0)
        if isinstance(response, BaseException):
            raise response
        return response


def response_body(response):
    return json.loads(response["body"])


def intercept_event(body=None, key=SECRET):
    return {
        "httpMethod": "POST",
        "path": "/intercept/v1/login",
        "headers": {"X-Intercept-Key": key} if key is not None else {},
        "body": json.dumps(body if body is not None else {"roll_number": ROLL, "password": PASSWORD}),
        "isBase64Encoded": False,
    }


def install_ocr(monkeypatch, result=CAPTCHA, error=None):
    class FakeOcr:
        def __init__(self, show_ad):
            assert show_ad is False

        def classification(self, image):
            assert image == b"captcha-image"
            if error:
                raise error
            return result

    monkeypatch.setitem(sys.modules, "ddddocr", types.SimpleNamespace(DdddOcr=FakeOcr))


def login_responses(final_response=None):
    login_html = b"""
        <form>
          <input type="hidden" name="__VIEWSTATE" value="view-state-value">
          <input value="event-value" name="__EVENTVALIDATION" type="hidden">
        </form>
    """
    return [
        FakeResponse(
            data=login_html,
            headers=[
                ("Set-Cookie", "ASP.NET_SessionId=session-cookie-secret; Path=/; HttpOnly"),
                ("Set-Cookie", "Route=route-cookie-secret; Expires=Wed, 09 Jun 2027 10:18:14 GMT; Path=/"),
            ],
        ),
        FakeResponse(
            data=b"captcha-image",
            headers=[("Set-Cookie", "Captcha=captcha-cookie-secret; Path=/")],
        ),
        final_response
        or FakeResponse(
            status=302,
            headers=[
                ("Location", "/sz/Index.aspx"),
                ("Set-Cookie", "UserID=user-cookie-secret; Path=/"),
            ],
        ),
    ]


@pytest.fixture(autouse=True)
def configured_secret(monkeypatch):
    monkeypatch.setenv("LAMBDA_INTERCEPT_SECRET", SECRET)
    monkeypatch.setattr(subject, "_ocr_model", None)


def test_health_contract_does_not_require_auth(monkeypatch):
    monkeypatch.delenv("LAMBDA_INTERCEPT_SECRET")

    response = subject.lambda_handler({"httpMethod": "GET", "path": "/health"}, None)

    assert response["statusCode"] == 200
    assert response_body(response) == {"status": "ok", "contract_version": 1}


def test_password_normalization_matches_portal_maxlength():
    assert subject._normalize_password("short") == "short"
    assert subject._normalize_password("1234567890EXTRA") == "1234567890"


def test_ocr_model_is_reused_in_warm_environment(monkeypatch):
    created = 0

    class CountingOcr:
        def __init__(self, show_ad=False):
            nonlocal created
            created += 1

        def classification(self, _image):
            return CAPTCHA

    monkeypatch.setitem(sys.modules, "ddddocr", types.SimpleNamespace(DdddOcr=CountingOcr))

    assert subject._solve_captcha(b"first") == CAPTCHA
    assert subject._solve_captcha(b"second") == CAPTCHA
    assert created == 1


def test_missing_server_secret_returns_503(monkeypatch):
    monkeypatch.delenv("LAMBDA_INTERCEPT_SECRET")

    response = subject.lambda_handler(intercept_event(), None)

    assert response["statusCode"] == 503
    assert response_body(response)["code"] == "INTERNAL_ERROR"


@pytest.mark.parametrize("key", [None, "", "wrong-secret"])
def test_missing_or_wrong_client_secret_returns_403(key):
    response = subject.lambda_handler(intercept_event(key=key), None)

    assert response["statusCode"] == 403
    assert response_body(response)["code"] == "LOGIN_FAILED"


@pytest.mark.parametrize(
    "raw_body",
    ["not-json", "[]", json.dumps({"roll_number": ROLL}), json.dumps({"password": PASSWORD})],
)
def test_malformed_payload_returns_400(raw_body):
    event = intercept_event()
    event["body"] = raw_body

    response = subject.lambda_handler(event, None)

    assert response["statusCode"] == 400
    assert response_body(response)["code"] == "LOGIN_FAILED"


def test_success_uses_three_request_sequence_canonical_field_and_all_cookies(monkeypatch):
    install_ocr(monkeypatch)
    fake_http = FakeHttp(login_responses())
    monkeypatch.setattr(subject, "http", fake_http)

    response = subject.lambda_handler(intercept_event(), None)

    assert response["statusCode"] == 200
    assert response_body(response) == {
        "success": True,
        "code": "LOGIN_SUCCESS",
        "message": "Login successful",
        "contract_version": 1,
        "cookies": {
            "ASP.NET_SessionId": "session-cookie-secret",
            "Route": "route-cookie-secret",
            "Captcha": "captcha-cookie-secret",
            "UserID": "user-cookie-secret",
        },
    }
    assert [(method, url.rsplit(subject.PORTAL_BASE_URL, 1)[-1]) for method, url, _ in fake_http.requests] == [
        ("GET", "/sz/login.aspx"),
        ("GET", "/sz/captchimage.ashx"),
        ("POST", "/sz/login.aspx"),
    ]

    captcha_cookie = fake_http.requests[1][2]["headers"]["Cookie"]
    assert "ASP.NET_SessionId=session-cookie-secret" in captcha_cookie
    assert "Route=route-cookie-secret" in captcha_cookie

    post = fake_http.requests[2][2]
    assert post["headers"]["Origin"] == subject.PORTAL_BASE_URL
    post_cookie = post["headers"]["Cookie"]
    assert "ASP.NET_SessionId=session-cookie-secret" in post_cookie
    assert "Route=route-cookie-secret" in post_cookie
    assert "Captcha=captcha-cookie-secret" in post_cookie
    form = parse_qs(post["body"], keep_blank_values=True)
    assert form["txtLogin"] == [ROLL]
    assert form["txtPassword"] == [PASSWORD[:10]]
    assert form["txtCaptcha"] == [CAPTCHA]
    assert "txtCapcha" not in form
    assert form["__VIEWSTATE"] == ["view-state-value"]

    serialized_response = json.dumps(response)
    for forbidden in (ROLL, PASSWORD, CAPTCHA):
        assert forbidden not in serialized_response


def test_sz_login_is_an_ordinary_proxy_and_not_an_intercept(monkeypatch):
    fake_http = FakeHttp([FakeResponse(data=b"portal response", headers=[("Content-Type", "text/plain")])])
    monkeypatch.setattr(subject, "http", fake_http)
    event = {
        "httpMethod": "POST",
        "path": "/sz/login.aspx",
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps({"roll_number": ROLL, "password": PASSWORD}),
    }

    response = subject.lambda_handler(event, None)

    assert response["statusCode"] == 200
    assert response["body"] == "portal response"
    assert len(fake_http.requests) == 1
    assert fake_http.requests[0][0:2] == ("POST", f"{subject.PORTAL_BASE_URL}/sz/login.aspx")


@pytest.mark.parametrize(
    ("status", "html", "expected_code"),
    [
        (200, "Invalid login id", "INVALID_USERNAME"),
        (403, "Invalid login id", "INVALID_USERNAME"),
        (200, "Incorrect password", "INCORRECT_PASSWORD"),
        (403, "Incorrect password", "INCORRECT_PASSWORD"),
        (200, "Incorrect Captcha", "CAPTCHA_FAILED"),
        (403, "", "PORTAL_BLOCKED"),
        (200, "Session has expired", "SESSION_EXPIRED"),
        (200, "Unexpected portal page", "LOGIN_FAILED"),
    ],
)
def test_portal_error_mappings(monkeypatch, status, html, expected_code):
    install_ocr(monkeypatch)
    final = FakeResponse(status=status, data=html.encode())
    monkeypatch.setattr(subject, "http", FakeHttp(login_responses(final)))

    response = subject.lambda_handler(intercept_event(), None)

    assert response["statusCode"] == 200
    assert response_body(response)["code"] == expected_code
    assert response_body(response)["success"] is False


def test_ocr_failure_maps_to_captcha_failed(monkeypatch):
    install_ocr(monkeypatch, error=RuntimeError("OCR raw secret detail"))
    fake_http = FakeHttp(login_responses()[:2])
    monkeypatch.setattr(subject, "http", fake_http)

    response = subject.lambda_handler(intercept_event(), None)

    assert response_body(response)["code"] == "CAPTCHA_FAILED"
    assert len(fake_http.requests) == 2
    assert "OCR raw secret detail" not in json.dumps(response)


def test_internal_errors_do_not_log_or_return_sensitive_values(monkeypatch, caplog):
    raw_exception = f"failure {ROLL} {PASSWORD} {CAPTCHA} cookie-secret request-body-secret"
    monkeypatch.setattr(subject, "http", FakeHttp([RuntimeError(raw_exception)]))
    event = intercept_event()
    event["body"] = json.dumps(
        {"roll_number": ROLL, "password": PASSWORD, "extra": "request-body-secret"}
    )

    with caplog.at_level(logging.INFO):
        response = subject.lambda_handler(event, None)

    assert response["statusCode"] == 500
    assert response_body(response)["code"] == "INTERNAL_ERROR"
    combined = caplog.text + json.dumps(response)
    for forbidden in (ROLL, PASSWORD, CAPTCHA, "cookie-secret", "request-body-secret", raw_exception, SECRET):
        assert forbidden not in combined


def test_repeated_proxy_set_cookie_headers_remain_separate(monkeypatch):
    fake_http = FakeHttp(
        [
            FakeResponse(
                data=b"ok",
                headers=[
                    ("Content-Type", "text/plain"),
                    ("Set-Cookie", "first=one; Path=/"),
                    ("Set-Cookie", "second=two; Expires=Wed, 09 Jun 2027 10:18:14 GMT; Path=/"),
                ],
            )
        ]
    )
    monkeypatch.setattr(subject, "http", fake_http)

    response = subject.lambda_handler({"httpMethod": "GET", "path": "/sz/Index.aspx"}, None)

    assert response["multiValueHeaders"]["Set-Cookie"] == [
        "first=one; Path=/",
        "second=two; Expires=Wed, 09 Jun 2027 10:18:14 GMT; Path=/",
    ]
