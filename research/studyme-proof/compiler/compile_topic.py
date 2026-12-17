"""Compile one mapped topic into adaptive, source-cited learning blocks."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError

from .models import CompiledTopic, SourceDocument, TopicNode
from .router import ModelRouter

PROMPT_VERSION = "topic-compiler-v3"

TOPIC_PROMPT = """Compile the supplied topic into clear learning blocks using only the source packet.

Rules:
- Preserve every meaningful side heading and distinction in the mapped topic.
- Simplify wording; do not summarise away meaning and do not prolong it.
- Explain how the parts connect. Do not merely rewrite bullets.
- Select only block types that fit this topic. There is no fixed block sequence.
- Do not add internet facts, outside examples, examination advice, memory tricks, quizzes, generic recaps or invented variations.
- Keep prose blocks to at most three sentences. Keep flow/catalogue item explanations concise.
- Every block and nested item must cite valid source pages.
- For numerical content, never mark arithmetic verified. Verification is added by deterministic code after generation.
- Use valid KaTeX in display_latex when a source formula is readable. Use verified=false.

Return JSON only:
{
 "topic_id":"...","title":"...","central_idea":"one clear source-backed sentence",
 "blocks":[
  {"type":"prose","title":"...","text":"...","source":{"pages":[1],"span_ids":[]}},
  {"type":"flow","title":"...","nodes":[{"label":"...","explanation":"...","source":{"pages":[1],"span_ids":[]}}],"source":{"pages":[1],"span_ids":[]}},
  {"type":"hierarchy","title":"...","root":"...","items":[{"label":"...","explanation":"...","source":{"pages":[1],"span_ids":[]}}],"source":{"pages":[1],"span_ids":[]}},
  {"type":"contrast","title":"...","columns":["...","..."],"rows":[{"label":"...","values":["...","..."],"source":{"pages":[1],"span_ids":[]}}],"source":{"pages":[1],"span_ids":[]}},
  {"type":"catalogue","title":"...","items":[{"label":"...","explanation":"...","source":{"pages":[1],"span_ids":[]}}],"source":{"pages":[1],"span_ids":[]}},
  {"type":"formula","title":"...","formula_id":"source_formula_1","display_latex":"...","variables":[{"symbol":"...","meaning":"..."}],"source":{"pages":[1],"span_ids":[]},"verified":false},
  {"type":"worked_method","title":"...","question":"...","givens":["..."],"steps":[{"label":"...","expression":"...","explanation":"...","verified":false,"source":{"pages":[1],"span_ids":[]}}],"result":"source result or unresolved","source":{"pages":[1],"span_ids":[]},"verification_status":"unverified|source_conflict"},
  {"type":"decision_rule","title":"...","rules":[{"label":"condition","explanation":"action","source":{"pages":[1],"span_ids":[]}}],"source":{"pages":[1],"span_ids":[]}},
  {"type":"source_case","title":"...","events":[{"label":"...","explanation":"...","source":{"pages":[1],"span_ids":[]}}],"source":{"pages":[1],"span_ids":[]}},
  {"type":"source_warning","title":"...","source_statement":"...","verified_finding":"not yet verified","impact":"...","source":{"pages":[1],"span_ids":[]}}
 ],
 "covered_source_pages":[1],"unresolved_issues":[],
 "compiler_model":"filled by server","prompt_version":"topic-compiler-v3"
}

