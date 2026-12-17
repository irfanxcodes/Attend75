#!/usr/bin/env python3
"""Automatically normalize and verify every detected numerical family."""

from __future__ import annotations

import json
import sys
from dataclasses import asdict
from pathlib import Path

PROOF = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROOF))

from compiler.cases import CASES  # noqa: E402
from compiler.models import ChapterMap, SourceDocument  # noqa: E402
from compiler.normalize import compare_claimed, normalize_family, verify_normalized  # noqa: E402
from compiler.router import ModelRouter  # noqa: E402


def main() -> None:
    workspace = PROOF / "eight-chapter"
    router = ModelRouter(workspace / ".cache")
    report = []
    for case in CASES:
        folder = workspace / "outputs" / case.source_id
        source = SourceDocument.model_validate_json((folder / "source-ir.json").read_text())
        chapter_map = ChapterMap.model_validate_json((folder / "chapter-map.json").read_text())
        if not chapter_map.numerical_families:
            continue
        target = folder / "normalized"
        target.mkdir(exist_ok=True)
        for family in chapter_map.numerical_families:
            print(f"{case.source_id}/{family.id}: {family.title}", flush=True)
            problem, diagnostics = normalize_family(source, chapter_map, family, router)
            item = {
                "case": case.source_id,
                "family_id": family.id,
                "family_title": family.title,
                "diagnostics": asdict(diagnostics),
                "normalized": problem.model_dump(mode="json") if problem else None,
                "verification": None,
                "source_discrepancies": [],
            }
            if problem:
                verification = verify_normalized(problem)
                differences = compare_claimed(problem, verification)
                item["verification"] = verification.model_dump(mode="json")
                item["source_discrepancies"] = differences
            (target / f"{family.id}.json").write_text(json.dumps(item, ensure_ascii=False, indent=2), encoding="utf-8")
            report.append(item)
            status = "verified" if item["verification"] and item["verification"]["verified"] else diagnostics.status
            print(f"  {status}: model={diagnostics.model}; errors={diagnostics.grounding_errors or diagnostics.schema_errors[-1:]}", flush=True)
    output = workspace / "reports" / "automatic-normalization.json"
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    total = len(report)
    ready = sum(bool(item["verification"] and item["verification"]["verified"]) for item in report)
    print(f"\nVerified {ready}/{total} automatically normalized families -> {output}")


if __name__ == "__main__":
    main()
