#!/usr/bin/env python3
"""Run the adaptive topic-explanation task through one authorized model."""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import time
from pathlib import Path

from dotenv import dotenv_values

PROOF_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ENV = Path("/Users/ibranansari/Desktop/Attend75/backend/.env")

_runner_path = Path(__file__).with_name("run_chapter_map.py")
_spec = importlib.util.spec_from_file_location("chapter_runner", _runner_path)
_runner = importlib.util.module_from_spec(_spec)
assert _spec.loader
_spec.loader.exec_module(_runner)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", choices=sorted(_runner.MODEL_ALIASES), required=True)
    parser.add_argument("--packet", type=Path, required=True)
    parser.add_argument("--run", type=int, default=1)
    parser.add_argument("--output-dir", type=Path, default=PROOF_ROOT / "outputs" / "explanations")
    parser.add_argument("--env", type=Path, default=DEFAULT_ENV)
    args = parser.parse_args()

    config = {**dotenv_values(args.env), **os.environ}
    prompt = (PROOF_ROOT / "inputs" / "topic-explanation-prompt.txt").read_text(encoding="utf-8")
    prompt += "\n" + args.packet.read_text(encoding="utf-8")
    provider, model_id = _runner.MODEL_ALIASES[args.model]

    started = time.perf_counter()
    status, error, text, usage, parsed = "ok", None, "", {}, None
    json_repaired = False
    call_seconds = 0.0
    try:
        if provider == "gemini":
            text, usage, call_seconds = _runner.call_gemini(model_id, prompt, str(config.get("GEMINI_API_KEY", "")).strip())
        else:
            text, usage, call_seconds = _runner.call_groq(model_id, prompt, str(config.get("GROQ_API_KEY", "")).strip())
        parsed, json_repaired = _runner.parse_json_text(text)
    except Exception as exc:
        status = "failed"
        error = f"{type(exc).__name__}: {exc}"

    wrapper = {
        "status": status,
        "provider": provider,
        "model": model_id,
        "alias": args.model,
        "run": args.run,
        "packet": args.packet.name,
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
    target = args.output_dir / f"{args.packet.stem}--{args.model}--run-{args.run}.json"
    target.write_text(json.dumps(wrapper, ensure_ascii=False, indent=2), encoding="utf-8")
    if status == "ok":
        print(f"OK {model_id} {args.packet.name}: {call_seconds:.2f}s, {len(parsed.get('blocks', []))} blocks -> {target.name}")
    else:
        print(f"FAILED {model_id} {args.packet.name}: {error}")
        raise SystemExit(1)


if __name__ == "__main__":
    main()
