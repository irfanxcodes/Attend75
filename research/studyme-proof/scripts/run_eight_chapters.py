#!/usr/bin/env python3
"""Run the reusable compiler proof over the eight selected chapters."""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import asdict
from pathlib import Path

PROOF_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = PROOF_ROOT.parents[1]
sys.path.insert(0, str(PROOF_ROOT))

from compiler.cases import CASES  # noqa: E402
from compiler.pipeline import run_case  # noqa: E402
from compiler.router import ModelRouter  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--case", action="append", help="Source id; repeat to run several. Defaults to all.")
    args = parser.parse_args()

    workspace = PROOF_ROOT / "eight-chapter"
    router = ModelRouter(workspace / ".cache")
    selected = [case for case in CASES if not args.case or case.source_id in set(args.case)]
    unknown = set(args.case or []) - {case.source_id for case in CASES}
    if unknown:
        raise SystemExit(f"Unknown cases: {sorted(unknown)}")

    metrics_path = workspace / "outputs" / "metrics.json"
    existing = {}
    if metrics_path.exists():
        existing = {item["source_id"]: item for item in json.loads(metrics_path.read_text())}

    for case in selected:
        print(f"\n=== {case.source_id}: {case.title_hint} ===", flush=True)
        metrics = run_case(case, REPO_ROOT, workspace, router)
        existing[case.source_id] = asdict(metrics)
        metrics_path.parent.mkdir(parents=True, exist_ok=True)
        ordered = [existing[case.source_id] for case in CASES if case.source_id in existing]
        metrics_path.write_text(json.dumps(ordered, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(asdict(metrics), ensure_ascii=False, indent=2), flush=True)


if __name__ == "__main__":
    main()
