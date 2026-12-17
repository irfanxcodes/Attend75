from decimal import Decimal

from .numerical import (
    AssignmentProblem,
    LinearConstraint,
    LinearProgram2D,
    Mm1Problem,
    NpvProblem,
    NumericalVerifier,
    TransportationProblem,
)


def test_npv_matches_verified_source_example():
    result = NumericalVerifier.npv(NpvProblem(
        cash_flows=[Decimal("200000"), Decimal("200000"), Decimal("300000"), Decimal("300000"), Decimal("350000")],
        discount_rate=Decimal("0.10"), initial_investment=Decimal("1000000"),
    ))
    assert result.verified
    assert result.computed_outputs["decision"] == "reject"
    assert abs(Decimal(result.computed_outputs["npv"]) - Decimal("-5271.6220327722274310622102")) < Decimal("0.000001")


def test_lp_matches_qbm_graphical_example():
    result = NumericalVerifier.lp_2d(LinearProgram2D(
        objective=(40, 50), direction="max",
        constraints=[
            LinearConstraint(coefficients=(1, 2), relation="<=", rhs=40),
            LinearConstraint(coefficients=(4, 3), relation="<=", rhs=120),
        ],
    ))
    assert result.verified
    assert result.computed_outputs["optimal_point"] == (24.0, 8.0)
    assert result.computed_outputs["optimal_value"] == 1360.0


def test_assignment_matches_qbm_cost_matrix():
    result = NumericalVerifier.assignment(AssignmentProblem(costs=[[8, 9, 7], [4, 3, 5], [8, 5, 6]]))
    assert result.verified
    assert result.computed_outputs["assignment_zero_based"] == [2, 0, 1]
    assert result.computed_outputs["total_cost"] == 16


def test_mm1_matches_qbm_drive_up_example():
    result = NumericalVerifier.mm1(Mm1Problem(arrival_rate=25, service_rate=30, probability_n=2))
    assert result.verified
    assert abs(result.computed_outputs["utilization"] - 0.8333333333) < 1e-8
    assert abs(result.computed_outputs["Lq"] - 4.1666666667) < 1e-8
    assert abs(result.computed_outputs["Ls"] - 5) < 1e-8
    assert abs(result.computed_outputs["Wq_hours"] * 60 - 10) < 1e-8
    assert abs(result.computed_outputs["Ws_hours"] * 60 - 12) < 1e-8
    assert abs(result.computed_outputs["P2"] - 0.1157407407) < 1e-8


def test_transportation_heuristics_match_all_three_source_totals():
    problem = TransportationProblem(
        supply=[7, 9, 18], demand=[5, 8, 7, 14],
        costs=[[19, 30, 50, 10], [70, 30, 40, 60], [40, 8, 70, 20]],
    )
    northwest = NumericalVerifier.northwest_corner(problem)
    least_cost = NumericalVerifier.least_cost(problem)
    vogel = NumericalVerifier.vogel(problem)
    assert northwest.verified and northwest.computed_outputs["total_cost"] == 1015
    assert least_cost.verified and least_cost.computed_outputs["total_cost"] == 814
    assert vogel.verified and vogel.computed_outputs["total_cost"] == 779


def test_northwest_corner_matches_source_supply_and_demand():
    result = NumericalVerifier.northwest_corner(TransportationProblem(
        supply=[500, 600, 250], demand=[600, 400, 200, 150],
    ))
    assert result.verified
    assert result.computed_outputs["allocation"] == [
        [500, 0, 0, 0],
        [100, 400, 100, 0],
        [0, 0, 100, 150],
    ]
    assert result.computed_outputs["allocation_count"] == 6
    assert result.computed_outputs["required_basic_allocations"] == 6
