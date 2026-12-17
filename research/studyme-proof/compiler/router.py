"""Small, cache-first model router for the isolated compiler proof."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import requests
from dotenv import dotenv_values

DEFAULT_ENV = Path("/Users/ibranansari/Desktop/Attend75/backend/.env")


@dataclass
class ModelResult:
    provider: str
    model: str
    parsed: dict[str, Any] | None
    raw_text: str
    seconds: float
    usage: dict[str, Any]
    json_repaired: bool
    cached: bool
    error: str | None = None


def parse_json(text: str) -> tuple[dict[str, Any], bool]:
    cleaned = text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    candidates = [cleaned, re.sub(r'(?<!\\)\\(?!["\\/bfnrtu])', r'\\\\', cleaned)]
    for index, candidate in enumerate(candidates):
        try:
            value = json.loads(candidate)
            if isinstance(value, dict):
                return value, index > 0
        except json.JSONDecodeError:
            start, end = candidate.find("{"), candidate.rfind("}")
            if start >= 0 and end > start:
                try:
                    value = json.loads(candidate[start:end + 1])
                    if isinstance(value, dict):
                        return value, index > 0
                except json.JSONDecodeError:
                    pass
    raise ValueError("model response was not valid JSON")


class ModelRouter:
    TASK_MODELS = {
        "vision": [("gemini", "gemini-3.5-flash-lite"), ("gemini", "gemini-3.8-flash")],
        "chapter_map": [("gemini", "gemini-3.5-flash-lite"), ("gemini", "gemini-3.8-flash"), ("groq", "openai/gpt-oss-120b")],
        "theory": [("gemini", "gemini-3.5-flash-lite"), ("groq", "openai/gpt-oss-120b"), ("gemini", "gemini-3.8-flash")],
        "numerical": [("gemini", "gemini-3.8-flash"), ("groq", "openai/gpt-oss-120b")],
        "numerical_normalization": [("gemini", "gemini-3.5-flash-lite"), ("groq", "openai/gpt-oss-120b")],
    }

    def __init__(self, cache_dir: Path, env_path: Path = DEFAULT_ENV):
        config = {**dotenv_values(env_path), **os.environ}
        self.gemini_key = str(config.get("GEMINI_API_KEY", "")).strip()
        self.groq_key = str(config.get("GROQ_API_KEY", "")).strip()
        self.cache_dir = cache_dir
        cache_dir.mkdir(parents=True, exist_ok=True)

    def _cache_key(self, task: str, model: str, prompt: str, images: list[Path]) -> str:
        digest = hashlib.sha256()
        digest.update(task.encode())
        digest.update(model.encode())
        digest.update(prompt.encode())
        for image in images:
            digest.update(image.read_bytes())
        return digest.hexdigest()

    def _cache_path(self, task: str, model: str, prompt: str, images: list[Path]) -> Path:
        safe = model.replace("/", "_").replace("@", "")
        return self.cache_dir / f"{task}--{safe}--{self._cache_key(task, model, prompt, images)}.json"

    def call(self, task: str, prompt: str, images: list[Path] | None = None, models: list[tuple[str, str]] | None = None) -> ModelResult:
        images = images or []
        candidates = models or self.TASK_MODELS[task]
        errors = []
        for provider, model in candidates:
            cache = self._cache_path(task, model, prompt, images)
            if cache.exists():
                data = json.loads(cache.read_text(encoding="utf-8"))
                data["cached"] = True
                return ModelResult(**data)
            try:
                result = self._call_one(provider, model, prompt, images)
                cache.write_text(json.dumps(asdict(result), ensure_ascii=False, indent=2), encoding="utf-8")
                return result
            except Exception as exc:
                errors.append(f"{model}: {type(exc).__name__}: {exc}")
        return ModelResult(
            provider=candidates[-1][0], model=candidates[-1][1], parsed=None,
            raw_text="", seconds=0, usage={}, json_repaired=False, cached=False,
            error=" | ".join(errors),
        )

    def _call_one(self, provider: str, model: str, prompt: str, images: list[Path]) -> ModelResult:
        if provider == "gemini":
            return self._call_gemini(model, prompt, images)
        if images:
            raise ValueError(f"{provider} adapter does not accept images in this proof")
        return self._call_groq(model, prompt)

    def _call_gemini(self, model: str, prompt: str, images: list[Path]) -> ModelResult:
        parts: list[dict[str, Any]] = [{"text": prompt}]
        for image in images:
            page_match = re.search(r"page-(\d+)", image.name)
            parts.append({"text": f"PAGE {page_match.group(1) if page_match else image.stem}"})
            mime = "image/jpeg" if image.suffix.lower() in (".jpg", ".jpeg") else "image/png"
            parts.append({"inlineData": {"mimeType": mime, "data": base64.b64encode(image.read_bytes()).decode("ascii")}})
        payload = {
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {"temperature": 0, "maxOutputTokens": 12000, "responseMimeType": "application/json"},
        }
        delays = [0, 8, 20, 40]
        last: requests.Response | None = None
        total_started = time.perf_counter()
        for delay in delays:
            if delay:
                time.sleep(delay)
            try:
                response = requests.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                    headers={"x-goog-api-key": self.gemini_key, "Content-Type": "application/json"},
                    json=payload,
                    timeout=240,
                )
            except requests.RequestException:
                if delay != delays[-1]:
                    continue
                raise
            last = response
            if response.ok:
                body = response.json()
                raw = "".join(part.get("text", "") for candidate in body.get("candidates", []) for part in candidate.get("content", {}).get("parts", []))
                parsed, repaired = parse_json(raw)
                return ModelResult("gemini", model, parsed, raw, round(time.perf_counter() - total_started, 3), body.get("usageMetadata", {}), repaired, False)
            if response.status_code not in (429, 500, 502, 503, 504):
                break
        assert last is not None
        raise RuntimeError(f"HTTP {last.status_code}: {last.text[:300]}")

    def _call_groq(self, model: str, prompt: str) -> ModelResult:
        payload = {
            "model": model,
            "messages": [{"role": "user", "content": "Return valid json only.\n" + prompt}],
            "temperature": 0,
            "max_completion_tokens": 8000,
            "reasoning_effort": "low",
            "response_format": {"type": "json_object"},
        }
        started = time.perf_counter()
        response = requests.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={"Authorization": f"Bearer {self.groq_key}", "Content-Type": "application/json"},
            json=payload,
            timeout=180,
        )
        if not response.ok:
            raise RuntimeError(f"HTTP {response.status_code}: {response.text[:300]}")
        body = response.json()
        raw = body["choices"][0]["message"].get("content", "")
        parsed, repaired = parse_json(raw)
        return ModelResult("groq", model, parsed, raw, round(time.perf_counter() - started, 3), body.get("usage", {}), repaired, False)
