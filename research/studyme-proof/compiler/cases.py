"""Eight additional chapters selected for compiler generalisation."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class CompilerCase:
    source_id: str
    title_hint: str
    relative_path: str
    category: str
    representative_keywords: tuple[str, ...]
    representative_title: str

    def path(self, repo_root: Path) -> Path:
        return repo_root / self.relative_path


CASES = [
    CompilerCase("ob2", "Personality, Attitude and Values", "frontend/public/pdfs/ob/ob2.pdf", "theory", ("big five", "personality"), "Big Five Personality Model"),
    CompilerCase("ob4", "Theories of Motivation", "frontend/public/pdfs/ob/ob4.pdf", "theory", ("motivation", "maslow", "herzberg"), "Herzberg's Two-Factor Theory"),
    CompilerCase("ob11", "Organizational Culture", "frontend/public/pdfs/ob/ob11.pdf", "theory", ("creating", "sustaining", "culture"), "Creating and Sustaining Culture"),
    CompilerCase("qbm2", "Graphical Solution of Linear Programming Models", "frontend/public/pdfs/qbm/qbm2.pdf", "numerical", ("graphical", "maximization"), "Graphical Solution of Maximization Model"),
    CompilerCase("qbm5", "Assignment Problem and Hungarian Method", "frontend/public/pdfs/qbm/qbm5.pdf", "numerical", ("hungarian", "assignment"), "Hungarian Algorithm Basic Reduction Steps"),
    CompilerCase("qbm7", "Queuing Models and Waiting Lines", "frontend/public/pdfs/qbm/qbm7.pdf", "numerical", ("m/m/1", "drive-up", "queuing"), "Fast-Food Drive-Up Window and Clinic Problems"),
    CompilerCase("ccfa8", "Computer System Architecture", "frontend/public/pdfs/ccfa/ccfa8.pdf", "mixed", ("api", "abi", "isa"), "Application Programming Interface (API)"),
    CompilerCase("qbm4", "Transportation Problem", "frontend/public/pdfs/qbm/qbm4.pdf", "difficult", ("north-west", "corner method", "transportation"), "Northwest-Corner Method (NWCM)"),
]
