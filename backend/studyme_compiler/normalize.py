"""Automatic source-to-verifier normalization for supported numerical families."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Annotated, Literal, Union

from pydantic import Field, TypeAdapter, ValidationError, model_validator

from .models import (
    CalculationStep,
    ChapterMap,
    NumericalFamily,
    SourceDocument,
    SourceRef,
    StrictModel,
    VerificationResult,
    WorkedMethodBlock,
)
from .numerical import (
    AssignmentProblem,
    LinearConstraint,
    LinearProgram2D,
    Mm1Problem,
    NumericalVerifier,
    TransportationProblem,
)
from .router import ModelRouter

PROMPT_VERSION = "numerical-normalizer-v1"


class NormalizationBase(StrictModel):
    problem_id: str
    question: str
    source: SourceRef
    confidence: float = Field(ge=0, le=1)
    ambiguities: list[str] = Field(default_factory=list)


class ClaimedLpResult(StrictModel):
    point: tuple[float, float] | None = None
    objective_value: float | None = None


class LpNormalization(NormalizationBase):
    problem_type: Literal["lp_2d"]
    variable_labels: tuple[str, str]
    direction: Literal["max", "min"]
    objective: tuple[float, float]
    constraints: list[LinearConstraint]
    source_claimed: ClaimedLpResult | None = None


class ClaimedAssignmentResult(StrictModel):
    assignment_zero_based: list[int] | None = None
    total_cost: float | None = None


class AssignmentNormalization(NormalizationBase):
    problem_type: Literal["assignment"]
    row_labels: list[str]
    column_labels: list[str]
    direction: Literal["min", "max"] = "min"
    costs: list[list[float]]
    source_claimed: ClaimedAssignmentResult | None = None

    @model_validator(mode="after")
    def validate_matrix(self):
        size = len(self.costs)
        if size < 2 or any(len(row) != size for row in self.costs):
            raise ValueError("assignment cost matrix must be square")
        if len(self.row_labels) != size or len(self.column_labels) != size:
            raise ValueError("assignment labels must match matrix size")
        return self


class ClaimedQueueResult(StrictModel):
    utilization: float | None = None
    Lq: float | None = None
    Ls: float | None = None
    Wq_minutes: float | None = None
    Ws_minutes: float | None = None
    probability_n: float | None = None


class QueueNormalization(NormalizationBase):
    problem_type: Literal["queue_mm1"]
    arrival_rate_per_hour: float = Field(gt=0)
    service_rate_per_hour: float | None = Field(default=None, gt=0)
    service_time_minutes: float | None = Field(default=None, gt=0)
    probability_n: int | None = Field(default=None, ge=0)
    source_claimed: ClaimedQueueResult | None = None

    @model_validator(mode="after")
    def require_service_measure(self):
        if self.service_rate_per_hour is None and self.service_time_minutes is None:
            raise ValueError("service rate or service time is required")
        return self


class ClaimedTransportResult(StrictModel):
    total_cost: float | None = None
    allocation: list[list[float]] | None = None


class TransportationNormalization(NormalizationBase):
    problem_type: Literal["transportation"]
    method: Literal["northwest_corner", "least_cost", "vogel"]
    row_labels: list[str]
    column_labels: list[str]
    supply: list[float]
    demand: list[float]
    costs: list[list[float]]
    source_claimed: ClaimedTransportResult | None = None

    @model_validator(mode="after")
    def validate_shape(self):
        rows, columns = len(self.supply), len(self.demand)
        if len(self.costs) != rows or any(len(row) != columns for row in self.costs):
            raise ValueError("transportation cost matrix shape does not match supply/demand")
        if len(self.row_labels) != rows or len(self.column_labels) != columns:
            raise ValueError("transportation labels do not match matrix shape")
        return self


NormalizedProblem = Annotated[
    Union[LpNormalization, AssignmentNormalization, QueueNormalization, TransportationNormalization],
    Field(discriminator="problem_type"),
]
NORMALIZED_ADAPTER = TypeAdapter(NormalizedProblem)


@dataclass
class NormalizationDiagnostics:
    family_id: str
    model: str | None
    seconds: float
    status: str
    schema_errors: list[str]
    grounding_errors: list[str]
    ambiguities: list[str]
    source_pages: list[int]


NORMALIZATION_PROMPT = """Extract exactly one complete numerical problem from the supplied source and normalize it for deterministic verification.
You are a data extractor, not a solver.

