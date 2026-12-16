#!/usr/bin/env python3
"""Run the production concept-extraction path as a private comparison baseline."""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import time
from pathlib import Path

import fitz
from dotenv import dotenv_values

REPO = Path(__file__).resolve().parents[3]
PROOF = Path(__file__).resolve().parents[1]
BACKEND = REPO / "backend"
sys.path.insert(0, str(BACKEND))


def subset_pdf(source: Path, pages: list[int]) -> Path:
    original = fitz.open(source)
    selected = fitz.open()
    for number in pages:
        selected.insert_pdf(original, from_page=number - 1, to_page=number - 1)
    target = PROOF / "outputs" / "current-baseline-fm-source.pdf"
    selected.save(target)
    return target


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("case", choices=["ob5", "fm_npv"])
    args = parser.parse_args()

    config = dotenv_values("/Users/ibranansari/Desktop/Attend75/backend/.env")
    for key, value in config.items():
        if value is not None:
            os.environ.setdefault(key, value)

    if args.case == "ob5":
        source = REPO / "frontend/public/pdfs/ob/ob5.pdf"
    else:
        source = subset_pdf(REPO / "frontend/public/pdfs/fm.pdf", list(range(589, 603)))

    from services.document_parser import parse_document
    from services.concept_extractor import extract_concepts

    started = time.perf_counter()
    status, error, result = "ok", None, None
    try:
        document = parse_document(str(source))
        concepts, coverage, model = extract_concepts(document)
        result = {
            "model": model,
            "coverage_score": coverage,
            "parser": {
                "title": document.title,
                "total_pages": document.total_pages,
                "headings": document.all_headings,
                "full_text_chars": len(document.full_text),
            },
            "chapter": concepts.model_dump(mode="json"),
        }
    except Exception as exc:
        status = "failed"
        error = f"{type(exc).__name__}: {exc}"

    output = {
        "status": status,
        "case": args.case,
        "seconds": round(time.perf_counter() - started, 3),
        "error": error,
        "result": result,
    }
    target = PROOF / "outputs" / f"current-baseline-{args.case}.json"
    target.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(status, args.case, output["seconds"], error or f"{len(result['chapter']['concepts'])} concepts")
    if status != "ok":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
