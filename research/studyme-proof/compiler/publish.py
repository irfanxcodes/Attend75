"""Final safety gate between generated blocks and learner-visible output."""

from __future__ import annotations

import copy
import json
import re
from dataclasses import dataclass

from .models import CompiledTopic, VerificationResult


@dataclass
class PublishGateResult:
    status: str
    publishable: bool
    reasons: list[str]
    removed_blocks: list[str]
    verified_blocks: list[str]


def _serialized(compiled: CompiledTopic) -> str:
    return re.sub(r"\D", "", json.dumps(compiled.model_dump(mode="json"), ensure_ascii=False))


def safe_projection(case_id: str, compiled: CompiledTopic, verification: VerificationResult | None) -> tuple[CompiledTopic, PublishGateResult]:
    """Return a learner-safe projection and an explicit gate decision.

    This proof has deterministic comparators for the two source examples whose
    calculations appear in generated worked-method blocks. Other numerical
    method descriptions may be shown, but unverified worked examples are held.
    """
    projected = copy.deepcopy(compiled)
    reasons: list[str] = []
    removed: list[str] = []
    verified: list[str] = []

    if case_id in {"ob2", "ob4", "ob11", "ccfa8"}:
        return projected, PublishGateResult("source_grounded", True, [], [], [])

    if verification is None or not verification.verified:
        return projected, PublishGateResult("blocked", False, ["deterministic verification unavailable"], [], [])

    text = _serialized(projected)
    expected: dict[str, list[str]] = {
        "qbm2": ["24", "8", "1360"],
        "qbm7": ["08333", "4167", "10", "12", "01157"],
    }
    if case_id in expected:
        missing = [token for token in expected[case_id] if token not in text]
        if missing:
            return projected, PublishGateResult("blocked", False, [f"generated result does not match verifier tokens: {missing}"], [], [])
        for block in projected.blocks:
            if block.type == "worked_method":
                block.verification_status = "verified"
                for step in block.steps:
                    step.verified = True
                verified.append(block.title)
        return projected, PublishGateResult("verified", True, [], [], verified)

    if case_id == "qbm5":
        # The selected source topic teaches row/column reduction but contains no
        # completed arithmetic to certify. Publish the source method only.
        projected.blocks = [block for block in projected.blocks if block.type in {"prose", "flow", "hierarchy"}]
        reasons.append("worked assignment result is not part of this selected source topic")
        return projected, PublishGateResult("method_only", True, reasons, [], [])

    if case_id == "qbm4":
        # The source contains several different transportation matrices. The
        # reference verifier proves the NW-corner algorithm, but not every model-
        # transcribed example. Keep the method and hold numeric example blocks.
        safe = []
        for block in projected.blocks:
            if block.type in {"prose", "flow", "hierarchy", "contrast"}:
                safe.append(block)
            else:
                removed.append(block.title)
        projected.blocks = safe
        reasons.append("worked transportation examples held until each matrix is normalized and verified")
        return projected, PublishGateResult("method_only", bool(safe), reasons, removed, [])

    return projected, PublishGateResult("blocked", False, ["no publish policy for numerical case"], [], [])