Rules:
- Use only the supplied source pages and the requested family/method.
- Select a problem only when all required inputs are visible.
- Copy numbers, signs, units, row/column order and inequality directions exactly.
- Do not calculate missing values, repair source mistakes, or infer a matrix cell.
- Put uncertainty in ambiguities. If a required input is unreadable, keep confidence below 0.75.
- source.pages must cite every page used for the normalized inputs.
- Use zero-based indexes only for source_claimed assignment arrays.
- Output one object matching exactly one schema below. Do not output wrapper text.

LP schema:
{"problem_type":"lp_2d","problem_id":"...","question":"...","source":{"pages":[1],"span_ids":[]},"confidence":0.0,"ambiguities":[],"variable_labels":["x1","x2"],"direction":"max|min","objective":[0,0],"constraints":[{"coefficients":[0,0],"relation":"<=|>=","rhs":0}],"source_claimed":{"point":[0,0],"objective_value":0}}
Use direction value "max" or "min" (not "in").

Assignment schema:
{"problem_type":"assignment","problem_id":"...","question":"...","source":{"pages":[1],"span_ids":[]},"confidence":0.0,"ambiguities":[],"row_labels":["..."],"column_labels":["..."],"direction":"min","costs":[[0,0],[0,0]],"source_claimed":{"assignment_zero_based":null,"total_cost":null}}

Queue schema:
{"problem_type":"queue_mm1","problem_id":"...","question":"...","source":{"pages":[1],"span_ids":[]},"confidence":0.0,"ambiguities":[],"arrival_rate_per_hour":0,"service_rate_per_hour":null,"service_time_minutes":null,"probability_n":null,"source_claimed":{"utilization":null,"Lq":null,"Ls":null,"Wq_minutes":null,"Ws_minutes":null,"probability_n":null}}

Transportation schema:
{"problem_type":"transportation","problem_id":"...","question":"...","source":{"pages":[1],"span_ids":[]},"confidence":0.0,"ambiguities":[],"method":"northwest_corner|least_cost|vogel","row_labels":["..."],"column_labels":["..."],"supply":[0],"demand":[0],"costs":[[0]],"source_claimed":{"total_cost":null,"allocation":null}}

