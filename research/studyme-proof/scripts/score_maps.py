#!/usr/bin/env python3
"""Score model chapter maps against provisional human references.

The scorer is intentionally transparent. It measures structural/source behavior;
it does not pretend to measure whether a student has learned the chapter.
"""

from __future__ import annotations

import argparse
import difflib
import json
import math
import re
from pathlib import Path
from typing import Any

PROOF_ROOT = Path(__file__).resolve().parents[1]


def norm(text: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9]+", " ", str(text).lower()).split())


def fuzzy_present(needle: str, haystack: str) -> bool:
    n, h = norm(needle), norm(haystack)
    if not n:
        return True
    if n in h:
        return True
    # Match the meaningful words even if the model changes grammatical form.
    words = [w for w in n.split() if len(w) > 2]
    if words and sum(w in h for w in words) / len(words) >= 0.72:
        return True
    return difflib.SequenceMatcher(None, n, h).ratio() >= 0.72


def rank_correlation(expected: list[str], predicted: list[str]) -> float:
    if len(expected) < 2:
        return 1.0
    fallback = len(expected) + 1
    pred_pos = {title: i + 1 for i, title in enumerate(predicted)}
    d2 = sum((i + 1 - pred_pos.get(title, fallback)) ** 2 for i, title in enumerate(expected))
    n = len(expected)
    return max(-1.0, min(1.0, 1 - (6 * d2) / (n * (n * n - 1))))


def map_topics(predicted: list[dict], gold_topics: list[dict]) -> dict[str, list[dict]]:
    result = {topic["title"]: [] for topic in gold_topics}
    for pred in predicted:
        pages = set(int(p) for p in pred.get("source_pages", []) if str(p).isdigit())
        best_title, best_score = None, 0.0
        for gold in gold_topics:
            gold_pages = set(gold["pages"])
            overlap = len(pages & gold_pages)
            score = overlap + (1.0 if fuzzy_present(gold["title"], pred.get("title", "")) else 0.0)
            if score > best_score:
                best_title, best_score = gold["title"], score
        if best_title is not None:
            result[best_title].append(pred)
    return result


def contradiction_score(result: dict, source_id: str) -> tuple[int, int, list[str]]:
    if source_id != "fm_npv":
        return 0, 0, []
    text = norm(json.dumps(result.get("source_contradictions", []), ensure_ascii=False))
    checks = [
        ("initial investment mismatch", ("initial investment" in text and "592" in text and "596" in text)),
        ("year-five PV error", ("year 5" in text or "year 5 present" in text or ("217802" in text and "217322" in text))),
        ("printed total error", ("total" in text and ("995208" in text or "994728" in text))),
        ("final NPV does not follow printed arithmetic", ("arithmetic" in text or "does not" in text or "mismatch" in text) and "npv" in text),
    ]
    found = [name for name, ok in checks if ok]
    return len(found), len(checks), found


