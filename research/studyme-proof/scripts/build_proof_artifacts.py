#!/usr/bin/env python3
"""Render selected proof outputs into static, review-only HTML artifacts."""

from __future__ import annotations

import html
import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "outputs"
ART = ROOT / "artifacts"


def e(value: Any) -> str:
    return html.escape(str(value))


def page_badges(pages: list[int]) -> str:
    return " ".join(f'<span class="page">p.{e(p)}</span>' for p in pages)


def shell(title: str, eyebrow: str, body: str, theme: str) -> str:
    return f"""<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(title)}</title><style>
*{{box-sizing:border-box}}:root{{--ink:#172334;--muted:#647184;--paper:#f8f4ea;--line:#d8e2ea;--orange:#ed8e58;--green:#74c69d;--red:#c44f38;--blue:#2b6cb0}}
html,body{{margin:0;min-height:100%;font-family:Inter,ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--ink)}}
body{{background:{'#15273a' if theme=='dark' else '#f8f5ed'};padding:20px 16px 70px}}
body.light{{background-color:#faf7ef;background-image:repeating-linear-gradient(transparent 0 31px,rgba(126,173,207,.24) 31px 32px)}}
.wrap{{max-width:680px;margin:auto}}.top{{display:flex;align-items:center;justify-content:space-between;margin-bottom:24px;color:{'#f8f4ea' if theme=='dark' else '#172334'}}}
.back{{width:40px;height:40px;border:1px solid currentColor;border-radius:50%;display:grid;place-items:center;opacity:.7}}.source{{font-size:11px;letter-spacing:.11em;text-transform:uppercase;opacity:.65}}
.hero{{color:{'#f8f4ea' if theme=='dark' else '#172334'};margin-bottom:22px}}.eyebrow{{font:600 10px ui-monospace,SFMono-Regular,monospace;letter-spacing:.15em;text-transform:uppercase;color:{'#f0a35f' if theme=='dark' else '#2b6cb0'};margin-bottom:7px}}
h1{{font-family:Georgia,serif;font-size:38px;line-height:1.02;margin:0 0 10px;letter-spacing:-.02em}}.lede{{font-size:14px;line-height:1.55;opacity:.72;margin:0;max-width:580px}}
.notice{{padding:12px 14px;border-radius:13px;background:{'rgba(248,244,234,.09)' if theme=='dark' else '#fff6d8'};color:{'#f8f4ea' if theme=='dark' else '#5b4614'};font-size:12px;line-height:1.45;margin:16px 0}}
.card{{background:var(--paper);border-radius:18px;margin:12px 0;padding:18px;box-shadow:0 18px 35px rgba(0,0,0,.16);position:relative;overflow:hidden}}body.light .card{{background:#fff;border:1.5px solid #172334;box-shadow:3px 3px 0 #172334}}
.rank{{width:31px;height:31px;border-radius:9px;background:var(--ink);color:var(--paper);display:grid;place-items:center;font-weight:800;flex:none}}.row{{display:flex;gap:13px;align-items:flex-start}}h2{{font-family:Georgia,serif;font-size:22px;line-height:1.15;margin:1px 0 5px}}h3{{font-size:13px;text-transform:uppercase;letter-spacing:.08em;margin:0 0 9px}}p{{line-height:1.55}}
.meta{{font-size:11px;color:var(--muted);margin-bottom:8px}}.reason{{font-size:13px;line-height:1.5;color:#3c495a;margin:4px 0}}.tag{{display:inline-block;margin:8px 5px 0 0;padding:4px 8px;border-radius:999px;background:#e7edf0;font-size:10px;text-transform:uppercase;letter-spacing:.07em}}.page{{font:600 9px ui-monospace,monospace;background:#edf1f2;padding:3px 6px;border-radius:6px;margin-right:3px;color:#4d5a68}}
.block{{margin:14px 0;padding:17px;background:rgba(255,255,255,.82);border:1px solid rgba(23,35,52,.13);border-radius:16px}}body.light .block{{background:rgba(255,255,255,.88)}}.block p{{font-size:14px;margin:0}}.block-title{{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}}.block-title strong{{font-family:Georgia,serif;font-size:19px}}
.grid2{{display:grid;grid-template-columns:1fr 1fr;gap:8px}}.mini{{padding:11px;border-radius:10px;background:#f2eee4;font-size:12px;line-height:1.45}}.mini strong{{display:block;margin-bottom:4px}}.item{{padding:11px 0;border-top:1px solid rgba(23,35,52,.1)}}.item:first-child{{border:0}}.item strong{{font-size:14px}}.item p{{font-size:12.5px;color:#4c5968;margin-top:4px}}
.warning{{border-left:4px solid var(--red);background:#fff0e9}}.verified{{border-left:4px solid var(--green)}}.formula{{font-family:Georgia,serif;font-size:20px;text-align:center;padding:17px;background:#eef3f5;border-radius:12px;margin:10px 0}}.steps{{counter-reset:step}}.step{{display:grid;grid-template-columns:29px 1fr;gap:11px;padding:12px 0;border-top:1px solid rgba(23,35,52,.1)}}.step:before{{counter-increment:step;content:counter(step);width:25px;height:25px;border-radius:50%;background:var(--ink);color:white;display:grid;place-items:center;font-size:11px;font-weight:700}}.calc{{font:600 12px ui-monospace,SFMono-Regular,monospace;color:#24435f;margin-top:5px;overflow-wrap:anywhere}}.why{{font-size:11px;color:var(--muted);margin-top:4px}}.decision{{display:flex;gap:7px;flex-wrap:wrap}}.decision span{{padding:9px 11px;border-radius:10px;background:#e7eee8;font-size:12px;font-weight:650}}.footer{{color:{'rgba(248,244,234,.55)' if theme=='dark' else '#687486'};font-size:10px;text-align:center;margin-top:26px}}
@media(max-width:480px){{h1{{font-size:34px}}.grid2{{grid-template-columns:1fr}}.card{{padding:16px}}}}
</style></head><body class="{theme}"><main class="wrap"><div class="top"><div class="back">‹</div><div class="source">Private proof · not production</div></div><section class="hero"><div class="eyebrow">{e(eyebrow)}</div><h1>{e(title)}</h1></section>{body}<div class="footer">Generated from cited source pages · model output remains subject to validation</div></main></body></html>"""


