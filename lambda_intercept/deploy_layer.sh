#!/usr/bin/env bash
set -euo pipefail

command -v aws >/dev/null
command -v jq >/dev/null

LAYER_ZIP="ddddocr-layer.zip"
[[ -f "$LAYER_ZIP" ]] || { echo "$LAYER_ZIP not found; run ./build_layer.sh first" >&2; exit 1; }

LAYER_BYTES=$(stat -f%z "$LAYER_ZIP" 2>/dev/null || stat -c%s "$LAYER_ZIP")
DIRECT_UPLOAD_LIMIT=$((50 * 1024 * 1024))
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

for REGION in ap-south-1 ap-southeast-1; do
  if (( LAYER_BYTES > DIRECT_UPLOAD_LIMIT )); then
    BUCKET="attend75-lambda-artifacts-${ACCOUNT_ID}-${REGION}"
    if ! aws s3api head-bucket --bucket "$BUCKET" 2>/dev/null; then
      aws s3api create-bucket \
        --bucket "$BUCKET" \
        --region "$REGION" \
        --create-bucket-configuration "LocationConstraint=$REGION" \
        --output json >/dev/null
    fi
    KEY="layers/ddddocr-$(shasum -a 256 "$LAYER_ZIP" | awk '{print $1}').zip"
    aws s3 cp "$LAYER_ZIP" "s3://${BUCKET}/${KEY}" --region "$REGION" --only-show-errors
    CONTENT_ARGS=(--content "S3Bucket=$BUCKET,S3Key=$KEY")
  else
    CONTENT_ARGS=(--zip-file "fileb://$LAYER_ZIP")
  fi

  RESULT=$(aws lambda publish-layer-version \
    --layer-name ddddocr \
    --description "Pinned ddddocr OCR dependencies for Attend75 contract v1" \
    --compatible-runtimes python3.11 \
    "${CONTENT_ARGS[@]}" \
    --region "$REGION" \
    --output json)

  LAYER_VERSION_ARN=$(jq -r '.LayerVersionArn' <<<"$RESULT")
  if [[ "$REGION" == "ap-south-1" ]]; then
    printf '%s\n' "$LAYER_VERSION_ARN" > layer_arn_mumbai.txt
  else
    printf '%s\n' "$LAYER_VERSION_ARN" > layer_arn_singapore.txt
  fi
done

echo "OCR layer published in both regions. Next: ./deploy_function.sh"
