#!/usr/bin/env python3
"""Bundle validated eight-chapter artifacts for the private generic renderer."""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
outputs = ROOT / "eight-chapter" / "outputs"
metrics = {item["source_id"]: item for item in json.loads((outputs / "metrics.json").read_text())}
chapters = []
for source_id, metric in metrics.items():
    folder = outputs / source_id
    chapters.append({
        "id": source_id,
        "metric": metric,
        "map": json.loads((folder / "chapter-map.json").read_text()),
        "lesson": json.loads((folder / "publishable-topic.json").read_text()),
        "gate": json.loads((folder / "publish-gate.json").read_text()),
    })
target = ROOT / "eight-chapter" / "preview" / "src" / "data.json"
target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(json.dumps({"chapters": chapters}, ensure_ascii=False, indent=2))
print(f"wrote {target} with {len(chapters)} chapters")
