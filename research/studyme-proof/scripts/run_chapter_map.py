#!/usr/bin/env python3
"""Run the same chapter-map task through one authorized model endpoint."""

from __future__ import annotations

import argparse
import json
import os
import re
import time
from pathlib import Path
from typing import Any

import requests
from dotenv import dotenv_values

PROOF_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ENV = Path("/Users/ibranansari/Desktop/Attend75/backend/.env")

MODEL_ALIASES = {
    "gemini-hydrogen": ("gemini", "gemini-4-hydrogen"),
    "gemini-flash": ("gemini", "gemini-3.8-flash"),
    "gemini-lite": ("gemini", "gemini-3.5-flash-lite"),
    "groq-120b": ("groq", "openai/gpt-oss-120b"),
    "groq-20b": ("groq", "openai/gpt-oss-20b"),
}


def parse_json_text(text: str) -> tuple[Any, bool]:
    cleaned = text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    candidates = [cleaned]
    # Some models emit LaTeX such as \frac inside JSON strings without escaping
    # the backslash. Keep this repair visible in the benchmark rather than
    # silently treating the response as schema-valid.
    candidates.append(re.sub(r'(?<!\\)\\(?!["\\/bfnrtu])', r'\\\\', cleaned))
    for index, candidate in enumerate(candidates):
        try:
            return json.loads(candidate), index > 0
        except json.JSONDecodeError:
            start, end = candidate.find("{"), candidate.rfind("}")
            if start >= 0 and end > start:
                try:
                    return json.loads(candidate[start : end + 1]), index > 0
                except json.JSONDecodeError:
                    pass
    raise json.JSONDecodeError("Could not parse model output after conservative repair", cleaned, 0)


def call_gemini(model: str, prompt: str, key: str) -> tuple[str, dict, float]:
    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0,
            "maxOutputTokens": 12000,
            "responseMimeType": "application/json",
        },
    }
    delays = [0, 8, 20, 40]
    last = None
    for delay in delays:
        if delay:
            time.sleep(delay)
        started = time.perf_counter()
        response = requests.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            headers={"x-goog-api-key": key, "Content-Type": "application/json"},
            json=payload,
            timeout=240,
        )
        seconds = time.perf_counter() - started
        last = response
        if response.ok:
            body = response.json()
            text = "".join(
                part.get("text", "")
                for candidate in body.get("candidates", [])
                for part in candidate.get("content", {}).get("parts", [])
            )
            return text, body.get("usageMetadata", {}), seconds
        if response.status_code not in (429, 500, 502, 503, 504):
            break
    assert last is not None
    raise RuntimeError(f"Gemini {model} failed ({last.status_code}): {last.text[:600]}")


def call_groq(model: str, prompt: str, key: str) -> tuple[str, dict, float]:
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0,
        "max_completion_tokens": 8000,
        "reasoning_effort": "low",
        "response_format": {"type": "json_object"},
    }
    started = time.perf_counter()
    response = requests.post(
        "https://api.groq.com/openai/v1/chat/completions",
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        json=payload,
        timeout=180,
    )
    seconds = time.perf_counter() - started
    if not response.ok:
        raise RuntimeError(f"Groq {model} failed ({response.status_code}): {response.text[:600]}")
    body = response.json()
    text = body["choices"][0]["message"].get("content", "")
    return text, body.get("usage", {}), seconds


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", choices=sorted(MODEL_ALIASES), required=True)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--run", type=int, default=1)
    parser.add_argument("--output-dir", type=Path, default=PROOF_ROOT / "outputs" / "maps")
    parser.add_argument("--env", type=Path, default=DEFAULT_ENV)
    args = parser.parse_args()

    config = {**dotenv_values(args.env), **os.environ}
    prompt_template = (PROOF_ROOT / "inputs" / "chapter-map-prompt.txt").read_text(encoding="utf-8")
    source_text = args.source.read_text(encoding="utf-8")
    prompt = prompt_template + "\n" + source_text
    provider, model_id = MODEL_ALIASES[args.model]

    started = time.perf_counter()
    status = "ok"
    error = None
    text = ""
    usage: dict = {}
    call_seconds = 0.0
    parsed = None
    json_repaired = False
    try:
        if provider == "gemini":
            key = str(config.get("GEMINI_API_KEY", "")).strip()
            text, usage, call_seconds = call_gemini(model_id, prompt, key)
        else:
            key = str(config.get("GROQ_API_KEY", "")).strip()
            text, usage, call_seconds = call_groq(model_id, prompt, key)
        parsed, json_repaired = parse_json_text(text)
    except Exception as exc:
        status = "failed"
        error = f"{type(exc).__name__}: {exc}"

    wrapper = {
        "status": status,
        "provider": provider,
        "model": model_id,
        "alias": args.model,
        "run": args.run,
        "source_file": args.source.name,
        "prompt_chars": len(prompt),
        "call_seconds": round(call_seconds, 3),
        "total_seconds": round(time.perf_counter() - started, 3),
        "usage": usage,
        "json_repaired": json_repaired,
        "error": error,
        "result": parsed,
        "raw_text": text if parsed is None else None,
    }
    args.output_dir.mkdir(parents=True, exist_ok=True)
    stem = args.source.name.replace("-source-complete", "").replace("-source", "").replace(".txt", "")
    target = args.output_dir / f"{stem}--{args.model}--run-{args.run}.json"
    target.write_text(json.dumps(wrapper, ensure_ascii=False, indent=2), encoding="utf-8")
    if status == "ok":
        topic_count = len(parsed.get("topics", [])) if isinstance(parsed, dict) else -1
        print(f"OK {model_id} {args.source.name} run={args.run}: {call_seconds:.2f}s, {topic_count} topics -> {target.name}")
    else:
        print(f"FAILED {model_id} {args.source.name} run={args.run}: {error}")
        raise SystemExit(1)


if __name__ == "__main__":
    main()
