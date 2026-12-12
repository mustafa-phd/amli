#!/usr/bin/env python3
"""Deterministic Arabic localization normalizer for data/mafatih_full.json."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_MAP = ROOT / "data" / "localization_map.json"

GUILLEMET_RE = re.compile(r"«[^»]+»")


def normalize_dataset(
    items: list[dict[str, Any]],
    mapping: dict[str, Any],
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    type_map: dict[str, str] = mapping.get("type_replacements", {})
    title_map: dict[str, dict[str, str]] = mapping.get("title_replacements", {})
    arabic_text_map: dict[str, list[dict[str, str]]] = mapping.get("arabic_text_replacements", {})

    stats = {
        "types_updated": 0,
        "titles_updated": 0,
        "arabic_text_updated": 0,
        "niyyah_updated": 0,
    }

    for item in items:
        item_id_str = str(item["id"])

        # 1. Deterministic type normalization (removes "(نماز)")
        old_type = item.get("type")
        if old_type in type_map:
            new_type = type_map[old_type]
            if new_type != old_type:
                item["type"] = new_type
                stats["types_updated"] += 1

        # 2. Curated title normalization (Persian words, open-taa, calques, honorifics)
        if item_id_str in title_map:
            entry = title_map[item_id_str]
            expected_from = entry["from"]
            target_to = entry["to"]
            current_title = item.get("title", "")
            if current_title == expected_from:
                item["title"] = target_to
                stats["titles_updated"] += 1
            elif current_title != target_to:
                raise ValueError(
                    f"Unexpected title for id={item_id_str}: got {current_title!r}, "
                    f"expected {expected_from!r} or already-normalized {target_to!r}"
                )

        # 3. Curated arabic_text normalization (replaces embedded Persian prose instructions)
        if item_id_str in arabic_text_map:
            text = item.get("arabic_text", "")
            changed = False
            for repl in arabic_text_map[item_id_str]:
                src = repl["from"]
                dst = repl["to"]
                if src in text:
                    text = text.replace(src, dst)
                    changed = True
                elif dst not in text:
                    raise ValueError(
                        f"Expected substring {src!r} (or replacement {dst!r}) not found in arabic_text for id={item_id_str}"
                    )
            if changed:
                item["arabic_text"] = text
                stats["arabic_text_updated"] += 1

        # 4. Regenerate guillemet-quoted title inside guide.niyyah from canonical title
        guide = item.get("guide")
        if isinstance(guide, dict) and isinstance(guide.get("niyyah"), str):
            niyyah = guide["niyyah"]
            canonical_quote = f"«{item['title']}»"
            new_niyyah, count = GUILLEMET_RE.subn(canonical_quote, niyyah, count=1)
            if count != 1:
                raise ValueError(f"Could not locate guillemet quote in guide.niyyah for id={item_id_str}: {niyyah!r}")
            if new_niyyah != niyyah:
                guide["niyyah"] = new_niyyah
                stats["niyyah_updated"] += 1

    return items, stats


def main() -> int:
    parser = argparse.ArgumentParser(description="Normalize Arabic localization in data/mafatih_full.json.")
    parser.add_argument("--input", type=Path, default=DEFAULT_DATA, help="Input mafatih_full.json path")
    parser.add_argument("--output", type=Path, default=None, help="Output path (defaults to in-place --input)")
    parser.add_argument("--map", type=Path, default=DEFAULT_MAP, help="Curated localization_map.json path")
    parser.add_argument("--check", action="store_true", help="Dry-run: exit non-zero if changes would be made")
    args = parser.parse_args()

    out_path = args.output or args.input
    original_text = args.input.read_text(encoding="utf-8")
    items = json.loads(original_text)
    mapping = json.loads(args.map.read_text(encoding="utf-8"))

    normalized, stats = normalize_dataset(items, mapping)
    rendered = json.dumps(normalized, ensure_ascii=False, indent=2) + "\n"

    total_changes = sum(stats.values())
    print(
        f"Localization normalization summary: "
        f"types={stats['types_updated']}, titles={stats['titles_updated']}, "
        f"arabic_text={stats['arabic_text_updated']}, niyyah={stats['niyyah_updated']}"
    )

    if args.check:
        return 0 if total_changes == 0 else 1

    out_path.write_text(rendered, encoding="utf-8")
    print(f"Wrote normalized dataset to {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