def render_map(data: dict) -> str:
    topics = sorted(data["topics"], key=lambda t: t["material_emphasis"]["rank"])
    cards = []
    for topic in topics:
        em = topic["material_emphasis"]
        reasons = "".join(f'<div class="reason">• {e(reason)}</div>' for reason in em.get("reasons", []))
        tags = "".join(f'<span class="tag">{e(tag.replace("_", " "))}</span>' for tag in topic.get("natural_structures", []))
        cards.append(f'''<article class="card"><div class="row"><div class="rank">{e(em["rank"])}</div><div><div class="meta">{page_badges(topic.get("source_pages", []))} · {e(em.get("level", ""))} attention</div><h2>{e(topic["title"])}</h2>{reasons}{tags}</div></div></article>''')
    return shell(
        data["chapter_title"],
        "Chapter map · ranked by material emphasis",
        '<div class="notice">This is a study-attention ranking based on the source’s depth and structure. It is not an exam-probability claim.</div>' + "".join(cards),
        "dark",
    )


def render_theory(data: dict) -> str:
    blocks = []
    for block in data["blocks"]:
        kind, payload = block["type"], block["data"]
        head = f'<div class="block-title"><strong>{e(block.get("title", ""))}</strong><span>{page_badges(block.get("source_pages", []))}</span></div>'
        if kind == "prose":
            content = f'<p>{e(payload["text"])}</p>'
        elif kind == "contrast":
            rows = []
            for row in payload["rows"]:
                cells = "".join(f'<div class="mini"><strong>{e(col)}</strong>{e(value)}</div>' for col, value in zip(payload["columns"], row["values"]))
                rows.append(f'<div class="item"><strong>{e(row["label"])}</strong><div class="grid2">{cells}</div></div>')
            content = "".join(rows)
        elif kind == "catalogue":
            content = "".join(f'<div class="item"><strong>{e(item["label"])}</strong><p>{e(item["explanation"])}</p></div>' for item in payload["items"])
        else:
            content = f'<pre>{e(json.dumps(payload, ensure_ascii=False, indent=2))}</pre>'
        blocks.append(f'<section class="block">{head}{content}</section>')
    body = f'<div class="notice">{e(data["central_idea"])}</div>' + "".join(blocks)
    return shell(data["topic_title"], "Theory topic · adaptive explanation", body, "light")


