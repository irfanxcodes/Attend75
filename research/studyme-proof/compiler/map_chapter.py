"""Compile and validate an adaptive chapter map from source IR."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError

from .extract import source_prompt_text
from .models import ChapterMap, SourceDocument
from .router import ModelResult, ModelRouter

PROMPT_VERSION = "chapter-map-v3"

MAP_PROMPT = """Build a source-faithful chapter map for a learning application.
Do not summarise the chapter and do not generate teaching prose yet.

Rules:
- Cover every meaningful topic and side heading in the supplied source.
- Preserve source order. Parent/child relationships must come from the source.
- Simplify labels, but do not merge distinctions that change meaning.
- Rank material emphasis from source depth, named stages/types, worked examples, formulas and dependency. This is NOT exam probability.
- Keep source_depth to one short factual phrase, maximum 14 words. Do not write ranking paragraphs.
- Choose only representations that naturally fit each topic.
- Do not invent examples, variations, formulas, misconceptions, exam questions or outside facts.
- Every item must cite valid [[page:N]] pages.
- Detect unreadable pages, contradictions and calculation concerns without correcting them.
- For numerical families, list only methods and variations observed in the source.
- Use plain formula text, not LaTeX backslashes.
- Every topic gets one unique rank. Rank 1 means greatest material emphasis.

Return JSON only with exactly this shape:
{
 "chapter_title":"...",
 "chapter_nature":"theory|numerical|mixed",
 "source_order_topic_ids":["t1"],
 "topics":[{
   "id":"t1","title":"...","parent_id":null,
   "source":{"pages":[1],"span_ids":[]},
   "side_headings":[{"title":"...","simplified_meaning":"...","source":{"pages":[1],"span_ids":[]}}],
   "must_cover":["short source-backed point"],
   "emphasis":{"rank":1,"level":"high|medium|low|foundation|case","source_depth":"short evidence phrase","confidence":0.0},
   "representations":[{"type":"direct_explanation|flow|hierarchy|contrast|causal_chain|catalogue|formula_method|worked_problem|decision_rule|source_case","purpose":"short reason","source":{"pages":[1],"span_ids":[]}}]
 }],
 "numerical_families":[{
   "id":"n1","title":"...","source":{"pages":[1],"span_ids":[]},
   "recognition_cues":["..."],"formula_as_printed":"...","method_steps_as_printed":["..."],
   "observed_variations":["..."],"verification_plugin":"lp|assignment|queue_mm1|transportation|npv|null"
 }],
 "source_issues":[{
   "kind":"unreadable|contradiction|calculation|ambiguous_structure|missing_context",
   "description":"...","impact":"...","source":{"pages":[1],"span_ids":[]}
 }]
}

SOURCE MATERIAL:
"""


@dataclass
class MapDiagnostics:
    model: str
    seconds: float
    json_repaired: bool
    meaningful_page_coverage: float
    validation_errors: list[str]
    attempts: list[str]


def _page_refs(value: Any) -> list[int]:
    pages: list[int] = []
    if isinstance(value, dict):
        for key, item in value.items():
            if key == "pages" and isinstance(item, list):
                pages.extend(int(page) for page in item if str(page).isdigit())
            else:
                pages.extend(_page_refs(item))
    elif isinstance(value, list):
        for item in value:
            pages.extend(_page_refs(item))
    return pages


def _validate_against_source(chapter_map: ChapterMap, document: SourceDocument) -> tuple[float, list[str]]:
    errors = []
    valid = document.valid_page_numbers
    refs = _page_refs(chapter_map.model_dump(mode="json"))
    invalid = sorted(set(refs) - valid)
    if invalid:
        errors.append(f"invalid source pages: {invalid}")
    meaningful = {page.number for page in document.pages if len(page.effective_text) >= 80}
    topic_pages = {page for topic in chapter_map.topics for page in topic.source.pages}
    coverage = len(meaningful & topic_pages) / len(meaningful) if meaningful else 1.0
    if coverage < 0.72:
        errors.append(f"meaningful page coverage too low: {coverage:.1%}")
    if len(chapter_map.topics) < 2:
        errors.append("map contains fewer than two topics")
    return round(coverage, 3), errors


def _normalize_model_map(value: dict[str, Any]) -> dict[str, Any]:
    """Repair harmless structural drift without inventing source content."""
    topics = value.get("topics")
    if isinstance(topics, list):
        ordered = sorted(
            enumerate(topics),
            key=lambda item: (
                item[1].get("emphasis", {}).get("rank", 10_000),
                item[0],
            ),
        )
        for rank, (_, topic) in enumerate(ordered, 1):
            if isinstance(topic.get("emphasis"), dict):
                topic["emphasis"]["rank"] = rank
    for family in value.get("numerical_families", []) if isinstance(value.get("numerical_families"), list) else []:
        if family.get("verification_plugin") in ("null", "none", "", "None"):
            family["verification_plugin"] = None
    return value


def compile_chapter_map(document: SourceDocument, router: ModelRouter) -> tuple[ChapterMap | None, MapDiagnostics]:
    prompt = MAP_PROMPT + source_prompt_text(document)
    attempts = []
    last_errors: list[str] = []
    models = ModelRouter.TASK_MODELS["chapter_map"]
    for provider, model in models:
        response: ModelResult = router.call("chapter_map", prompt, models=[(provider, model)])
        attempts.append(f"{model}: {'ok' if response.parsed else response.error}")
        if not response.parsed:
            last_errors.append(response.error or f"{model} returned no JSON")
            continue
        try:
            chapter_map = ChapterMap.model_validate(_normalize_model_map(response.parsed))
        except ValidationError as exc:
            last_errors.append(f"{model} schema: {str(exc)[:400]}")
            continue
        coverage, source_errors = _validate_against_source(chapter_map, document)
        if source_errors:
            last_errors.extend(f"{model}: {error}" for error in source_errors)
            continue
        return chapter_map, MapDiagnostics(
            model=model,
            seconds=response.seconds,
            json_repaired=response.json_repaired,
            meaningful_page_coverage=coverage,
            validation_errors=last_errors,
            attempts=attempts,
        )
    return None, MapDiagnostics(
        model=models[-1][1], seconds=0, json_repaired=False,
        meaningful_page_coverage=0, validation_errors=last_errors, attempts=attempts,
    )
