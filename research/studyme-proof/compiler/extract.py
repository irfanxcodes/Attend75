"""Source-preserving PDF extraction with selective vision flags."""

from __future__ import annotations

import hashlib
import statistics
from pathlib import Path

import fitz

from .models import SourceDocument, SourcePage, SourceSpan

PARSER_VERSION = "source-ir-v2"


def _span_flags(flags: int) -> tuple[bool, bool]:
    return bool(flags & 16), bool(flags & 2)


def _image_area_ratio(page: fitz.Page) -> float:
    page_area = float(page.rect.width * page.rect.height) or 1.0
    area = 0.0
    for image in page.get_image_info(xrefs=True):
        bbox = image.get("bbox")
        if bbox:
            rect = fitz.Rect(bbox)
            area += max(0.0, rect.width * rect.height)
    return min(area / page_area, 1.0)


def extract_pdf(
    source_id: str,
    title_hint: str,
    path: Path,
    render_dir: Path,
    page_numbers: list[int] | None = None,
    render_scale: float = 1.35,
) -> SourceDocument:
    path = path.resolve()
    document = fitz.open(path)
    selected = page_numbers or list(range(1, len(document) + 1))
    render_dir.mkdir(parents=True, exist_ok=True)

    raw_pages: list[dict] = []
    all_font_sizes: list[float] = []
    for number in selected:
        page = document[number - 1]
        page_dict = page.get_text("dict", sort=True)
        spans: list[SourceSpan] = []
        lines: list[str] = []
        span_index = 0
        for block in page_dict.get("blocks", []):
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                line_parts = []
                for span in line.get("spans", []):
                    text = span.get("text", "")
                    if not text.strip():
                        continue
                    bold, italic = _span_flags(int(span.get("flags", 0)))
                    size = float(span.get("size", 0))
                    all_font_sizes.append(size)
                    spans.append(SourceSpan(
                        id=f"p{number}-s{span_index}",
                        text=text,
                        bbox=tuple(round(float(value), 2) for value in span.get("bbox", (0, 0, 0, 0))),
                        font=span.get("font", ""),
                        font_size=round(size, 2),
                        bold=bold,
                        italic=italic,
                    ))
                    span_index += 1
                    line_parts.append(text)
                if line_parts:
                    lines.append("".join(line_parts).strip())
        native_text = "\n".join(lines).strip()
        image_ratio = _image_area_ratio(page)
        image_count = len(page.get_image_info(xrefs=True))
        raw_pages.append({
            "number": number,
            "width": float(page.rect.width),
            "height": float(page.rect.height),
            "native_text": native_text,
            "spans": spans,
            "image_count": image_count,
            "image_ratio": image_ratio,
            "page": page,
        })

    median_size = statistics.median(size for size in all_font_sizes if size > 0) if all_font_sizes else 12.0
    pages: list[SourcePage] = []
    for raw in raw_pages:
        candidates: list[str] = []
        for span in raw["spans"]:
            text = " ".join(span.text.split())
            if not 3 <= len(text) <= 150:
                continue
            large = span.font_size >= max(median_size * 1.25, median_size + 1.5)
            all_caps = text.isupper() and any(char.isalpha() for char in text)
            if large or (span.bold and len(text) <= 100) or all_caps:
                if text.casefold() not in {item.casefold() for item in candidates}:
                    candidates.append(text)

        text_chars = len(raw["native_text"])
        no_text = text_chars == 0
        image_dominant = raw["image_ratio"] >= 0.32 and text_chars < 240
        suspicious_formula = any(symbol in raw["native_text"] for symbol in ("�", "௦", "", ""))
        required_vision = no_text or suspicious_formula
        vision_priority = "required" if required_vision else "helpful" if image_dominant else "none"
        needs_vision = required_vision
        warnings = []
        if no_text:
            warnings.append("no native text")
        if image_dominant:
            warnings.append(f"image-dominant page ({raw['image_ratio']:.0%})")
        if suspicious_formula:
            warnings.append("formula symbols may be corrupted")

        rendered = None
        if vision_priority != "none":
            image_path = render_dir / f"page-{raw['number']}.jpg"
            pixmap = raw["page"].get_pixmap(matrix=fitz.Matrix(render_scale, render_scale), alpha=False)
            pixmap.pil_save(image_path, format="JPEG", quality=82)
            rendered = str(image_path)

        pages.append(SourcePage(
            number=raw["number"],
            width=raw["width"],
            height=raw["height"],
            native_text=raw["native_text"],
            spans=raw["spans"],
            heading_candidates=candidates[:12],
            image_count=raw["image_count"],
            rendered_image=rendered,
            needs_vision=needs_vision,
            vision_priority=vision_priority,
            extraction_warnings=warnings,
        ))

    return SourceDocument(
        source_id=source_id,
        title_hint=title_hint,
        source_path=str(path),
        sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
        total_pages=len(document),
        pages=pages,
        parser_version=PARSER_VERSION,
    )


def source_prompt_text(document: SourceDocument) -> str:
    lines = [
        f"SOURCE_ID: {document.source_id}",
        f"TITLE_HINT: {document.title_hint}",
        "Use only the source below. [[page:N]] is the required citation format.",
        "",
    ]
    for page in document.pages:
        lines.append(f"[[page:{page.number}]]")
        if page.heading_candidates:
            lines.append("HEADING CANDIDATES: " + " | ".join(page.heading_candidates))
        if page.native_text:
            lines.append(page.native_text)
        if page.recovered_text:
            lines.append(f"[VISION RECOVERY: {page.recovery_model}; confidence={page.recovery_confidence}]")
            lines.append(page.recovered_text)
        if not page.effective_text:
            lines.append("[UNREADABLE PAGE]")
        if page.extraction_warnings:
            lines.append("EXTRACTION WARNING: " + "; ".join(page.extraction_warnings))
        lines.append("")
    return "\n".join(lines)
