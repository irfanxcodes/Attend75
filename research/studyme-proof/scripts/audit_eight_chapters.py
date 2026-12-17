#!/usr/bin/env python3
"""Deterministic audit of all eight compiler outputs."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from statistics import mean

PROOF = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROOF))

from compiler.cases import CASES  # noqa: E402
from compiler.compile_topic import _duplicate_blocks  # noqa: E402
from compiler.models import ChapterMap, CompiledTopic, SourceDocument  # noqa: E402


def words(value: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", value.casefold())


def page_refs(value):
    refs = []
    if isinstance(value, dict):
        for key, item in value.items():
            if key == "pages" and isinstance(item, list):
                refs.extend(int(page) for page in item)
            else:
                refs.extend(page_refs(item))
    elif isinstance(value, list):
        for item in value:
            refs.extend(page_refs(item))
    return refs


def text_fields(value):
    result = []
    if isinstance(value, dict):
        for key, item in value.items():
            if key not in {"display_latex", "expression", "span_ids"}:
                result.extend(text_fields(item))
    elif isinstance(value, list):
        for item in value:
            result.extend(text_fields(item))
    elif isinstance(value, str):
        result.append(value)
    return result


def source_overlap(compiled: CompiledTopic, document: SourceDocument) -> float:
    source_by_page = {page.number: page.effective_text for page in document.pages}
    scores = []
    stop = {"the", "and", "that", "with", "from", "this", "into", "their", "when", "where", "which", "source", "pages"}
    for block in compiled.blocks:
        output = {word for text in text_fields(block.model_dump(mode="json")) for word in words(text) if len(word) > 3 and word not in stop}
        source = {word for page in block.source.pages for word in words(source_by_page.get(page, "")) if len(word) > 3 and word not in stop}
        if output:
            scores.append(len(output & source) / len(output))
    return mean(scores) if scores else 1.0


def main() -> None:
    root = PROOF / "eight-chapter" / "outputs"
    rows = []
    formulas = []
    for case in CASES:
        folder = root / case.source_id
        document = SourceDocument.model_validate_json((folder / "source-ir.json").read_text())
        chapter_map = ChapterMap.model_validate_json((folder / "chapter-map.json").read_text())
        compiled = CompiledTopic.model_validate_json((folder / "compiled-topic.json").read_text())
        published = CompiledTopic.model_validate_json((folder / "publishable-topic.json").read_text())
        gate = json.loads((folder / "publish-gate.json").read_text())
        diagnostics = json.loads((folder / "map-diagnostics.json").read_text())
        compiler_diag = json.loads((folder / "compiler-diagnostics.json").read_text())
        verification = json.loads((folder / "reference-verification.json").read_text()) if (folder / "reference-verification.json").exists() else None

        valid_pages = document.valid_page_numbers
        map_refs = set(page_refs(chapter_map.model_dump(mode="json")))
        compiled_refs = set(page_refs(compiled.model_dump(mode="json")))
        published_refs = set(page_refs(published.model_dump(mode="json")))
        representative = next(topic for topic in chapter_map.topics if topic.id == compiled.topic_id)
        unreadable = [page.number for page in document.pages if not page.effective_text]
        verified_claims = [
            step.expression
            for block in compiled.blocks if block.type == "worked_method"
            for step in block.steps if step.verified
        ]
        formula_blocks = [block for block in published.blocks if block.type == "formula"]
        for block in formula_blocks:
            formulas.append({"case": case.source_id, "title": block.title, "latex": block.display_latex})
        for block in published.blocks:
            if block.type == "worked_method":
                formulas.extend({"case": case.source_id, "title": step.label, "latex": step.expression} for step in block.steps if "\\" in step.expression)

        prose_words = [len(words(block.text)) for block in compiled.blocks if block.type == "prose"]
        item_words = []
        for block in compiled.blocks:
            if block.type in ("catalogue", "hierarchy"):
                item_words.extend(len(words(item.explanation)) for item in block.items)
            if block.type == "flow":
                item_words.extend(len(words(node.explanation)) for node in block.nodes)

        failures = []
        if unreadable:
            failures.append(f"unreadable pages: {unreadable}")
        if not map_refs.issubset(valid_pages):
            failures.append(f"invalid map citations: {sorted(map_refs - valid_pages)}")
        if not compiled_refs.issubset(set(representative.source.pages)):
            failures.append(f"compiled citations outside topic: {sorted(compiled_refs - set(representative.source.pages))}")
        if not published_refs.issubset(set(representative.source.pages)):
            failures.append(f"published citations outside topic: {sorted(published_refs - set(representative.source.pages))}")
        if not gate["publishable"]:
            failures.append(f"publish gate blocked output: {gate['reasons']}")
        if case.source_id in {"qbm2", "qbm7"}:
            published_methods = [block for block in published.blocks if block.type == "worked_method"]
            if not published_methods or any(block.verification_status != "verified" or not all(step.verified for step in block.steps) for block in published_methods):
                failures.append("deterministic verification was not applied to published worked method")
        if len(compiled.blocks) > 8:
            failures.append(f"too many blocks: {len(compiled.blocks)}")
        if _duplicate_blocks(compiled.blocks):
            failures.append(f"repetitive blocks: {_duplicate_blocks(compiled.blocks)}")
        if verified_claims:
            failures.append("LLM marked arithmetic verified without deterministic overlay")
        if prose_words and max(prose_words) > 120:
            failures.append(f"overlong prose: {max(prose_words)} words")
        if item_words and max(item_words) > 60:
            failures.append(f"overlong structured item: {max(item_words)} words")
        if len(words(compiled.central_idea)) > 45:
            failures.append("central idea exceeds 45 words")
        if diagnostics["meaningful_page_coverage"] < 0.72:
            failures.append("map page coverage below 72%")
        if verification and not verification["result"]["verified"]:
            failures.append("deterministic reference verification failed")

        rows.append({
            "source_id": case.source_id,
            "category": case.category,
            "pages": len(document.pages),
            "vision_pages": len([page for page in document.pages if page.needs_vision]),
            "unreadable_pages": unreadable,
            "map_model": diagnostics["model"],
            "map_page_coverage": diagnostics["meaningful_page_coverage"],
            "topics": len(chapter_map.topics),
            "compiled_topic": compiled.title,
            "compiler_model": compiled.compiler_model,
            "blocks": [block.type for block in compiled.blocks],
            "published_blocks": [block.type for block in published.blocks],
            "publish_status": gate["status"],
            "removed_blocks": gate["removed_blocks"],
            "source_lexical_overlap": round(source_overlap(published, document), 3),
            "max_prose_words": max(prose_words, default=0),
            "max_item_words": max(item_words, default=0),
            "verification_plugin": verification["result"]["plugin"] if verification else None,
            "verification_passed": verification["result"]["verified"] if verification else None,
            "compiler_notes": compiler_diag["errors"],
            "failures": failures,
        })

    output = PROOF / "eight-chapter" / "reports"
    output.mkdir(parents=True, exist_ok=True)
    (output / "audit.json").write_text(json.dumps(rows, ensure_ascii=False, indent=2))
    (output / "formulas.json").write_text(json.dumps(formulas, ensure_ascii=False, indent=2))
    print("case | topics | coverage | blocks | overlap | verification | failures")
    for row in rows:
        print(f"{row['source_id']} | {row['topics']} | {row['map_page_coverage']:.1%} | {len(row['published_blocks'])} | {row['source_lexical_overlap']:.1%} | {row['verification_plugin'] or '-'} | {row['failures'] or 'none'}")
    if any(row["failures"] for row in rows):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
