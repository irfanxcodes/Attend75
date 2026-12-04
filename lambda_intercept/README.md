# Attend75 Lambda portal login intercept

This directory is the source of truth for the Lambda login function. Do not edit the function in the AWS console.

## Contract

### Health

```http
GET /health
```

Returns `{"status":"ok","contract_version":1}` without contacting the portal.

### Login

```http
POST /intercept/v1/login
Content-Type: application/json
X-Intercept-Key: <shared secret>

{"roll_number":"...","password":"..."}
```

The function performs the portal login page GET, CAPTCHA GET, OCR, and login POST in one invocation. It returns `contract_version: 1`, a canonical result code, and portal cookies only on success.

Canonical codes are `LOGIN_SUCCESS`, `INVALID_USERNAME`, `INCORRECT_PASSWORD`, `CAPTCHA_FAILED`, `PORTAL_BLOCKED`, `SESSION_EXPIRED`, `LOGIN_FAILED`, and `INTERNAL_ERROR`.

`/sz/*` remains an ordinary portal proxy. Credentials are never detected or intercepted on proxy requests.

## Security

- Set `LAMBDA_INTERCEPT_SECRET` on Lambda and the backend to the same random value.
- The handler does not log request bodies, passwords, roll numbers, CAPTCHA solutions, cookie values, or raw exceptions.
- Keep CloudWatch retention and IAM access restricted.
- Portal cookies appear only in the successful backend-facing response because the backend needs them for subsequent authenticated requests.

Generate a secret locally, for example:

```bash
openssl rand -hex 32
```

Do not commit the value.

## Local verification

From the repository root:

```bash
./.venv/bin/python -m pytest -q lambda_intercept/tests/test_lambda_function.py
```

The tests mock the portal and OCR. They do not send credentials or make network requests.

## Build

Dependency versions are pinned in `requirements.txt`. The layer scripts package the OCR dependencies; `Dockerfile` is the container alternative.

```bash
cd lambda_intercept
./build_layer.sh
```

Review the resulting layer before deployment. ZIP files and generated layer ARN files are deployment artifacts and must remain untracked.

## Deployment

Deployment changes AWS and is not part of local verification. After approval:

```bash
cd lambda_intercept
export LAMBDA_INTERCEPT_SECRET='<same random value configured on backend>'
./deploy_layer.sh       # only when the OCR layer needs publishing
./deploy_function.sh
```

`deploy_function.sh` updates both configured regions, preserves existing Lambda environment variables, sets the intercept secret, and checks contract version 1 through `/health`.

Enable `AWS_LAMBDA_ENDPOINTS` only after both health checks pass and the backend has the matching `LAMBDA_INTERCEPT_SECRET`. Keep API Gateway/direct tiers enabled for fallback.

## Rollback

Disable `AWS_LAMBDA_ENDPOINTS` in the backend and restart the single Attend75 backend process. Login then falls through to API Gateway/direct access. Do not delete Lambda versions during rollback.
