#!/usr/bin/env python3
"""Compile and publish-gate every mapped topic across all eight chapters."""

from __future__ import annotations

import json
import re
import sys
from dataclasses import asdict
from pathlib import Path

PROOF = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROOF))

from compiler.cases import CASES  # noqa: E402
from compiler.compile_topic import compile_topic  # noqa: E402
from compiler.models import (  # noqa: E402
    ChapterMap,
    CompiledTopic,
    NumericalFamily,
    SourceDocument,
    SourceWarningBlock,
    TopicNode,
)
from compiler.normalize import (  # noqa: E402
    build_verified_method,
    compare_claimed,
    normalize_family,
    verify_normalized,
)
from compiler.router import ModelRouter  # noqa: E402


def family_for_topic(chapter_map: ChapterMap, topic: TopicNode) -> NumericalFamily | None:
    if not chapter_map.numerical_families:
        return None
    topic_pages = set(topic.source.pages)
    topic_words = {word for word in re.findall(r"[a-z]+", topic.title.casefold()) if len(word) > 3}
    scored = []
    for family in chapter_map.numerical_families:
        family_pages = set(family.source.pages)
        family_words = {word for word in re.findall(r"[a-z]+", family.title.casefold()) if len(word) > 3}
        overlap = len(topic_pages & family_pages)
        word_overlap = len(topic_words & family_words)
        scored.append((overlap, word_overlap, family))
    best = max(scored, key=lambda item: item[:2])
    return best[2]


def needs_problem_normalization(topic: TopicNode, nature: str) -> bool:
    if nature not in ("numerical", "mixed"):
        return False
    representations = {item.type for item in topic.representations}
    if "worked_problem" in representations:
        return True
    return bool(re.search(r"\b(example|problem|exercise|solution)\b", topic.title, re.IGNORECASE))


def pseudo_family(topic: TopicNode, family: NumericalFamily) -> NumericalFamily:
    return NumericalFamily(
        id=f"topic-{topic.id}",
        title=topic.title,
        source=topic.source,
        recognition_cues=family.recognition_cues,
        formula_as_printed=family.formula_as_printed,
        method_steps_as_printed=family.method_steps_as_printed,
        observed_variations=family.observed_variations,
        verification_plugin=family.verification_plugin,
    )


def warning_from_differences(topic: TopicNode, differences: list[str]) -> SourceWarningBlock:
    return SourceWarningBlock(
        type="source_warning",
        title="Source calculation check",
        source_statement="The source's stated result differs from deterministic recomputation.",
        verified_finding="; ".join(differences),
        impact="The verified result is used below; the source value remains visible as a flagged discrepancy.",
        source=topic.source,
    )


def publish_projection(
    compiled: CompiledTopic,
    topic: TopicNode,
    verified_block,
    discrepancies: list[str],
    normalization_attempted: bool,
) -> tuple[CompiledTopic, dict]:
    projected = compiled.model_copy(deep=True)
    removed = []
    if verified_block is not None:
        kept = []
        for block in projected.blocks:
            if block.type == "worked_method":
                removed.append(block.title)
            else:
                kept.append(block)
        kept.append(verified_block)
        if discrepancies:
            kept.insert(0, warning_from_differences(topic, discrepancies))
        projected.blocks = kept
        return projected, {
            "status": "verified",
            "publishable": True,
            "reasons": [],
            "removed_blocks": removed,
            "verified_blocks": [verified_block.title],
        }

    numerical_blocks = [block for block in projected.blocks if block.type == "worked_method"]
    if numerical_blocks:
        projected.blocks = [block for block in projected.blocks if block.type != "worked_method"]
        removed.extend(block.title for block in numerical_blocks)
    if normalization_attempted or numerical_blocks:
        reasons = ["worked result withheld because source inputs could not be normalized and verified"]
        return projected, {
            "status": "method_only" if projected.blocks else "blocked",
            "publishable": bool(projected.blocks),
            "reasons": reasons,
            "removed_blocks": removed,
            "verified_blocks": [],
        }
    return projected, {
        "status": "source_grounded",
        "publishable": bool(projected.blocks),
        "reasons": [],
        "removed_blocks": [],
        "verified_blocks": [],
    }


