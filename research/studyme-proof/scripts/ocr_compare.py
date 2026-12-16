#!/usr/bin/env python3
"""Run one OCR engine against selected rendered pages and save comparable JSON.

Run with the separate temporary environments documented in README.md. Keeping the
engines isolated avoids changing Attend75's production dependencies.
"""

from __future__ import annotations

import argparse
import json
import platform
import time
from pathlib import Path
from typing import Any


def _plain(value: Any) -> Any:
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    if isinstance(value, dict):
        return {str(k): _plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_plain(v) for v in value]
    if hasattr(value, "item"):
        return _plain(value.item())
    return str(value)


def run_paddle(images: list[Path]) -> dict[str, Any]:
    import paddle
    import paddleocr
    from paddleocr import PaddleOCR

    started = time.perf_counter()
    engine = PaddleOCR(
        use_angle_cls=False,
        lang="en",
        show_log=False,
        enable_mkldnn=False,
        cpu_threads=1,
    )
    init_seconds = time.perf_counter() - started
    pages = []
    for image in images:
        started = time.perf_counter()
        raw = engine.ocr(str(image), cls=False)
        seconds = time.perf_counter() - started
        lines = []
        for result_page in raw or []:
            for item in result_page or []:
                box, (text, score) = item
                lines.append({"text": text, "confidence": float(score), "box": _plain(box)})
        pages.append({"image": image.name, "seconds": round(seconds, 3), "lines": lines})
    return {
        "engine": "paddleocr",
        "version": paddleocr.__version__,
        "runtime": f"paddle {paddle.__version__}",
        "init_seconds": round(init_seconds, 3),
        "pages": pages,
    }


def run_easy(images: list[Path]) -> dict[str, Any]:
    import easyocr
    import torch

    started = time.perf_counter()
    engine = easyocr.Reader(["en"], gpu=False, verbose=False)
    init_seconds = time.perf_counter() - started
    pages = []
    for image in images:
        started = time.perf_counter()
        raw = engine.readtext(str(image), detail=1, paragraph=False)
        seconds = time.perf_counter() - started
        lines = [
            {"text": text, "confidence": float(score), "box": _plain(box)}
            for box, text, score in raw
        ]
        pages.append({"image": image.name, "seconds": round(seconds, 3), "lines": lines})
    return {
        "engine": "easyocr",
        "version": getattr(easyocr, "__version__", "unknown"),
        "runtime": f"torch {torch.__version__}",
        "init_seconds": round(init_seconds, 3),
        "pages": pages,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine", choices=["paddle", "easy"], required=True)
    parser.add_argument("--pages-dir", type=Path, required=True)
    parser.add_argument("--pages", nargs="+", type=int, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    images = [args.pages_dir / f"page-{number}.png" for number in args.pages]
    missing = [str(path) for path in images if not path.exists()]
    if missing:
        raise SystemExit(f"Missing images: {missing}")

    result = run_paddle(images) if args.engine == "paddle" else run_easy(images)
    result["platform"] = {"system": platform.system(), "machine": platform.machine(), "python": platform.python_version()}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    for page in result["pages"]:
        text = " | ".join(line["text"] for line in page["lines"])
        print(f"{page['image']} ({page['seconds']}s): {text}")


if __name__ == "__main__":
    main()
