#!/usr/bin/env python3
"""Extract missing page structure with Gemini native vision for the private proof."""

from __future__ import annotations

import argparse
import base64
import json
import os
import time
from pathlib import Path

import requests
from dotenv import dotenv_values

PROOF_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ENV = Path("/Users/ibranansari/Desktop/Attend75/backend/.env")

PROMPT = """You are transcribing source pages for a learning-system benchmark.
Be a document reader, not a teacher. Do not explain, summarise, correct or add facts.
For each supplied page image:
1. Preserve the reading order and exact visible wording.
2. Preserve Indian-number formatting and currency symbols exactly where visible.
3. Transcribe mathematical expressions into LaTeX as well as visible text.
4. Record visual relationships such as a timeline, arrows, or table cells.
5. Mark anything genuinely unreadable instead of guessing.
Return one JSON object with this shape:
{
  "pages": [{
    "page": 591,
    "title": "...",
    "ordered_text": ["..."],
    "formulas": [{"latex": "...", "visible_meaning": "..."}],
    "tables": [{"headers": ["..."], "rows": [["..."]]}],
    "visual_relations": ["..."],
    "uncertain_items": ["..."],
    "confidence": 0.0
  }]
}
Use only page numbers supplied in the labels. Output JSON only."""


def extract(model: str, pages_dir: Path, page_numbers: list[int], api_key: str) -> tuple[dict, float]:
    parts: list[dict] = [{"text": PROMPT}]
    for number in page_numbers:
        image = pages_dir / f"page-{number}.png"
        parts.append({"text": f"PAGE {number}"})
        parts.append({
            "inlineData": {
                "mimeType": "image/png",
                "data": base64.b64encode(image.read_bytes()).decode("ascii"),
            }
        })
    payload = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "temperature": 0,
            "maxOutputTokens": 8192,
            "responseMimeType": "application/json",
        },
    }
    started = time.perf_counter()
    response = requests.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
        json=payload,
        timeout=180,
    )
    seconds = time.perf_counter() - started
    if not response.ok:
        raise RuntimeError(f"Gemini {model} failed ({response.status_code}): {response.text[:500]}")
    body = response.json()
    text = "".join(
        part.get("text", "")
        for candidate in body.get("candidates", [])
        for part in candidate.get("content", {}).get("parts", [])
    )
    return json.loads(text), seconds


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--pages-dir", type=Path, required=True)
    parser.add_argument("--pages", nargs="+", type=int, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--env", type=Path, default=DEFAULT_ENV)
    args = parser.parse_args()

    config = {**dotenv_values(args.env), **os.environ}
    key = str(config.get("GEMINI_API_KEY", "")).strip()
    if not key:
        raise SystemExit("GEMINI_API_KEY is not configured")
    result, seconds = extract(args.model, args.pages_dir, args.pages, key)
    wrapped = {"engine": "gemini_vision", "model": args.model, "seconds": round(seconds, 3), "result": result}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(wrapped, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"{args.model}: {seconds:.2f}s")
    for page in result.get("pages", []):
        print(page.get("page"), "|", " | ".join(page.get("ordered_text", [])))


if __name__ == "__main__":
    main()