def main() -> None:
    workspace = PROOF / "eight-chapter"
    router = ModelRouter(workspace / ".cache")
    summary = []
    for case in CASES:
        folder = workspace / "outputs" / case.source_id
        document = SourceDocument.model_validate_json((folder / "source-ir.json").read_text())
        chapter_map = ChapterMap.model_validate_json((folder / "chapter-map.json").read_text())
        all_dir = folder / "all-topics"
        all_dir.mkdir(exist_ok=True)
        print(f"\n=== {case.source_id}: {len(chapter_map.topics)} topics ===", flush=True)

        for position, topic_id in enumerate(chapter_map.source_order_topic_ids, 1):
            topic = next(item for item in chapter_map.topics if item.id == topic_id)
            topic_dir = all_dir / topic.id
            topic_dir.mkdir(exist_ok=True)
            compiled_path = topic_dir / "generated.json"
            diag_path = topic_dir / "compiler-diagnostics.json"
            if compiled_path.exists() and diag_path.exists():
                compiled = CompiledTopic.model_validate_json(compiled_path.read_text())
                compiler_diag = json.loads(diag_path.read_text())
            else:
                compiled, diagnostic = compile_topic(document, topic, chapter_map.chapter_nature, router)
                compiler_diag = asdict(diagnostic)
                diag_path.write_text(json.dumps(compiler_diag, ensure_ascii=False, indent=2), encoding="utf-8")
                if compiled:
                    compiled_path.write_text(compiled.model_dump_json(indent=2), encoding="utf-8")

            normalization_attempted = needs_problem_normalization(topic, chapter_map.chapter_nature)
            normalized_problem = verification = None
            discrepancies: list[str] = []
            normal_diag = None
            family = family_for_topic(chapter_map, topic) if normalization_attempted else None
            if normalization_attempted and family:
                normalized_problem, normal_diag_obj = normalize_family(document, chapter_map, pseudo_family(topic, family), router)
                normal_diag = asdict(normal_diag_obj)
                if normalized_problem:
                    verification = verify_normalized(normalized_problem)
                    discrepancies = compare_claimed(normalized_problem, verification)
                (topic_dir / "normalization.json").write_text(json.dumps({
                    "diagnostics": normal_diag,
                    "normalized": normalized_problem.model_dump(mode="json") if normalized_problem else None,
                    "verification": verification.model_dump(mode="json") if verification else None,
                    "source_discrepancies": discrepancies,
                }, ensure_ascii=False, indent=2), encoding="utf-8")

            verified_block = None
            if normalized_problem and verification and verification.verified:
                verified_block = build_verified_method(normalized_problem, verification)
            if compiled:
                projected, gate = publish_projection(compiled, topic, verified_block, discrepancies, normalization_attempted)
                (topic_dir / "publishable.json").write_text(projected.model_dump_json(indent=2), encoding="utf-8")
                (topic_dir / "publish-gate.json").write_text(json.dumps(gate, ensure_ascii=False, indent=2), encoding="utf-8")
            else:
                gate = {"status": "blocked", "publishable": False, "reasons": compiler_diag.get("errors", []), "removed_blocks": [], "verified_blocks": []}
                (topic_dir / "publish-gate.json").write_text(json.dumps(gate, ensure_ascii=False, indent=2), encoding="utf-8")

            record = {
                "case": case.source_id,
                "position": position,
                "topic_id": topic.id,
                "title": topic.title,
                "source_pages": topic.source.pages,
                "compiler_model": compiled.compiler_model if compiled else None,
                "generated_blocks": [block.type for block in compiled.blocks] if compiled else [],
                "normalization_attempted": normalization_attempted,
                "normalization_status": normal_diag["status"] if normal_diag else None,
                "verification_plugin": verification.plugin if verification else None,
                "verification_passed": verification.verified if verification else None,
                "publish_status": gate["status"],
                "publishable": gate["publishable"],
                "published_blocks": [block.type for block in projected.blocks] if compiled else [],
                "reasons": gate["reasons"],
            }
            summary.append(record)
            print(f"{position:02d}. {topic.title}: {record['publish_status']} ({record['compiler_model']})", flush=True)

        (all_dir / "index.json").write_text(json.dumps([item for item in summary if item["case"] == case.source_id], ensure_ascii=False, indent=2), encoding="utf-8")

    report = workspace / "reports" / "all-topic-compilation.json"
    report.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    counts = {status: sum(item["publish_status"] == status for item in summary) for status in {item["publish_status"] for item in summary}}
    print(f"\nCompiled {len(summary)} topics: {counts} -> {report}")


if __name__ == "__main__":
    main()
