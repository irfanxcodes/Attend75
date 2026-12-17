"""Selective page-image recovery for source pages native parsing cannot read."""

from __future__ import annotations

from pathlib import Path

from pydantic import ValidationError

from .models import SourceDocument, VisionBatchRecovery
from .router import ModelRouter

VISION_PROMPT = """Transcribe the supplied college course pages into source-faithful structured text.
You are a document reader, not a teacher.

Rules:
- Preserve source wording, order, currency symbols, signs, decimal points and Indian number formatting.
- Record headings separately.
- Write formulas in plain readable notation without LaTeX backslashes.
- For tables, preserve row/column meaning in a compact plain-text line.
- Record visual relationships only when layout carries meaning (timeline, flow, matrix, graph, arrows).
- Do not explain, summarise, correct, infer missing numbers or add outside information.
- If an item is unreadable, list it under uncertain_items instead of guessing.

Return JSON only:
{"pages":[{"page":1,"ordered_text":["..."],"heading_candidates":["..."],"formulas_plain":["..."],"tables_plain":["..."],"visual_relations":["..."],"uncertain_items":["..."],"confidence":0.0}]}
"""


def recover_vision_pages(
    document: SourceDocument,
    router: ModelRouter,
    batch_size: int = 6,
    page_numbers: set[int] | None = None,
    include_helpful: bool = False,
) -> SourceDocument:
    targets = [
        page for page in document.pages
        if page.rendered_image
        and not page.recovered_text
        and (page_numbers is None or page.number in page_numbers)
        and (page.needs_vision or (include_helpful and page.vision_priority == "helpful"))
    ]
    by_number = {page.number: page for page in document.pages}
    for start in range(0, len(targets), batch_size):
        batch = targets[start:start + batch_size]
        images = [Path(page.rendered_image) for page in batch if page.rendered_image]
        result = router.call("vision", VISION_PROMPT, images=images)
        if result.error or not result.parsed:
            for page in batch:
                page.extraction_warnings.append(f"vision recovery failed: {result.error}")
            continue
        try:
            recovered = VisionBatchRecovery.model_validate(result.parsed)
        except ValidationError as exc:
            for page in batch:
                page.extraction_warnings.append(f"vision response failed schema validation: {str(exc)[:180]}")
            continue
        returned = set()
        for item in recovered.pages:
            if item.page not in by_number:
                continue
            returned.add(item.page)
            page = by_number[item.page]
            sections = list(item.ordered_text)
            sections.extend(f"FORMULA: {value}" for value in item.formulas_plain)
            sections.extend(f"TABLE: {value}" for value in item.tables_plain)
            sections.extend(f"VISUAL: {value}" for value in item.visual_relations)
            sections.extend(f"UNCERTAIN: {value}" for value in item.uncertain_items)
            if not sections and item.confidence >= 0.8 and not item.uncertain_items:
                sections.append("[VISION CONFIRMED: no readable instructional text on this page]")
            page.recovered_text = "\n".join(sections)
            page.recovery_model = result.model
            page.recovery_confidence = item.confidence
            page.heading_candidates = list(dict.fromkeys(page.heading_candidates + item.heading_candidates))[:16]
            if item.uncertain_items:
                page.extraction_warnings.append(f"vision marked {len(item.uncertain_items)} uncertain item(s)")
        for page in batch:
            if page.number not in returned:
                page.extraction_warnings.append("vision response omitted this page")
    return document