REQUESTED FAMILY:
"""


def _family_type(family: NumericalFamily) -> str | None:
    plugin = family.verification_plugin
    if plugin == "lp":
        return "lp_2d"
    if plugin == "assignment":
        return "assignment"
    if plugin == "queue_mm1":
        return "queue_mm1"
    if plugin == "transportation":
        return "transportation"
    return None


def _related_pages(chapter_map: ChapterMap, family: NumericalFamily) -> set[int]:
    pages = set(family.source.pages)
    family_title = family.title.casefold()
    family_words = {word for word in re.findall(r"[a-z]+", family_title) if len(word) > 3}
    for topic in chapter_map.topics:
        topic_words = {word for word in re.findall(r"[a-z]+", topic.title.casefold()) if len(word) > 3}
        if pages & set(topic.source.pages) or len(family_words & topic_words) >= 2:
            pages.update(topic.source.pages)
    return pages


def _source_packet(document: SourceDocument, pages: set[int]) -> str:
    lines = []
    for page in document.pages:
        if page.number not in pages:
            continue
        lines.append(f"[[page:{page.number}]]")
        lines.append(page.effective_text or "[UNREADABLE]")
    return "\n".join(lines)


def _source_numbers(document: SourceDocument, pages: set[int]) -> list[float]:
    values = []
    number_words = {
        "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
        "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    }
    for page in document.pages:
        if page.number not in pages:
            continue
        original = page.effective_text
        text = original.replace(",", "")
        for raw in re.findall(r"(?<![A-Za-z])[-+]?\d+(?:\.\d+)?", text):
            try:
                values.append(float(raw))
            except ValueError:
                pass
        lowered = original.casefold()
        values.extend(float(number) for word, number in number_words.items() if re.search(rf"\b{word}\b", lowered))
    return values


def _input_numbers(problem: NormalizedProblem) -> list[float]:
    if isinstance(problem, LpNormalization):
        return [*problem.objective, *[value for item in problem.constraints for value in (*item.coefficients, item.rhs)]]
    if isinstance(problem, AssignmentNormalization):
        return [value for row in problem.costs for value in row]
    if isinstance(problem, QueueNormalization):
        values = [problem.arrival_rate_per_hour]
        # Prefer the directly stated service time. A service rate supplied beside
        # it is a deterministic conversion, not a second source input.
        if problem.service_time_minutes is not None:
            values.append(problem.service_time_minutes)
        elif problem.service_rate_per_hour is not None:
            values.append(problem.service_rate_per_hour)
        if problem.probability_n is not None:
            values.append(float(problem.probability_n))
        return values
    return [*problem.supply, *problem.demand, *[value for row in problem.costs for value in row]]


def _grounding_errors(problem: NormalizedProblem, document: SourceDocument, allowed_pages: set[int]) -> list[str]:
    errors = []
    if not set(problem.source.pages).issubset(allowed_pages):
        errors.append(f"citations outside family packet: {sorted(set(problem.source.pages) - allowed_pages)}")
    source_numbers = _source_numbers(document, set(problem.source.pages))
    missing = []
    for number in _input_numbers(problem):
        if abs(number) <= 1:
            continue
        if not any(abs(number - source) <= max(1e-6, abs(number) * 1e-7) for source in source_numbers):
            missing.append(number)
    if missing:
        errors.append(f"normalized input numbers not found on cited pages: {sorted(set(missing))}")
    if problem.confidence < 0.75:
        errors.append(f"normalization confidence too low: {problem.confidence}")
    if problem.ambiguities:
        errors.append(f"unresolved ambiguities: {problem.ambiguities}")
    return errors


def normalize_family(document: SourceDocument, chapter_map: ChapterMap, family: NumericalFamily, router: ModelRouter) -> tuple[NormalizedProblem | None, NormalizationDiagnostics]:
    expected_type = _family_type(family)
    pages = _related_pages(chapter_map, family)
    if expected_type is None:
        return None, NormalizationDiagnostics(family.id, None, 0, "unsupported", [], ["unsupported verifier plugin"], [], sorted(pages))
    family_info = json.dumps({
        "expected_problem_type": expected_type,
        "family_title": family.title,
        "recognition_cues": family.recognition_cues,
        "formula_as_printed": family.formula_as_printed,
        "method_steps": family.method_steps_as_printed,
        "source_pages": sorted(pages),
    }, ensure_ascii=False)
    prompt = NORMALIZATION_PROMPT + family_info + "\n\nSOURCE:\n" + _source_packet(document, pages)
    schema_errors: list[str] = []
    for provider, model in ModelRouter.TASK_MODELS["numerical_normalization"]:
        response = router.call("numerical_normalization", prompt, models=[(provider, model)])
        if not response.parsed:
            schema_errors.append(response.error or f"{model} returned no JSON")
            continue
        try:
            problem = NORMALIZED_ADAPTER.validate_python(response.parsed)
        except ValidationError as exc:
            schema_errors.append(f"{model}: {str(exc)[:700]}")
            continue
        if problem.problem_type != expected_type:
            schema_errors.append(f"{model}: expected {expected_type}, got {problem.problem_type}")
            continue
        grounding = _grounding_errors(problem, document, pages)
        status = "ready" if not grounding else "rejected"
        diagnostics = NormalizationDiagnostics(
            family.id, model, response.seconds, status, schema_errors, grounding,
            problem.ambiguities, sorted(pages),
        )
        if not grounding:
            return problem, diagnostics
        schema_errors.extend(f"{model}: {error}" for error in grounding)
    return None, NormalizationDiagnostics(family.id, None, 0, "failed", schema_errors, [], [], sorted(pages))


def verify_normalized(problem: NormalizedProblem) -> VerificationResult:
    if isinstance(problem, LpNormalization):
        return NumericalVerifier.lp_2d(LinearProgram2D(
            objective=problem.objective, direction=problem.direction, constraints=problem.constraints,
        ))
    if isinstance(problem, AssignmentNormalization):
        return NumericalVerifier.assignment(AssignmentProblem(costs=problem.costs, direction=problem.direction))
    if isinstance(problem, QueueNormalization):
        service_rate = problem.service_rate_per_hour or (60.0 / float(problem.service_time_minutes))
        return NumericalVerifier.mm1(Mm1Problem(
            arrival_rate=problem.arrival_rate_per_hour,
            service_rate=service_rate,
            probability_n=problem.probability_n,
        ))
    transport = TransportationProblem(supply=problem.supply, demand=problem.demand, costs=problem.costs)
    if problem.method == "northwest_corner":
        return NumericalVerifier.northwest_corner(transport)
    if problem.method == "least_cost":
        return NumericalVerifier.least_cost(transport)
    return NumericalVerifier.vogel(transport)


def compare_claimed(problem: NormalizedProblem, verification: VerificationResult, tolerance: float = 0.015) -> list[str]:
    claimed = problem.source_claimed
    if claimed is None or not verification.verified:
        return []
    outputs = verification.computed_outputs
    differences = []

    def compare(label: str, source: float | None, computed: float | None):
        if source is None or computed is None:
            return
        allowed = max(1e-6, abs(computed) * tolerance)
        if abs(source - computed) > allowed:
            differences.append(f"{label}: source={source}, computed={computed}")

    if isinstance(problem, LpNormalization):
        if claimed.point and outputs.get("optimal_point"):
            for index, (source, computed) in enumerate(zip(claimed.point, outputs["optimal_point"]), 1):
                compare(f"optimal variable {index}", source, computed)
        compare("objective", claimed.objective_value, outputs.get("optimal_value"))
    elif isinstance(problem, AssignmentNormalization):
        compare("total cost", claimed.total_cost, outputs.get("total_cost"))
    elif isinstance(problem, QueueNormalization):
        compare("utilization", claimed.utilization, outputs.get("utilization"))
        compare("Lq", claimed.Lq, outputs.get("Lq"))
        compare("Ls", claimed.Ls, outputs.get("Ls"))
        compare("Wq minutes", claimed.Wq_minutes, outputs.get("Wq_hours", 0) * 60)
        compare("Ws minutes", claimed.Ws_minutes, outputs.get("Ws_hours", 0) * 60)
        if problem.probability_n is not None:
            compare(f"P{problem.probability_n}", claimed.probability_n, outputs.get(f"P{problem.probability_n}"))
    else:
        compare("total cost", claimed.total_cost, outputs.get("total_cost"))
    return differences


def build_verified_method(problem: NormalizedProblem, verification: VerificationResult) -> WorkedMethodBlock:
    """Build a learner-visible worked block entirely from normalized inputs and solver outputs."""
    if not verification.verified:
        raise ValueError("cannot build a verified method from a failed verification")
    source = problem.source
    outputs = verification.computed_outputs

    if isinstance(problem, LpNormalization):
        objective = f"{problem.direction.title()} Z = {problem.objective[0]:g}x₁ + {problem.objective[1]:g}x₂"
        constraints = [f"{item.coefficients[0]:g}x₁ + {item.coefficients[1]:g}x₂ {item.relation} {item.rhs:g}" for item in problem.constraints]
        corners = [tuple(point) for point in outputs["corner_points"]]
        values = [problem.objective[0] * point[0] + problem.objective[1] * point[1] for point in corners]
        best = tuple(outputs["optimal_point"])
        steps = [
            CalculationStep(label="Find feasible corner points", expression="; ".join(f"({x:g}, {y:g})" for x, y in corners), explanation="The optimum of this two-variable model must occur at a feasible corner point.", verified=True, source=source),
            CalculationStep(label="Evaluate the objective", expression="; ".join(f"Z({x:g},{y:g}) = {value:g}" for (x, y), value in zip(corners, values)), explanation="Substitute every feasible corner into the objective function.", verified=True, source=source),
            CalculationStep(label="Choose the best feasible value", expression=f"x₁ = {best[0]:g}, x₂ = {best[1]:g}; Z = {outputs['optimal_value']:g}", explanation=f"Select the {'largest' if problem.direction == 'max' else 'smallest'} objective value.", verified=True, source=source),
        ]
        return WorkedMethodBlock(type="worked_method", title="Verified graphical solution", question=problem.question, givens=[objective, *constraints, "x₁, x₂ ≥ 0"], steps=steps, result=f"Optimal point ({best[0]:g}, {best[1]:g}); objective value {outputs['optimal_value']:g}.", source=source, verification_status="verified")

    if isinstance(problem, AssignmentNormalization):
        assignment = outputs["assignment_zero_based"]
        pairs = [f"{problem.row_labels[row]} → {problem.column_labels[column]} (cost {problem.costs[row][column]:g})" for row, column in enumerate(assignment)]
        steps = [
            CalculationStep(label="Use each row and column once", expression="; ".join(pairs), explanation="This is the minimum-cost one-to-one assignment found from the source matrix.", verified=True, source=source),
            CalculationStep(label="Add the selected costs", expression=" + ".join(f"{problem.costs[row][column]:g}" for row, column in enumerate(assignment)) + f" = {outputs['total_cost']:g}", explanation="Only the costs at the selected row-column pairs are included.", verified=True, source=source),
        ]
        matrix = [f"{label}: " + ", ".join(f"{value:g}" for value in row) for label, row in zip(problem.row_labels, problem.costs)]
        return WorkedMethodBlock(type="worked_method", title="Verified assignment", question=problem.question, givens=["Columns: " + ", ".join(problem.column_labels), *matrix], steps=steps, result=f"Minimum total cost = {outputs['total_cost']:g}.", source=source, verification_status="verified")

    if isinstance(problem, QueueNormalization):
        service = problem.service_rate_per_hour or (60.0 / float(problem.service_time_minutes))
        probability_key = f"P{problem.probability_n}" if problem.probability_n is not None else None
        steps = [
            CalculationStep(label="Convert and compare the rates", expression=f"λ = {problem.arrival_rate_per_hour:g}/hour; μ = {service:g}/hour; ρ = {outputs['utilization']:.4f}", explanation="A stable M/M/1 queue requires the service rate to exceed the arrival rate.", verified=True, source=source),
            CalculationStep(label="Find customers in line and system", expression=f"Lq = {outputs['Lq']:.4f}; Ls = {outputs['Ls']:.4f}", explanation="Lq counts the average waiting in line; Ls includes the customer in service.", verified=True, source=source),
            CalculationStep(label="Find waiting times", expression=f"Wq = {outputs['Wq_hours'] * 60:.4f} minutes; Ws = {outputs['Ws_hours'] * 60:.4f} minutes", explanation="Convert the calculated hours to minutes.", verified=True, source=source),
        ]
        if probability_key:
            steps.append(CalculationStep(label=f"Find probability of exactly {problem.probability_n}", expression=f"{probability_key} = {outputs[probability_key]:.6f}", explanation="Apply the M/M/1 system-size probability formula.", verified=True, source=source))
        result_parts = [f"ρ={outputs['utilization']:.4f}", f"Lq={outputs['Lq']:.4f}", f"Ls={outputs['Ls']:.4f}", f"Wq={outputs['Wq_hours'] * 60:.4f} min", f"Ws={outputs['Ws_hours'] * 60:.4f} min"]
        if probability_key:
            result_parts.append(f"{probability_key}={outputs[probability_key]:.6f}")
        givens = [f"Arrival rate λ = {problem.arrival_rate_per_hour:g} per hour"]
        if problem.service_time_minutes is not None:
            givens.append(f"Mean service time = {problem.service_time_minutes:g} minutes")
        else:
            givens.append(f"Service rate μ = {service:g} per hour")
        return WorkedMethodBlock(type="worked_method", title="Verified M/M/1 solution", question=problem.question, givens=givens, steps=steps, result="; ".join(result_parts), source=source, verification_status="verified")

    allocation = outputs["allocation"]
    method_names = {"northwest_corner": "North-West Corner", "least_cost": "Least Cost", "vogel": "Vogel's Approximation"}
    allocation_lines = []
    for row, values in enumerate(allocation):
        for column, amount in enumerate(values):
            if amount:
                allocation_lines.append(f"{problem.row_labels[row]}→{problem.column_labels[column]} = {amount:g}")
    steps = [
        CalculationStep(label=f"Apply the {method_names[problem.method]} allocation rule", expression="; ".join(allocation_lines), explanation="Each allocation reduces the remaining supply and demand until all totals are satisfied.", verified=True, source=source),
        CalculationStep(label="Calculate transportation cost", expression=f"Total cost = {outputs['total_cost']:g}", explanation="Multiply each allocation by its source unit cost and add the products.", verified=True, source=source),
    ]
    givens = ["Supply: " + ", ".join(f"{label}={value:g}" for label, value in zip(problem.row_labels, problem.supply)), "Demand: " + ", ".join(f"{label}={value:g}" for label, value in zip(problem.column_labels, problem.demand))]
    return WorkedMethodBlock(type="worked_method", title=f"Verified {method_names[problem.method]} solution", question=problem.question, givens=givens, steps=steps, result=f"Initial feasible transportation cost = {outputs['total_cost']:g}.", source=source, verification_status="verified")
