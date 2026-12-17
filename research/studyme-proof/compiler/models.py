"""Strict, source-first data contracts for the StudyMe compiler proof.

The compiler may choose any applicable block sequence. The union is finite so the
frontend controls rendering and an LLM can never emit arbitrary HTML.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SourceSpan(StrictModel):
    id: str
    text: str
    bbox: tuple[float, float, float, float]
    font: str = ""
    font_size: float = 0
    bold: bool = False
    italic: bool = False


class SourcePage(StrictModel):
    number: int = Field(ge=1)
    width: float = Field(gt=0)
    height: float = Field(gt=0)
    native_text: str = ""
    recovered_text: str = ""
    recovery_model: str | None = None
    recovery_confidence: float | None = Field(default=None, ge=0, le=1)
    spans: list[SourceSpan] = Field(default_factory=list)
    heading_candidates: list[str] = Field(default_factory=list)
    image_count: int = Field(default=0, ge=0)
    rendered_image: str | None = None
    needs_vision: bool = False
    vision_priority: Literal["none", "helpful", "required"] = "none"
    extraction_warnings: list[str] = Field(default_factory=list)

    @property
    def effective_text(self) -> str:
        return self.native_text.strip() or self.recovered_text.strip()


class SourceDocument(StrictModel):
    source_id: str
    title_hint: str
    source_path: str
    sha256: str
    total_pages: int = Field(ge=1)
    pages: list[SourcePage]
    parser_version: str

    @model_validator(mode="after")
    def validate_pages(self):
        numbers = [page.number for page in self.pages]
        if len(numbers) != len(set(numbers)):
            raise ValueError("source page numbers must be unique")
        return self

    @property
    def valid_page_numbers(self) -> set[int]:
        return {page.number for page in self.pages}


class SourceRef(StrictModel):
    pages: list[int] = Field(min_length=1)
    span_ids: list[str] = Field(default_factory=list)

    @field_validator("pages")
    @classmethod
    def unique_pages(cls, value: list[int]) -> list[int]:
        return list(dict.fromkeys(value))


class SideHeading(StrictModel):
    title: str
    simplified_meaning: str
    source: SourceRef


class EmphasisEvidence(StrictModel):
    rank: int = Field(ge=1)
    level: Literal["high", "medium", "low", "foundation", "case"]
    source_depth: str
    confidence: float = Field(ge=0, le=1)


class RepresentationPlan(StrictModel):
    type: Literal[
        "direct_explanation", "flow", "hierarchy", "contrast", "causal_chain",
        "catalogue", "formula_method", "worked_problem", "decision_rule", "source_case",
    ]
    purpose: str
    source: SourceRef


class TopicNode(StrictModel):
    id: str
    title: str
    parent_id: str | None = None
    source: SourceRef
    side_headings: list[SideHeading] = Field(default_factory=list)
    must_cover: list[str] = Field(default_factory=list)
    emphasis: EmphasisEvidence
    representations: list[RepresentationPlan] = Field(default_factory=list)


class SourceIssue(StrictModel):
    kind: Literal["unreadable", "contradiction", "calculation", "ambiguous_structure", "missing_context"]
    description: str
    impact: str
    source: SourceRef


class NumericalFamily(StrictModel):
    id: str
    title: str
    source: SourceRef
    recognition_cues: list[str]
    formula_as_printed: str = ""
    method_steps_as_printed: list[str]
    observed_variations: list[str] = Field(default_factory=list)
    verification_plugin: str | None = None


class ChapterMap(StrictModel):
    chapter_title: str
    chapter_nature: Literal["theory", "numerical", "mixed"]
    source_order_topic_ids: list[str]
    topics: list[TopicNode]
    numerical_families: list[NumericalFamily] = Field(default_factory=list)
    source_issues: list[SourceIssue] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_topic_graph(self):
        ids = [topic.id for topic in self.topics]
        if len(ids) != len(set(ids)):
            raise ValueError("topic ids must be unique")
        known = set(ids)
        if set(self.source_order_topic_ids) != known:
            raise ValueError("source_order_topic_ids must contain every topic exactly once")
        for topic in self.topics:
            if topic.parent_id is not None and topic.parent_id not in known:
                raise ValueError(f"unknown parent topic {topic.parent_id}")
            if topic.parent_id == topic.id:
                raise ValueError("topic cannot parent itself")
        ranks = [topic.emphasis.rank for topic in self.topics]
        if len(ranks) != len(set(ranks)):
            raise ValueError("topic emphasis ranks must be unique")
        return self


class FlowNode(StrictModel):
    label: str
    explanation: str = ""
    source: SourceRef


class CatalogueItem(StrictModel):
    label: str
    explanation: str
    source: SourceRef


class ContrastRow(StrictModel):
    label: str = ""
    values: list[str]
    source: SourceRef


class FormulaVariable(StrictModel):
    symbol: str
    meaning: str


class CalculationStep(StrictModel):
    label: str
    expression: str
    explanation: str
    verified: bool
    source: SourceRef


class ProseBlock(StrictModel):
    type: Literal["prose"]
    title: str = ""
    text: str
    source: SourceRef


class FlowBlock(StrictModel):
    type: Literal["flow"]
    title: str
    nodes: list[FlowNode] = Field(min_length=2)
    source: SourceRef


class HierarchyBlock(StrictModel):
    type: Literal["hierarchy"]
    title: str
    root: str
    items: list[CatalogueItem]
    source: SourceRef


class ContrastBlock(StrictModel):
    type: Literal["contrast"]
    title: str
    columns: list[str] = Field(min_length=2)
    rows: list[ContrastRow]
    source: SourceRef


class CatalogueBlock(StrictModel):
    type: Literal["catalogue"]
    title: str
    items: list[CatalogueItem]
    source: SourceRef


class FormulaBlock(StrictModel):
    type: Literal["formula"]
    title: str
    formula_id: str
    display_latex: str
    variables: list[FormulaVariable]
    source: SourceRef
    verified: bool = False


class WorkedMethodBlock(StrictModel):
    type: Literal["worked_method"]
    title: str
    question: str
    givens: list[str]
    steps: list[CalculationStep]
    result: str
    source: SourceRef
    verification_status: Literal["verified", "partially_verified", "unverified", "source_conflict"]


class DecisionRuleBlock(StrictModel):
    type: Literal["decision_rule"]
    title: str
    rules: list[CatalogueItem]
    source: SourceRef


class SourceCaseBlock(StrictModel):
    type: Literal["source_case"]
    title: str
    events: list[CatalogueItem]
    source: SourceRef


class SourceWarningBlock(StrictModel):
    type: Literal["source_warning"]
    title: str
    source_statement: str
    verified_finding: str
    impact: str
    source: SourceRef


LessonBlock = Annotated[
    Union[
        ProseBlock, FlowBlock, HierarchyBlock, ContrastBlock, CatalogueBlock,
        FormulaBlock, WorkedMethodBlock, DecisionRuleBlock, SourceCaseBlock,
        SourceWarningBlock,
    ],
    Field(discriminator="type"),
]


class CompiledTopic(StrictModel):
    topic_id: str
    title: str
    central_idea: str
    blocks: list[LessonBlock]
    covered_source_pages: list[int]
    unresolved_issues: list[SourceIssue] = Field(default_factory=list)
    compiler_model: str
    prompt_version: str


class VisionPageRecovery(StrictModel):
    page: int = Field(ge=1)
    ordered_text: list[str]
    heading_candidates: list[str] = Field(default_factory=list)
    formulas_plain: list[str] = Field(default_factory=list)
    tables_plain: list[str] = Field(default_factory=list)
    visual_relations: list[str] = Field(default_factory=list)
    uncertain_items: list[str] = Field(default_factory=list)
    confidence: float = Field(ge=0, le=1)


class VisionBatchRecovery(StrictModel):
    pages: list[VisionPageRecovery]


class VerificationResult(StrictModel):
    plugin: str
    supported: bool
    verified: bool
    normalized_inputs: dict[str, Any] = Field(default_factory=dict)
    computed_outputs: dict[str, Any] = Field(default_factory=dict)
    discrepancies: list[str] = Field(default_factory=list)
    error: str | None = None
