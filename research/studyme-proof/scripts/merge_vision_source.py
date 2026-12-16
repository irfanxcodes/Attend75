#!/usr/bin/env python3
"""Merge vision extraction into pages with no native PDF text."""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-ir", type=Path, required=True)
    parser.add_argument("--vision", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    source = json.loads(args.source_ir.read_text(encoding="utf-8"))
    vision_wrapper = json.loads(args.vision.read_text(encoding="utf-8"))
    vision_pages = {int(p["page"]): p for p in vision_wrapper["result"]["pages"]}

    lines = [
        f"SOURCE: {source['label']}",
        f"SOURCE_ID: {source['source_id']}",
        "Every statement below is source material. [[page:N]] is a stable citation ID.",
        "Vision-recovered text is explicitly marked and must not be treated as more authoritative than the page image.",
        "",
    ]
    for page in source["pages"]:
        number = int(page["page"])
        lines.append(f"[[page:{number}]]")
        headings = "; ".join(h["text"] for h in page["heading_candidates"][:8])
        if headings:
            lines.append(f"HEADING CANDIDATES: {headings}")
        if page["native_text"]:
            lines.append(page["native_text"])
        elif number in vision_pages:
            recovered = vision_pages[number]
            lines.append(f"[VISION RECOVERY: {vision_wrapper['model']}; confidence={recovered.get('confidence', 'unknown')}]")
            lines.extend(recovered.get("ordered_text", []))
            for formula in recovered.get("formulas", []):
                lines.append(f"FORMULA: {formula.get('latex', '')} | {formula.get('visible_meaning', '')}")
            for table in recovered.get("tables", []):
                lines.append("TABLE: " + json.dumps(table, ensure_ascii=False))
            for relation in recovered.get("visual_relations", []):
                lines.append(f"VISUAL RELATION: {relation}")
            for uncertain in recovered.get("uncertain_items", []):
                lines.append(f"VISION UNCERTAINTY: {uncertain}")
        else:
            lines.append("[UNREADABLE PAGE: no native or vision text]")
        lines.append("")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {args.output} ({args.output.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
