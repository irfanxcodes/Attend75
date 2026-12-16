#!/usr/bin/env python3
"""Deterministically verify the NPV example used by the proof."""

from decimal import Decimal, getcontext
import json
from pathlib import Path

getcontext().prec = 28

cash_flows = [Decimal("200000"), Decimal("200000"), Decimal("300000"), Decimal("300000"), Decimal("350000")]
rate = Decimal("0.10")
initial = Decimal("1000000")
present_values = [cash / ((Decimal(1) + rate) ** year) for year, cash in enumerate(cash_flows, 1)]
total = sum(present_values)
npv = total - initial

source_values = {
    "present_values": [181818, 165289, 225395, 204904, 217802],
    "total_present_value": 995208,
    "npv": -5272,
}
verified_rounded = [int(value.quantize(Decimal("1"))) for value in present_values]

result = {
    "inputs": {
        "cash_flows": [int(v) for v in cash_flows],
        "discount_rate": str(rate),
        "initial_investment": int(initial),
    },
    "verified": {
        "present_values": [str(v) for v in present_values],
        "present_values_rounded": verified_rounded,
        "total_present_value": str(total),
        "npv": str(npv),
        "decision": "accept" if npv > 0 else "reject" if npv < 0 else "indifferent",
    },
    "source_printed": source_values,
    "differences": {
        "present_values": [source - verified for source, verified in zip(source_values["present_values"], verified_rounded)],
        "total_present_value": Decimal(source_values["total_present_value"]) - total,
        "npv": Decimal(source_values["npv"]) - npv,
    },
}
# Make Decimal values JSON-safe while retaining their precision.
result["differences"] = {key: [str(v) for v in value] if isinstance(value, list) else str(value) for key, value in result["differences"].items()}
out = Path(__file__).resolve().parents[1] / "outputs" / "npv-verification.json"
out.write_text(json.dumps(result, indent=2), encoding="utf-8")
print(json.dumps(result, indent=2))
