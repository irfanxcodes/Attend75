"""Deterministic numerical verification plugins used by the compiler proof."""

from __future__ import annotations

import itertools
from decimal import Decimal, getcontext
from typing import Literal

import numpy as np
from pydantic import Field

from .models import StrictModel, VerificationResult

getcontext().prec = 28


class NpvProblem(StrictModel):
    cash_flows: list[Decimal]
    discount_rate: Decimal
    initial_investment: Decimal


class LinearConstraint(StrictModel):
    coefficients: tuple[float, float]
    relation: Literal["<=", ">="]
    rhs: float


class LinearProgram2D(StrictModel):
    objective: tuple[float, float]
    direction: Literal["max", "min"]
    constraints: list[LinearConstraint]


class AssignmentProblem(StrictModel):
    costs: list[list[float]]
    direction: Literal["min", "max"] = "min"

    @property
    def size(self) -> int:
        return len(self.costs)


class Mm1Problem(StrictModel):
    arrival_rate: float = Field(gt=0)
    service_rate: float = Field(gt=0)
    probability_n: int | None = Field(default=None, ge=0)


class TransportationProblem(StrictModel):
    supply: list[float]
    demand: list[float]
    costs: list[list[float]] | None = None


class NumericalVerifier:
    @staticmethod
    def npv(problem: NpvProblem) -> VerificationResult:
        one = Decimal(1)
        pvs = [cash / ((one + problem.discount_rate) ** year) for year, cash in enumerate(problem.cash_flows, 1)]
        total = sum(pvs)
        npv = total - problem.initial_investment
        return VerificationResult(
            plugin="npv", supported=True, verified=True,
            normalized_inputs=problem.model_dump(mode="json"),
            computed_outputs={
                "present_values": [str(value) for value in pvs],
                "total_present_value": str(total),
                "npv": str(npv),
                "decision": "accept" if npv > 0 else "reject" if npv < 0 else "indifferent",
            },
        )

    @staticmethod
    def lp_2d(problem: LinearProgram2D, tolerance: float = 1e-8) -> VerificationResult:
        boundaries = [(np.array(c.coefficients, dtype=float), c.rhs) for c in problem.constraints]
        boundaries += [(np.array([1.0, 0.0]), 0.0), (np.array([0.0, 1.0]), 0.0)]
        candidates: list[tuple[float, float]] = [(0.0, 0.0)]
        for (a1, b1), (a2, b2) in itertools.combinations(boundaries, 2):
            matrix = np.vstack([a1, a2])
            if abs(np.linalg.det(matrix)) <= tolerance:
                continue
            point = np.linalg.solve(matrix, np.array([b1, b2], dtype=float))
            candidates.append((float(point[0]), float(point[1])))

        def feasible(point: tuple[float, float]) -> bool:
            if point[0] < -tolerance or point[1] < -tolerance:
                return False
            for constraint in problem.constraints:
                value = constraint.coefficients[0] * point[0] + constraint.coefficients[1] * point[1]
                if constraint.relation == "<=" and value > constraint.rhs + tolerance:
                    return False
                if constraint.relation == ">=" and value < constraint.rhs - tolerance:
                    return False
            return True

        feasible_points = sorted({(round(x, 10), round(y, 10)) for x, y in candidates if feasible((x, y))})
        if not feasible_points:
            return VerificationResult(plugin="lp", supported=True, verified=False, error="no feasible corner points")
        scored = [(point, problem.objective[0] * point[0] + problem.objective[1] * point[1]) for point in feasible_points]
        best = max(scored, key=lambda item: item[1]) if problem.direction == "max" else min(scored, key=lambda item: item[1])
        return VerificationResult(
            plugin="lp", supported=True, verified=True,
            normalized_inputs=problem.model_dump(mode="json"),
            computed_outputs={"corner_points": feasible_points, "optimal_point": best[0], "optimal_value": best[1]},
        )

    @staticmethod
    def assignment(problem: AssignmentProblem) -> VerificationResult:
        n = problem.size
        if n == 0 or any(len(row) != n for row in problem.costs):
            return VerificationResult(plugin="assignment", supported=True, verified=False, error="cost matrix must be square")
        if n > 9:
            return VerificationResult(plugin="assignment", supported=False, verified=False, error="proof brute-force plugin supports at most 9 assignments")
        scored = []
        for permutation in itertools.permutations(range(n)):
            total = sum(problem.costs[row][column] for row, column in enumerate(permutation))
            scored.append((permutation, total))
        best = min(scored, key=lambda item: item[1]) if problem.direction == "min" else max(scored, key=lambda item: item[1])
        return VerificationResult(
            plugin="assignment", supported=True, verified=True,
            normalized_inputs=problem.model_dump(mode="json"),
            computed_outputs={"assignment_zero_based": list(best[0]), "total_cost": best[1]},
        )

    @staticmethod
    def mm1(problem: Mm1Problem) -> VerificationResult:
        arrival, service = problem.arrival_rate, problem.service_rate
        if arrival >= service:
            return VerificationResult(plugin="queue_mm1", supported=True, verified=False, error="unstable queue: arrival rate must be lower than service rate")
        rho = arrival / service
        lq = arrival * arrival / (service * (service - arrival))
        ls = arrival / (service - arrival)
        wq = lq / arrival
        ws = ls / arrival
        outputs = {"utilization": rho, "Lq": lq, "Ls": ls, "Wq_hours": wq, "Ws_hours": ws, "P0": 1 - rho}
        if problem.probability_n is not None:
            outputs[f"P{problem.probability_n}"] = (1 - rho) * (rho ** problem.probability_n)
        return VerificationResult(
            plugin="queue_mm1", supported=True, verified=True,
            normalized_inputs=problem.model_dump(mode="json"), computed_outputs=outputs,
        )

    @staticmethod
    def least_cost(problem: TransportationProblem) -> VerificationResult:
        if problem.costs is None:
            return VerificationResult(plugin="transportation_lcm", supported=True, verified=False, error="cost matrix is required")
        if abs(sum(problem.supply) - sum(problem.demand)) > 1e-8:
            return VerificationResult(plugin="transportation_lcm", supported=True, verified=False, error="unbalanced supply and demand")
        rows, columns = len(problem.supply), len(problem.demand)
        if len(problem.costs) != rows or any(len(row) != columns for row in problem.costs):
            return VerificationResult(plugin="transportation_lcm", supported=True, verified=False, error="cost matrix shape mismatch")
        supply, demand = list(map(float, problem.supply)), list(map(float, problem.demand))
        allocation = [[0.0 for _ in range(columns)] for _ in range(rows)]
        active_rows, active_columns = set(range(rows)), set(range(columns))
        while active_rows and active_columns:
            candidates = []
            for row in active_rows:
                for column in active_columns:
                    possible = min(supply[row], demand[column])
                    candidates.append((float(problem.costs[row][column]), -possible, row, column))
            _, _, row, column = min(candidates)
            amount = min(supply[row], demand[column])
            allocation[row][column] += amount
            supply[row] -= amount
            demand[column] -= amount
            if abs(supply[row]) < 1e-8:
                active_rows.discard(row)
            if abs(demand[column]) < 1e-8:
                active_columns.discard(column)
        total = sum(allocation[i][j] * problem.costs[i][j] for i in range(rows) for j in range(columns))
        return VerificationResult(
            plugin="transportation_lcm", supported=True, verified=True,
            normalized_inputs=problem.model_dump(mode="json"),
            computed_outputs={"allocation": allocation, "total_cost": total},
        )

    @staticmethod
    def vogel(problem: TransportationProblem) -> VerificationResult:
        if problem.costs is None:
            return VerificationResult(plugin="transportation_vam", supported=True, verified=False, error="cost matrix is required")
        if abs(sum(problem.supply) - sum(problem.demand)) > 1e-8:
            return VerificationResult(plugin="transportation_vam", supported=True, verified=False, error="unbalanced supply and demand")
        rows, columns = len(problem.supply), len(problem.demand)
        if len(problem.costs) != rows or any(len(row) != columns for row in problem.costs):
            return VerificationResult(plugin="transportation_vam", supported=True, verified=False, error="cost matrix shape mismatch")
        supply, demand = list(map(float, problem.supply)), list(map(float, problem.demand))
        allocation = [[0.0 for _ in range(columns)] for _ in range(rows)]
        active_rows, active_columns = set(range(rows)), set(range(columns))

        def penalty(costs: list[float]) -> float:
            ordered = sorted(costs)
            return ordered[0] if len(ordered) == 1 else ordered[1] - ordered[0]

        while active_rows and active_columns:
            options = []
            for row in active_rows:
                row_costs = [float(problem.costs[row][column]) for column in active_columns]
                minimum = min(row_costs)
                possible = max(min(supply[row], demand[column]) for column in active_columns if problem.costs[row][column] == minimum)
                options.append((penalty(row_costs), -minimum, possible, "row", row))
            for column in active_columns:
                column_costs = [float(problem.costs[row][column]) for row in active_rows]
                minimum = min(column_costs)
                possible = max(min(supply[row], demand[column]) for row in active_rows if problem.costs[row][column] == minimum)
                options.append((penalty(column_costs), -minimum, possible, "column", column))
            _, _, _, axis, index = max(options)
            if axis == "row":
                cells = [(float(problem.costs[index][column]), -min(supply[index], demand[column]), index, column) for column in active_columns]
            else:
                cells = [(float(problem.costs[row][index]), -min(supply[row], demand[index]), row, index) for row in active_rows]
            _, _, row, column = min(cells)
            amount = min(supply[row], demand[column])
            allocation[row][column] += amount
            supply[row] -= amount
            demand[column] -= amount
            if abs(supply[row]) < 1e-8:
                active_rows.discard(row)
            if abs(demand[column]) < 1e-8:
                active_columns.discard(column)
        total = sum(allocation[i][j] * problem.costs[i][j] for i in range(rows) for j in range(columns))
        return VerificationResult(
            plugin="transportation_vam", supported=True, verified=True,
            normalized_inputs=problem.model_dump(mode="json"),
            computed_outputs={"allocation": allocation, "total_cost": total},
        )

    @staticmethod
    def northwest_corner(problem: TransportationProblem) -> VerificationResult:
        if abs(sum(problem.supply) - sum(problem.demand)) > 1e-8:
            return VerificationResult(plugin="transportation", supported=True, verified=False, error="unbalanced supply and demand")
        supply = list(map(float, problem.supply))
        demand = list(map(float, problem.demand))
        allocation = [[0.0 for _ in demand] for _ in supply]
        row = column = 0
        while row < len(supply) and column < len(demand):
            amount = min(supply[row], demand[column])
            allocation[row][column] = amount
            supply[row] -= amount
            demand[column] -= amount
            if abs(supply[row]) < 1e-8:
                row += 1
            if column < len(demand) and abs(demand[column]) < 1e-8:
                column += 1
        outputs: dict[str, object] = {
            "allocation": allocation,
            "allocation_count": sum(1 for values in allocation for value in values if value > 0),
            "required_basic_allocations": len(problem.supply) + len(problem.demand) - 1,
        }
        if problem.costs:
            if len(problem.costs) != len(allocation) or any(len(cost_row) != len(allocation[0]) for cost_row in problem.costs):
                return VerificationResult(plugin="transportation", supported=True, verified=False, error="cost matrix shape mismatch")
            outputs["total_cost"] = sum(allocation[i][j] * problem.costs[i][j] for i in range(len(allocation)) for j in range(len(allocation[0])))
        return VerificationResult(
            plugin="transportation", supported=True, verified=True,
            normalized_inputs=problem.model_dump(mode="json"), computed_outputs=outputs,
        )
