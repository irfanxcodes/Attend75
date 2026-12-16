#!/usr/bin/env python3
"""Compare OCR/vision extraction on the three text-in-image NPV pages."""

from __future__ import annotations

import json
import re
from pathlib import Path

PROOF_ROOT = Path(__file__).resolve().parents[1]
OUT = PROOF_ROOT / "outputs"


def generic_text(wrapper: dict) -> tuple[str, set[int], float]:
    pages = set()
    texts = []
    seconds = float(wrapper.get("seconds", 0))
    if wrapper.get("engine") in ("easyocr", "paddleocr"):
        for page in wrapper.get("pages", []):
            match = re.search(r"(\d+)", page.get("image", ""))
            if match:
                pages.add(int(match.group(1)))
            seconds += float(page.get("seconds", 0))
            texts.extend(line.get("text", "") for line in page.get("lines", []))
    else:
        for page in wrapper.get("result", {}).get("pages", []):
            pages.add(int(page["page"]))
            texts.extend(page.get("ordered_text", []))
            texts.extend(item.get("latex", "") for item in page.get("formulas", []))
            texts.extend(page.get("visual_relations", []))
    return " ".join(texts), pages, seconds


def main() -> None:
    cases = []
    for name, file in [
        ("EasyOCR", "ocr-easy.json"),
        ("Gemini 3.8 Flash vision", "ocr-gemini-3.8-flash.json"),
        ("Gemini Flash-Lite vision", "ocr-gemini-flash-lite.json"),
    ]:
        cases.append((name, json.loads((OUT / file).read_text())))

    # Paddle succeeded on pages 591 and 592 but crashed on the more visual 593.
    paddle_pages = []
    for file in ["ocr-paddle-591.json", "ocr-paddle-592.json"]:
        data = json.loads((OUT / file).read_text())
        paddle_pages.extend(data.get("pages", []))
    cases.append(("PaddleOCR basic", {"engine": "paddleocr", "pages": paddle_pages}))

    rows = []
    for name, wrapper in cases:
        text, pages, seconds = generic_text(wrapper)
        simple = re.sub(r"[^a-z0-9₹]+", " ", text.lower())
        digits = re.sub(r"\D", "", text)
        checks = {
            "all_three_pages": pages == {591, 592, 593},
            "title_and_definition": "net present value" in simple and "sum of the present values" in simple,
            "formula_summation": "\\sum" in text or "∑" in text,
            "formula_discount_power": "(1+r)^t" in text.replace(" ", "") or "(1+r)^{t}" in text.replace(" ", ""),
            "formula_initial_subtraction": "- I_0" in text or "-I_0" in text,
            "rupee_symbol_preserved": "₹" in text,
            "source_initial_exact": "₹1,00,000" in text,
            "all_cash_flows": all(number in digits for number in ["200000", "300000", "350000"]),
            "discount_rate": "10%" in text,
            "timeline_periods": all(re.search(rf"\b{n}\b", text) for n in range(6)),
            "timeline_relationships": "time 0" in text.lower() and "time 5" in text.lower(),
        }
        score = round(100 * sum(checks.values()) / len(checks), 1)
        rows.append({"engine": name, "score": score, "seconds": round(seconds, 2), "pages": sorted(pages), "checks": checks})

    (OUT / "ocr-scores.json").write_text(json.dumps(rows, ensure_ascii=False, indent=2))
    print("engine | score | pages | seconds | failed checks")
    for row in sorted(rows, key=lambda x: -x["score"]):
        failed = ", ".join(k for k, ok in row["checks"].items() if not ok)
        print(f"{row['engine']} | {row['score']:.1f} | {row['pages']} | {row['seconds']} | {failed}")


if __name__ == "__main__":
    main()
