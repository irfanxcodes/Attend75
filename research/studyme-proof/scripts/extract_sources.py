#!/usr/bin/env python3
"""Build a source-faithful intermediate representation for the StudyMe proof.

The proof deliberately keeps the original Unicode, page order, font metadata and
coordinates. It does not use the production parser, which currently strips
non-ASCII characters and discards tables/layout.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import statistics
from pathlib import Path
from typing import Any

import fitz

REPO_ROOT = Path(__file__).resolve().parents[3]
PROOF_ROOT = Path(__file__).resolve().parents[1]

SOURCES = {
    "ob5": {
        "path": REPO_ROOT / "frontend/public/pdfs/ob/ob5.pdf",
        "pages": None,
        "label": "Group Theory and Process",
    },
    "fm_npv": {
        "path": REPO_ROOT / "frontend/public/pdfs/fm.pdf",
        "pages": list(range(589, 603)),  # investment criteria through NPV limitations
        "label": "Investment Criteria and Net Present Value",
    },
}


def _round_box(box: Any) -> list[float]:
    return [round(float(value), 2) for value in box]


def _flags(span: dict[str, Any]) -> list[str]:
    value = int(span.get("flags", 0))
    names = []
    if value & 2:
        names.append("italic")
    if value & 16:
        names.append("bold")
    if value & 4:
        names.append("serif")
    if value & 8:
        names.append("monospace")
    return names


def _text_blocks(page: fitz.Page) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    page_dict = page.get_text("dict", sort=True)
    blocks: list[dict[str, Any]] = []
    spans_flat: list[dict[str, Any]] = []

    for block_index, block in enumerate(page_dict.get("blocks", [])):
        if block.get("type") != 0:
            continue
        lines_out = []
        for line_index, line in enumerate(block.get("lines", [])):
            spans_out = []
            for span_index, span in enumerate(line.get("spans", [])):
                text = span.get("text", "")
                if not text.strip():
                    continue
                item = {
                    "id": f"b{block_index}-l{line_index}-s{span_index}",
                    "text": text,
                    "bbox": _round_box(span.get("bbox", (0, 0, 0, 0))),
                    "font": span.get("font", ""),
                    "size": round(float(span.get("size", 0)), 2),
                    "style": _flags(span),
                    "color": int(span.get("color", 0)),
                }
                spans_out.append(item)
                spans_flat.append(item)
            if spans_out:
                lines_out.append({
                    "bbox": _round_box(line.get("bbox", (0, 0, 0, 0))),
                    "text": "".join(s["text"] for s in spans_out).strip(),
                    "spans": spans_out,
                })
        if lines_out:
            blocks.append({
                "id": f"block-{block_index}",
                "bbox": _round_box(block.get("bbox", (0, 0, 0, 0))),
                "text": "\n".join(line["text"] for line in lines_out),
                "lines": lines_out,
            })
    return blocks, spans_flat


def _heading_candidates(spans: list[dict[str, Any]], median_size: float) -> list[dict[str, Any]]:
    candidates = []
    seen = set()
    for span in spans:
        text = " ".join(span["text"].split())
        if len(text) < 3 or len(text) > 180:
            continue
        large = span["size"] >= max(median_size * 1.22, median_size + 1.5)
        bold = "bold" in span["style"]
        all_caps = text.isupper() and any(ch.isalpha() for ch in text)
        if not (large or (bold and len(text) <= 100) or all_caps):
            continue
        key = text.casefold()
        if key in seen:
            continue
        seen.add(key)
        candidates.append({
            "text": text,
            "size": span["size"],
            "style": span["style"],
            "bbox": span["bbox"],
            "signals": [name for name, yes in (("large", large), ("bold", bold), ("all_caps", all_caps)) if yes],
        })
    return candidates


def extract_source(source_id: str, render_scale: float = 1.5) -> dict[str, Any]:
    config = SOURCES[source_id]
    path: Path = config["path"]
    raw_bytes = path.read_bytes()
    doc = fitz.open(path)
    selected = config["pages"] or list(range(1, len(doc) + 1))
    pages_dir = PROOF_ROOT / "artifacts" / f"{source_id}-pages"
    pages_dir.mkdir(parents=True, exist_ok=True)

    pages = []
    all_sizes = []
    for source_page in selected:
        page = doc[source_page - 1]
        blocks, spans = _text_blocks(page)
        all_sizes.extend(s["size"] for s in spans if s["size"] > 0)
        images = page.get_images(full=True)
        pix = page.get_pixmap(matrix=fitz.Matrix(render_scale, render_scale), alpha=False)
        image_path = pages_dir / f"page-{source_page}.png"
        pix.save(image_path)
        plain_text = "\n".join(block["text"] for block in blocks).strip()
        pages.append({
            "page": source_page,
            "width": round(float(page.rect.width), 2),
            "height": round(float(page.rect.height), 2),
            "native_text_chars": len(plain_text),
            "native_text": plain_text,
            "blocks": blocks,
            "spans": spans,
            "embedded_image_count": len(images),
            "rendered_image": str(image_path.relative_to(PROOF_ROOT)),
        })

    median_size = statistics.median(all_sizes) if all_sizes else 12.0
    for page in pages:
        page["heading_candidates"] = _heading_candidates(page.pop("spans"), median_size)
        # Zero native text is a hard OCR/vision signal. A short title-only slide is
        # valid source material and should not be treated as an extraction failure.
        page["needs_ocr"] = page["native_text_chars"] == 0

    result = {
        "source_id": source_id,
        "label": config["label"],
        "source_path": str(path.relative_to(REPO_ROOT)),
        "sha256": hashlib.sha256(raw_bytes).hexdigest(),
        "document_pages": len(doc),
        "selected_pages": selected,
        "median_font_size": round(median_size, 2),
        "pages": pages,
    }
    return result


def write_prompt_text(source: dict[str, Any], target: Path) -> None:
    lines = [
        f"SOURCE: {source['label']}",
        f"SOURCE_ID: {source['source_id']}",
        "Every statement below is source material. [[page:N]] is a stable citation ID.",
        "",
    ]
    for page in source["pages"]:
        lines.append(f"[[page:{page['page']}]]")
        headings = "; ".join(h["text"] for h in page["heading_candidates"][:8])
        if headings:
            lines.append(f"HEADING CANDIDATES: {headings}")
        if page["native_text"]:
            lines.append(page["native_text"])
        else:
            lines.append("[NO NATIVE TEXT: page image requires OCR or vision extraction]")
        lines.append("")
    target.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("sources", nargs="*", choices=sorted(SOURCES))
    parser.add_argument("--render-scale", type=float, default=1.5)
    args = parser.parse_args()
    source_ids = args.sources or list(SOURCES)

    outputs = PROOF_ROOT / "outputs"
    outputs.mkdir(parents=True, exist_ok=True)
    for source_id in source_ids:
        source = extract_source(source_id, args.render_scale)
        json_path = outputs / f"{source_id}-source-ir.json"
        json_path.write_text(json.dumps(source, ensure_ascii=False, indent=2), encoding="utf-8")
        write_prompt_text(source, outputs / f"{source_id}-source.txt")
        missing = [p["page"] for p in source["pages"] if p["needs_ocr"]]
        print(f"{source_id}: {len(source['pages'])} pages; OCR needed: {missing or 'none'}")


if __name__ == "__main__":
    main()