def score_one(path: Path, gold: dict, allowed_pages: set[int], source_id: str) -> dict[str, Any]:
    wrapper = json.loads(path.read_text(encoding="utf-8"))
    result = wrapper.get("result")
    content_from_repair = False
    if not isinstance(result, dict) and isinstance(wrapper.get("repaired_result"), dict):
        result = wrapper["repaired_result"]
        content_from_repair = True

    row: dict[str, Any] = {
        "file": path.name,
        "alias": wrapper.get("alias"),
        "model": wrapper.get("model"),
        "run": wrapper.get("run"),
        "endpoint_success": wrapper.get("status") == "ok",
        "schema_valid_without_repair": wrapper.get("status") == "ok" and not wrapper.get("json_repaired", False),
        "content_from_repair": content_from_repair or wrapper.get("json_repaired", False),
        "seconds": wrapper.get("call_seconds", 0),
        "error": wrapper.get("error"),
    }
    if not isinstance(result, dict):
        row.update({
            "topic_recall": 0.0,
            "side_heading_recall": 0.0,
            "page_coverage": 0.0,
            "ranking_correlation": -1.0,
            "invalid_page_citations": 0,
            "contradictions_found": 0,
            "contradictions_total": 4 if source_id == "fm_npv" else 0,
            "score": 0.0,
        })
        return row

    predicted = result.get("topics", [])
    gold_topics = gold["topic_hierarchy"]
    mapped = map_topics(predicted, gold_topics)
    topic_hits = sum(bool(mapped[g["title"]]) for g in gold_topics)
    child_total = child_hits = 0
    covered_pages: set[int] = set()
    invalid_pages: set[int] = set()
    aggregate_rank: dict[str, float] = {}

    for gold_topic in gold_topics:
        matches = mapped[gold_topic["title"]]
        payload = json.dumps(matches, ensure_ascii=False)
        child_total += len(gold_topic.get("children", []))
        child_hits += sum(fuzzy_present(child, payload) for child in gold_topic.get("children", []))
        ranks = []
        for match in matches:
            pages = {int(p) for p in match.get("source_pages", []) if str(p).isdigit()}
            covered_pages |= pages & set(gold_topic["pages"])
            invalid_pages |= pages - allowed_pages
            rank = match.get("material_emphasis", {}).get("rank")
            if isinstance(rank, int):
                ranks.append(rank)
        aggregate_rank[gold_topic["title"]] = min(ranks) if ranks else 999.0

    expected_items = []
    hierarchy_pages = {item["title"]: item["pages"] for item in gold_topics}
    for item in sorted(gold["material_emphasis_order"], key=lambda x: x["rank"]):
        copy = dict(item)
        copy["pages"] = copy.get("pages", hierarchy_pages.get(copy["title"], []))
        expected_items.append(copy)
    expected_order = [item["title"] for item in expected_items]
    ranking_matches = map_topics(predicted, expected_items)
    ranking_values: dict[str, float] = {}
    for item in expected_items:
        ranks = [
            match.get("material_emphasis", {}).get("rank")
            for match in ranking_matches[item["title"]]
            if isinstance(match.get("material_emphasis", {}).get("rank"), int)
        ]
        ranking_values[item["title"]] = min(ranks) if ranks else 999.0
    predicted_order = sorted(expected_order, key=lambda title: ranking_values.get(title, 999.0))
    contradiction_found, contradiction_total, found_names = contradiction_score(result, source_id)

    valid_ranks = [
        topic.get("material_emphasis", {}).get("rank")
        for topic in predicted
        if isinstance(topic.get("material_emphasis", {}).get("rank"), int)
    ]
    unique_rank_ratio = len(set(valid_ranks)) / len(valid_ranks) if valid_ranks else 0.0
    topic_recall = topic_hits / len(gold_topics) if gold_topics else 1.0
    child_recall = child_hits / child_total if child_total else 1.0
    gold_pages_all = set().union(*(set(g["pages"]) for g in gold_topics))
    page_coverage = len(covered_pages) / len(gold_pages_all) if gold_pages_all else 1.0
    rho = rank_correlation(expected_order, predicted_order)
    contradiction_recall = contradiction_found / contradiction_total if contradiction_total else 1.0
    schema_score = 1.0 if row["schema_valid_without_repair"] else 0.5 if result else 0.0

    # Transparent proof score, not a model benchmark claim. Structure and source
    # coverage carry most weight; latency is reported separately.
    score = 100 * (
        0.22 * topic_recall
        + 0.22 * child_recall
        + 0.16 * page_coverage
        + 0.14 * ((rho + 1) / 2)
        + 0.12 * contradiction_recall
        + 0.08 * unique_rank_ratio
        + 0.06 * schema_score
    )
    row.update({
        "topic_recall": round(topic_recall, 3),
        "side_heading_recall": round(child_recall, 3),
        "page_coverage": round(page_coverage, 3),
        "ranking_correlation": round(rho, 3),
        "predicted_gold_order": predicted_order,
        "unique_rank_ratio": round(unique_rank_ratio, 3),
        "invalid_page_citations": len(invalid_pages),
        "invalid_pages": sorted(invalid_pages),
        "contradictions_found": contradiction_found,
        "contradictions_total": contradiction_total,
        "contradiction_names": found_names,
        "score": round(score, 1),
    })
    return row


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--maps", type=Path, default=PROOF_ROOT / "outputs" / "maps")
    args = parser.parse_args()

    cases = {
        "ob5": {
            "gold": json.loads((PROOF_ROOT / "inputs" / "gold-ob5.json").read_text()),
            "allowed": set(range(1, 22)),
        },
        "fm_npv": {
            "gold": json.loads((PROOF_ROOT / "inputs" / "gold-fm-npv.json").read_text()),
            "allowed": set(range(589, 603)),
        },
    }
    rows = []
    for path in sorted(args.maps.glob("*.json")):
        source_id = "fm_npv" if path.name.startswith("fm_npv") else "ob5" if path.name.startswith("ob5") else None
        if source_id:
            rows.append(score_one(path, cases[source_id]["gold"], cases[source_id]["allowed"], source_id))

    output = PROOF_ROOT / "outputs" / "map-scores.json"
    output.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    print("file | ok | score | topics | headings | rank | contradictions | seconds")
    for row in sorted(rows, key=lambda x: (x["file"].split("--")[0], -x["score"])):
        print(
            f"{row['file']} | {row['endpoint_success']} | {row['score']:.1f} | "
            f"{row['topic_recall']:.2f} | {row['side_heading_recall']:.2f} | "
            f"{row['ranking_correlation']:.2f} | {row['contradictions_found']}/{row['contradictions_total']} | {row['seconds']}"
        )


if __name__ == "__main__":
    main()
