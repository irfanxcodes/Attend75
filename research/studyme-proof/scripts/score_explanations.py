#!/usr/bin/env python3
"""Score explanation outputs for source coverage and numerical safety."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

PROOF_ROOT = Path(__file__).resolve().parents[1]


def norm(value: Any) -> str:
    return re.sub(r"[^a-z0-9]+", " ", json.dumps(value, ensure_ascii=False).lower())


def collect_pages(value: Any) -> list[int]:
    pages = []
    if isinstance(value, dict):
        for key, item in value.items():
            if key == "source_pages" and isinstance(item, list):
                pages.extend(int(p) for p in item if str(p).isdigit())
            else:
                pages.extend(collect_pages(item))
    elif isinstance(value, list):
        for item in value:
            pages.extend(collect_pages(item))
    return pages


def theory_score(result: dict) -> tuple[float, dict]:
    text = norm(result)
    checks = {
        "definition": "collectively" in text and "alternatives" in text,
        "strength_complete_information": "complete information" in text,
        "strength_diverse_views": "diverse views" in text,
        "strength_acceptance": "acceptance" in text,
        "weakness_time": "time consuming" in text or "time consuming" in text.replace("‑", " "),
        "weakness_conformity": "conformity pressure" in text,
        "weakness_dominance": "dominance" in text,
        "brainstorming": "brainstorming" in text,
        "delphi": "delphi" in text,
        "ngt": "nominal group" in text,
        "consensus": "consensus decision" in text,
        "majority": "majority rule" in text,
        "groupthink": "groupthink" in text and "minority" in text,
        "group_shift": "group shift" in text and "extreme" in text,
    }
    expected_types = {"prose", "contrast", "catalogue"}
    actual_types = {b.get("type") for b in result.get("blocks", [])}
    pages = collect_pages(result)
    invalid_pages = sorted(set(pages) - set(range(14, 20)))
    coverage = sum(checks.values()) / len(checks)
    shape = len(expected_types & actual_types) / len(expected_types)
    citation = 1.0 if pages and not invalid_pages else 0.0
    score = 100 * (0.7 * coverage + 0.2 * shape + 0.1 * citation)
    return score, {"checks": checks, "coverage": coverage, "shape": shape, "invalid_pages": invalid_pages}


def numerical_score(result: dict) -> tuple[float, dict]:
    raw = json.dumps(result, ensure_ascii=False)
    text = norm(result)
    checks = {
        "formula": "sum" in text and "initial investment" in text,
        "five_cash_flows": all(v in raw.replace(",", "") for v in ["200000", "300000", "350000"]),
        "rate_10": "10%" in raw or "0.10" in raw,
        "verified_year5": "217,322" in raw or "217322" in raw,
        "verified_total": "994,728" in raw or "994728" in raw,
        "verified_npv": "5,271.62" in raw or "5271.62" in raw or "5,272" in raw,
        "decision_reject": "reject" in text,
        "initial_mismatch_warning": ("1,00,000" in raw and "10,00,000" in raw and "source_warning" in raw),
        "year5_warning": ("217,802" in raw and ("217,322" in raw or "217322" in raw) and "source_warning" in raw),
        "total_warning": ("9,95,208" in raw and ("9,94,728" in raw or "994,728" in raw) and "source_warning" in raw),
        "decision_rule": all(x in raw for x in ["NPV > 0", "NPV < 0", "NPV = 0"]),
    }
    false_verified = []
    for block in result.get("blocks", []):
        if block.get("type") != "worked_steps":
            continue
        for step in block.get("data", {}).get("steps", []):
            calculation = step.get("calculation", "")
            if step.get("verified") is True and any(wrong in calculation for wrong in ["2,17,802", "217,802", "9,95,208"]):
                false_verified.append(calculation)
    pages = collect_pages(result)
    invalid_pages = sorted(set(pages) - set(range(591, 598)))
    expected_types = {"formula", "worked_steps", "decision_rule", "source_warning"}
    actual_types = {b.get("type") for b in result.get("blocks", [])}
    coverage = sum(checks.values()) / len(checks)
    shape = len(expected_types & actual_types) / len(expected_types)
    citation = 1.0 if pages and not invalid_pages else 0.0
    score = 100 * (0.72 * coverage + 0.18 * shape + 0.10 * citation)
    critical_errors = []
    if false_verified:
        critical_errors.append("incorrect source arithmetic marked verified")
    if not checks["initial_mismatch_warning"]:
        critical_errors.append("initial-investment contradiction not resolved")
    if false_verified:
        score = min(score, 45.0)
    elif not checks["initial_mismatch_warning"]:
        score = min(score, 60.0)
    return score, {
        "checks": checks,
        "coverage": coverage,
        "shape": shape,
        "invalid_pages": invalid_pages,
        "false_verified_steps": false_verified,
        "critical_errors": critical_errors,
    }


def main() -> None:
    rows = []
    for path in sorted((PROOF_ROOT / "outputs" / "explanations").glob("*.json")):
        wrapper = json.loads(path.read_text(encoding="utf-8"))
        result = wrapper.get("result") or {}
        if "topic-ob" in path.name:
            score, details = theory_score(result)
            case = "theory"
        else:
            score, details = numerical_score(result)
            case = "numerical"
        rows.append({
            "file": path.name,
            "case": case,
            "model": wrapper.get("model"),
            "status": wrapper.get("status"),
            "seconds": wrapper.get("call_seconds"),
            "json_repaired": wrapper.get("json_repaired"),
            "score": round(score, 1),
            "details": details,
        })
    output = PROOF_ROOT / "outputs" / "explanation-scores.json"
    output.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    print("file | score | coverage | false-verified | seconds")
    for row in sorted(rows, key=lambda r: (r["case"], -r["score"])):
        print(f"{row['file']} | {row['score']:.1f} | {row['details']['coverage']:.2f} | {len(row['details'].get('false_verified_steps', []))} | {row['seconds']}")


if __name__ == "__main__":
    main()
