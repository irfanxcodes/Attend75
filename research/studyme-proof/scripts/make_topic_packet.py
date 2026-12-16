#!/usr/bin/env python3
"""Select cited pages from a chapter source file for explanation bake-offs."""

from __future__ import annotations

import argparse
import re
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--pages", nargs="+", type=int, required=True)
    parser.add_argument("--title", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--append", type=Path)
    args = parser.parse_args()

    text = args.source.read_text(encoding="utf-8")
    markers = list(re.finditer(r"(?m)^\[\[page:(\d+)\]\]\s*$", text))
    selected = []
    wanted = set(args.pages)
    for index, marker in enumerate(markers):
        page = int(marker.group(1))
        end = markers[index + 1].start() if index + 1 < len(markers) else len(text)
        if page in wanted:
            selected.append(text[marker.start():end].strip())
    packet = [
        f"TOPIC PACKET: {args.title}",
        "Only the cited source pages below may be used as factual material.",
        "",
        *selected,
    ]
    if args.append:
        packet.extend([
            "",
            "DETERMINISTIC VERIFICATION LEDGER:",
            args.append.read_text(encoding="utf-8"),
        ])
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text("\n".join(packet), encoding="utf-8")
    print(f"wrote {args.output} with {len(selected)} pages")


if __name__ == "__main__":
    main()