def render_numerical(data: dict) -> str:
    blocks = []
    warnings = [b for b in data["blocks"] if b["type"] == "source_warning"]
    ordered = warnings + [b for b in data["blocks"] if b["type"] != "source_warning"]
    for block in ordered:
        kind, payload = block["type"], block["data"]
        head = f'<div class="block-title"><strong>{e(block.get("title", ""))}</strong><span>{page_badges(block.get("source_pages", []))}</span></div>'
        cls = "block"
        if kind == "source_warning":
            cls += " warning"
            content = f'<p><b>Source:</b> {e(payload["source_says"])}</p><p><b>Verified:</b> {e(payload["verified_finding"])}</p><p><b>Why it matters:</b> {e(payload["impact"])}</p>'
        elif kind == "prose":
            content = f'<p>{e(payload["text"])}</p>'
        elif kind == "formula":
            symbols = "".join(f'<div class="item"><strong>{e(x["symbol"])}</strong><p>{e(x["meaning"])}</p></div>' for x in payload["symbols"])
            content = f'<div class="formula">{e(payload["expression"])}</div>{symbols}'
        elif kind == "worked_steps":
            steps = "".join(f'<div class="step"><div><strong>{e(step["label"])}</strong><div class="calc">{e(step["calculation"])}</div><div class="why">{e(step["why"])}</div></div></div>' for step in payload["steps"])
            content = f'<div class="steps">{steps}</div><div class="notice"><b>Result:</b> {e(payload["result"])}</div>'
        elif kind == "decision_rule":
            content = '<div class="decision">' + "".join(f'<span>{e(rule["condition"])} → {e(rule["action"])}</span>' for rule in payload["rules"]) + '</div>'
        elif kind == "source_visual":
            content = f'<p>{e(payload["description"])}</p><p><b>Why it helps:</b> {e(payload["learning_value"])}</p>'
        else:
            content = f'<pre>{e(json.dumps(payload, ensure_ascii=False, indent=2))}</pre>'
        blocks.append(f'<section class="{cls}">{head}{content}</section>')
    body = f'<div class="notice">{e(data["central_idea"])}</div>' + "".join(blocks)
    return shell(data["topic_title"], "Numerical method · source checked", body, "dark")


def result(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))["result"]


def main() -> None:
    ART.mkdir(parents=True, exist_ok=True)
    map_data = result(OUT / "maps" / "ob5--gemini-flash--run-2.json")
    theory = result(OUT / "explanations" / "topic-ob-group-decision--gemini-lite--run-1.json")
    numerical = result(OUT / "explanations" / "topic-fm-npv--gemini-flash--run-1.json")
    files = {
        "proof-map.html": render_map(map_data),
        "proof-theory.html": render_theory(theory),
        "proof-npv.html": render_numerical(numerical),
    }
    for name, content in files.items():
        (ART / name).write_text(content, encoding="utf-8")
        print(ART / name)


if __name__ == "__main__":
    main()