Include only applicable block objects, never every example type.
"""


@dataclass
class TopicDiagnostics:
    model: str
    seconds: float
    errors: list[str]
    valid_page_citations: bool
    block_count: int


def _source_packet(document: SourceDocument, topic: TopicNode) -> str:
    wanted = set(topic.source.pages)
    lines = [
        f"TOPIC_ID: {topic.id}",
        f"TOPIC_TITLE: {topic.title}",
        "MUST COVER: " + " | ".join(topic.must_cover),
        "SOURCE PAGES:",
    ]
    for page in document.pages:
        if page.number not in wanted:
            continue
        lines.append(f"[[page:{page.number}]]")
        if page.heading_candidates:
            lines.append("HEADINGS: " + " | ".join(page.heading_candidates))
        lines.append(page.effective_text or "[UNREADABLE]")
    return "\n".join(lines)


def _all_pages(value: Any) -> list[int]:
    pages = []
    if isinstance(value, dict):
        for key, item in value.items():
            if key == "pages" and isinstance(item, list):
                pages.extend(int(page) for page in item if str(page).isdigit())
            else:
                pages.extend(_all_pages(item))
    elif isinstance(value, list):
        for item in value:
            pages.extend(_all_pages(item))
    return pages


def _block_tokens(block) -> set[str]:
    payload = block.model_dump(mode="json", exclude={"source"})
    words = re.findall(r"[a-z0-9]+", json.dumps(payload, ensure_ascii=False).casefold())
    stop = {"the", "and", "that", "with", "from", "this", "title", "type", "pages", "span", "source"}
    return {word for word in words if len(word) > 3 and word not in stop}


def _similarity(left, right) -> float:
    left_tokens, right_tokens = _block_tokens(left), _block_tokens(right)
    union = left_tokens | right_tokens
    return len(left_tokens & right_tokens) / len(union) if union else 0


def _prune_repetitive_blocks(blocks):
    kept = []
    removed = []
    for block in blocks:
        drop_current = False
        for index, previous in enumerate(list(kept)):
            previous_pages, current_pages = set(previous.source.pages), set(block.source.pages)
            shared_pages = previous_pages & current_pages
            overlap = len(shared_pages) / min(len(previous_pages), len(current_pages)) if previous_pages and current_pages else 0
            if overlap < 0.50:
                continue
            similarity = _similarity(previous, block)
            pair = {previous.type, block.type}
            threshold = 0.18 if pair == {"flow", "prose"} else 0.35 if pair == {"flow", "catalogue"} else 0.65
            if similarity < threshold:
                continue
            if "flow" in pair and block.type == "flow":
                removed.append(previous.title)
                kept[index] = block
            else:
                removed.append(block.title)
            drop_current = True
            break
        if not drop_current:
            kept.append(block)
    return kept, removed


def _duplicate_blocks(blocks) -> list[tuple[str, str, float]]:
    duplicates = []
    for left in range(len(blocks)):
        for right in range(left + 1, len(blocks)):
            left_pages, right_pages = set(blocks[left].source.pages), set(blocks[right].source.pages)
            shared_pages = left_pages & right_pages
            overlap = len(shared_pages) / min(len(left_pages), len(right_pages)) if left_pages and right_pages else 0
            if overlap < 0.50:
                continue
            similarity = _similarity(blocks[left], blocks[right])
            redundant_types = {"prose", "flow", "hierarchy", "catalogue", "contrast"}
            if similarity >= 0.50 and blocks[left].type in redundant_types and blocks[right].type in redundant_types:
                duplicates.append((blocks[left].title, blocks[right].title, round(similarity, 2)))
    return duplicates


def compile_topic(document: SourceDocument, topic: TopicNode, nature: str, router: ModelRouter) -> tuple[CompiledTopic | None, TopicDiagnostics]:
    prompt = TOPIC_PROMPT + "\n" + _source_packet(document, topic)
    task = "numerical" if nature in ("numerical", "mixed") and any(rep.type in ("formula_method", "worked_problem") for rep in topic.representations) else "theory"
    errors = []
    for provider, model in ModelRouter.TASK_MODELS[task]:
        response = router.call(task, prompt, models=[(provider, model)])
        if not response.parsed:
            errors.append(response.error or f"{model} returned no result")
            continue
        payload = dict(response.parsed)
        payload["compiler_model"] = model
        payload["prompt_version"] = PROMPT_VERSION
        try:
            compiled = CompiledTopic.model_validate(payload)
        except ValidationError as exc:
            errors.append(f"{model}: {str(exc)[:500]}")
            continue
        compiled.blocks, pruned = _prune_repetitive_blocks(compiled.blocks)
        if pruned:
            errors.append(f"{model}: pruned repetitive blocks {pruned}")
        if len(compiled.blocks) > 8:
            errors.append(f"{model}: too many blocks ({len(compiled.blocks)}); topic was not simplified")
            continue
        overlong = [block.title for block in compiled.blocks if block.type == "prose" and len(block.text) > 600]
        if overlong:
            errors.append(f"{model}: overlong prose blocks {overlong}")
            continue
        duplicates = _duplicate_blocks(compiled.blocks)
        if duplicates:
            errors.append(f"{model}: repetitive blocks {duplicates}")
            continue
        refs = set(_all_pages(compiled.model_dump(mode="json")))
        if not refs.issubset(document.valid_page_numbers) or not refs.issubset(set(topic.source.pages)):
            errors.append(f"{model}: invalid or out-of-topic page citations {sorted(refs - set(topic.source.pages))}")
            continue
        if not compiled.blocks:
            errors.append(f"{model}: no learning blocks")
            continue
        return compiled, TopicDiagnostics(model, response.seconds, errors, True, len(compiled.blocks))
    return None, TopicDiagnostics(ModelRouter.TASK_MODELS[task][-1][1], 0, errors, False, 0)
