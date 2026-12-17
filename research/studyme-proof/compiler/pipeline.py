"""End-to-end orchestration for the isolated eight-chapter compiler proof."""

from __future__ import annotations

import difflib
import json
from dataclasses import asdict, dataclass
from pathlib import Path

from .cases import CompilerCase
from .compile_topic import compile_topic
from .extract import extract_pdf, source_prompt_text
from .map_chapter import compile_chapter_map
from .models import ChapterMap, CompiledTopic, SourceDocument, VerificationResult
from .numerical import (
    AssignmentProblem,
    LinearConstraint,
    LinearProgram2D,
    Mm1Problem,
    NumericalVerifier,
    TransportationProblem,
)
from .router import ModelRouter
from .publish import safe_projection
from .vision import recover_vision_pages


@dataclass
class CaseMetrics:
    source_id: str
    category: str
    pages: int
    native_empty_pages: list[int]
    vision_requested_pages: list[int]
    vision_recovered_pages: list[int]
    unreadable_pages: list[int]
    map_model: str | None
    map_seconds: float
    map_page_coverage: float
    map_errors: list[str]
    topic_count: int
    representative_topic: str | None
    compiler_model: str | None
    compiler_seconds: float
    block_types: list[str]
    compiler_errors: list[str]
    verification_plugin: str | None
    verification_passed: bool | None
    publish_status: str
    publishable: bool
    removed_unverified_blocks: list[str]


def reference_verification(case: CompilerCase) -> tuple[VerificationResult | None, list[int]]:
    """Verify one source example per numerical case after manual normalization.

    The normalization is deliberately identified as manual. It proves the solver
    plugin, not automatic question extraction; automatic normalization is a later
    production integration step.
    """
    if case.source_id == "qbm2":
        result = NumericalVerifier.lp_2d(LinearProgram2D(
            objective=(40, 50), direction="max",
            constraints=[
                LinearConstraint(coefficients=(1, 2), relation="<=", rhs=40),
                LinearConstraint(coefficients=(4, 3), relation="<=", rhs=120),
            ],
        ))
        return result, [3, 9, 11]
    if case.source_id == "qbm5":
        result = NumericalVerifier.assignment(AssignmentProblem(costs=[[8, 9, 7], [4, 3, 5], [8, 5, 6]]))
        return result, [2]
    if case.source_id == "qbm7":
        result = NumericalVerifier.mm1(Mm1Problem(arrival_rate=25, service_rate=30, probability_n=2))
        return result, [17, 18, 19, 20, 21]
    if case.source_id == "qbm4":
        result = NumericalVerifier.northwest_corner(TransportationProblem(
            supply=[500, 600, 250], demand=[600, 400, 200, 150],
        ))
        return result, [6, 11, 13]
    return None, []


def choose_representative(chapter_map: ChapterMap, case: CompilerCase):
    if not chapter_map.topics:
        return None
    exact = [topic for topic in chapter_map.topics if topic.title.casefold() == case.representative_title.casefold()]
    if exact:
        return exact[0]
    return max(
        chapter_map.topics,
        key=lambda topic: difflib.SequenceMatcher(None, topic.title.casefold(), case.representative_title.casefold()).ratio(),
    )


def run_case(case: CompilerCase, repo_root: Path, workspace: Path, router: ModelRouter) -> CaseMetrics:
    case_dir = workspace / "outputs" / case.source_id
    renders = workspace / "artifacts" / case.source_id / "pages"
    case_dir.mkdir(parents=True, exist_ok=True)

    source_path = case_dir / "source-ir.json"
    if source_path.exists():
        document = SourceDocument.model_validate_json(source_path.read_text(encoding="utf-8"))
    else:
        document = extract_pdf(case.source_id, case.title_hint, case.path(repo_root), renders)

    native_empty = [page.number for page in document.pages if not page.native_text]
    vision_requested = [page.number for page in document.pages if page.needs_vision]
    if any(page.needs_vision and not page.recovered_text for page in document.pages):
        document = recover_vision_pages(document, router)
    source_path.write_text(document.model_dump_json(indent=2), encoding="utf-8")
    (case_dir / "source.txt").write_text(source_prompt_text(document), encoding="utf-8")

    chapter_map, map_diag = compile_chapter_map(document, router)
    if chapter_map:
        (case_dir / "chapter-map.json").write_text(chapter_map.model_dump_json(indent=2), encoding="utf-8")
    (case_dir / "map-diagnostics.json").write_text(json.dumps(asdict(map_diag), indent=2), encoding="utf-8")

    representative = choose_representative(chapter_map, case) if chapter_map else None
    if representative:
        document = recover_vision_pages(
            document,
            router,
            page_numbers=set(representative.source.pages),
            include_helpful=True,
        )
        source_path.write_text(document.model_dump_json(indent=2), encoding="utf-8")
        (case_dir / "source.txt").write_text(source_prompt_text(document), encoding="utf-8")
    recovered = [page.number for page in document.pages if page.recovered_text]
    unreadable = [page.number for page in document.pages if not page.effective_text]

    compiled: CompiledTopic | None = None
    compiler_diag = None
    if representative and chapter_map:
        compiled, compiler_diag = compile_topic(document, representative, chapter_map.chapter_nature, router)
        if compiled:
            (case_dir / "compiled-topic.json").write_text(compiled.model_dump_json(indent=2), encoding="utf-8")
        (case_dir / "compiler-diagnostics.json").write_text(json.dumps(asdict(compiler_diag), indent=2), encoding="utf-8")

    verification, verification_pages = reference_verification(case)
    if verification:
        payload = {
            "normalization": "manually normalized from the cited source pages for this proof",
            "source_pages": verification_pages,
            "result": verification.model_dump(mode="json"),
        }
        (case_dir / "reference-verification.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")

    publish_status = "blocked"
    publishable = False
    removed_unverified: list[str] = []
    if compiled:
        projection, gate = safe_projection(case.source_id, compiled, verification)
        publish_status = gate.status
        publishable = gate.publishable
        removed_unverified = gate.removed_blocks
        (case_dir / "publishable-topic.json").write_text(projection.model_dump_json(indent=2), encoding="utf-8")
        (case_dir / "publish-gate.json").write_text(json.dumps(asdict(gate), ensure_ascii=False, indent=2), encoding="utf-8")

    return CaseMetrics(
        source_id=case.source_id,
        category=case.category,
        pages=len(document.pages),
        native_empty_pages=native_empty,
        vision_requested_pages=vision_requested,
        vision_recovered_pages=recovered,
        unreadable_pages=unreadable,
        map_model=map_diag.model if chapter_map else None,
        map_seconds=map_diag.seconds,
        map_page_coverage=map_diag.meaningful_page_coverage,
        map_errors=map_diag.validation_errors,
        topic_count=len(chapter_map.topics) if chapter_map else 0,
        representative_topic=representative.title if representative else None,
        compiler_model=compiler_diag.model if compiled and compiler_diag else None,
        compiler_seconds=compiler_diag.seconds if compiler_diag else 0,
        block_types=[block.type for block in compiled.blocks] if compiled else [],
        compiler_errors=compiler_diag.errors if compiler_diag else [],
        verification_plugin=verification.plugin if verification else None,
        verification_passed=verification.verified if verification else None,
        publish_status=publish_status,
        publishable=publishable,
        removed_unverified_blocks=removed_unverified,
    )
