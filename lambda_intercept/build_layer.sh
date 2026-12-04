#!/usr/bin/env bash
set -euo pipefail

LAYER_DIR="layer"
PYTHON_DIR="$LAYER_DIR/python"
OUTPUT="ddddocr-layer.zip"
MAX_UNCOMPRESSED_BYTES=$((250 * 1024 * 1024))

rm -rf "$LAYER_DIR"
rm -f "$OUTPUT"
mkdir -p "$PYTHON_DIR"

docker run --rm \
  --entrypoint /bin/bash \
  -v "$(pwd):/workspace" \
  -w /workspace \
  public.ecr.aws/lambda/python:3.11 \
  -c "pip install --no-cache-dir --target '$PYTHON_DIR' -r requirements.txt"

find "$PYTHON_DIR" -name '*.pyc' -delete
find "$PYTHON_DIR" -name '__pycache__' -type d -prune -exec rm -rf {} + 2>/dev/null || true
find "$PYTHON_DIR" -type d \( -name tests -o -name test \) -prune -exec rm -rf {} + 2>/dev/null || true

UNCOMPRESSED_BYTES=$(du -sk "$PYTHON_DIR" | awk '{print $1 * 1024}')
if (( UNCOMPRESSED_BYTES > MAX_UNCOMPRESSED_BYTES )); then
  echo "Layer is too large after extraction: $((UNCOMPRESSED_BYTES / 1024 / 1024)) MiB" >&2
  exit 1
fi

(
  cd "$LAYER_DIR"
  zip -r9 -q "../$OUTPUT" .
)

printf 'Layer ready: %s compressed, %s uncompressed\n' \
  "$(du -h "$OUTPUT" | awk '{print $1}')" \
  "$(du -sh "$PYTHON_DIR" | awk '{print $1}')"
