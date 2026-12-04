#!/usr/bin/env bash
set -euo pipefail

ENV_FILE=""
trap '[[ -n "$ENV_FILE" ]] && rm -f "$ENV_FILE"' EXIT

: "${LAMBDA_INTERCEPT_SECRET:?Set LAMBDA_INTERCEPT_SECRET before deployment}"
command -v aws >/dev/null
command -v jq >/dev/null
command -v zip >/dev/null

PACKAGE="lambda-function.zip"
FUNCTION_NAME="${LAMBDA_FUNCTION_NAME:-attend75-proxy}"
rm -f "$PACKAGE"
zip -q "$PACKAGE" lambda_function.py

for REGION in ap-south-1 ap-southeast-1; do
  if [[ "$REGION" == "ap-south-1" ]]; then
    LAYER_FILE="layer_arn_mumbai.txt"
  else
    LAYER_FILE="layer_arn_singapore.txt"
  fi
  [[ -s "$LAYER_FILE" ]] || { echo "Missing $LAYER_FILE; deploy the OCR layer first" >&2; exit 1; }
  LAYER_ARN=$(<"$LAYER_FILE")

  aws lambda update-function-code \
    --function-name "$FUNCTION_NAME" \
    --zip-file "fileb://$PACKAGE" \
    --region "$REGION" \
    --output json >/dev/null
  aws lambda wait function-updated --function-name "$FUNCTION_NAME" --region "$REGION"

  CURRENT_ENV=$(aws lambda get-function-configuration \
    --function-name "$FUNCTION_NAME" \
    --region "$REGION" \
    --query 'Environment.Variables' \
    --output json)
  if [[ -z "$CURRENT_ENV" || "$CURRENT_ENV" == "null" ]]; then
    CURRENT_ENV='{}'
  fi
  UPDATED_ENV=$(jq -c --arg secret "$LAMBDA_INTERCEPT_SECRET" \
    '. + {LAMBDA_INTERCEPT_SECRET: $secret}' <<<"$CURRENT_ENV")

  ENV_FILE=$(mktemp)
  chmod 600 "$ENV_FILE"
  jq -n --argjson variables "$UPDATED_ENV" '{Variables: $variables}' > "$ENV_FILE"

  aws lambda update-function-configuration \
    --function-name "$FUNCTION_NAME" \
    --layers "$LAYER_ARN" \
    --timeout 90 \
    --memory-size 1536 \
    --environment "file://$ENV_FILE" \
    --region "$REGION" \
    --output json >/dev/null
  rm -f "$ENV_FILE"
  ENV_FILE=""
  aws lambda wait function-updated --function-name "$FUNCTION_NAME" --region "$REGION"
done

for URL in \
  "https://rtqxcric1k.execute-api.ap-south-1.amazonaws.com/proxy/health" \
  "https://pkro6m3w2e.execute-api.ap-southeast-1.amazonaws.com/proxy/health"; do
  RESPONSE=$(curl --fail --silent --show-error "$URL")
  [[ $(jq -r '.contract_version' <<<"$RESPONSE") == "1" ]] || {
    echo "Contract health check failed for $URL" >&2
    exit 1
  }
done

echo "Lambda contract v1 deployed and health checks passed."
echo "Set the same LAMBDA_INTERCEPT_SECRET on the Attend75 backend before enabling AWS_LAMBDA_ENDPOINTS."
