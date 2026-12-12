#!/usr/bin/env python3
"""Validate when_tag taxonomy compliance and about-field illness boilerplate hygiene."""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_INDEX = ROOT / "data" / "mafatih_index.json"
DEFAULT_TAXONOMY = ROOT / "data" / "when_tag_taxonomy.json"

PERSIAN_CHARS_RE = re.compile(r"[پچژگکی]")
LATIN_CHARS_RE = re.compile(r"[A-Za-z]")


def validate_when_tags(
    items: list[dict[str, Any]],
    taxonomy: dict[str, Any],
    index_items: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    errors: list[dict[str, Any]] = []

    def add_error(category: str, item_id: Any, message: str) -> None:
        errors.append({"category": category, "id": item_id, "message": message})

    # 1. Validate taxonomy schema itself
    raw_tags = taxonomy.get("tags")
    if not isinstance(raw_tags, list) or not (12 <= len(raw_tags) <= 15):
        add_error(
            "invalid_taxonomy_size",
            None,
            f"Taxonomy must define 12 to 15 tags, got {len(raw_tags) if isinstance(raw_tags, list) else raw_tags!r}",
        )
        return errors, {"total": len(items) if isinstance(items, list) else 0}

    allowed_tags: set[str] = set()
    for entry in raw_tags:
        tag = entry.get("tag") if isinstance(entry, dict) else None
        if not isinstance(tag, str) or not tag.strip():
            add_error("invalid_taxonomy_tag", None, f"Taxonomy tag must be non-empty string, got {tag!r}")
            continue
        if PERSIAN_CHARS_RE.search(tag) or LATIN_CHARS_RE.search(tag):
            add_error("non_arabic_taxonomy_tag", None, f"Taxonomy tag contains non-Arabic characters: {tag!r}")
        if tag in allowed_tags:
            add_error("duplicate_taxonomy_tag", None, f"Duplicate taxonomy tag: {tag!r}")
        allowed_tags.add(tag)

    illness_tag = taxonomy.get("illness_tag", "عند المرض والحمى والألم")
    if illness_tag not in allowed_tags:
        add_error("missing_illness_tag", None, f"illness_tag {illness_tag!r} must be present in taxonomy")

    illness_patterns = taxonomy.get("illness_boilerplate_patterns", [])
    allow_empty = bool(taxonomy.get("allow_empty", True))
    max_tags = int(taxonomy.get("max_tags_per_entry", 3))
    if max_tags < 1 or max_tags > 3:
        add_error("invalid_max_tags", None, f"max_tags_per_entry must be between 1 and 3, got {max_tags}")

    if not isinstance(items, list) or len(items) == 0:
        add_error("dataset_invalid", None, "Dataset must be a non-empty JSON array")
        return errors, {"total": 0}

    tag_counts: Counter[str] = Counter()
    undated_tag_counts: Counter[str] = Counter()
    tagged_entries = 0
    empty_entries = 0
    multi_tag_entries = 0

    for it in items:
        item_id = it.get("id")
        raw_when_tags = it.get("when_tags")
        normalized_tags: list[str] = []

        if not isinstance(raw_when_tags, list):
            add_error(
                "invalid_when_tags_type",
                item_id,
                f"when_tags must be an array of 0..{max_tags} strings, got {type(raw_when_tags).__name__}",
            )
        else:
            if len(raw_when_tags) > max_tags:
                add_error(
                    "too_many_when_tags",
                    item_id,
                    f"when_tags has {len(raw_when_tags)} entries (maximum allowed is {max_tags})",
                )
            seen_in_item: set[str] = set()
            for idx_pos, raw_tag in enumerate(raw_when_tags):
                if not isinstance(raw_tag, str):
                    add_error(
                        "invalid_when_tag_type",
                        item_id,
                        f"when_tags[{idx_pos}] must be string, got {type(raw_tag).__name__}",
                    )
                    continue
                if raw_tag != raw_tag.strip():
                    add_error(
                        "whitespace_when_tag",
                        item_id,
                        f"when_tags[{idx_pos}] has leading/trailing whitespace: {raw_tag!r}",
                    )
                tag = raw_tag.strip()
                if not tag:
                    add_error(
                        "empty_when_tag_item",
                        item_id,
                        f"when_tags[{idx_pos}] cannot be empty string",
                    )
                    continue
                if tag in seen_in_item:
                    add_error(
                        "duplicate_when_tag",
                        item_id,
                        f"Duplicate tag {tag!r} in when_tags",
                    )
                    continue
                seen_in_item.add(tag)
                if tag not in allowed_tags:
                    add_error(
                        "unknown_when_tag",
                        item_id,
                        f"when_tags[{idx_pos}] {tag!r} is not in the approved taxonomy",
                    )
                if PERSIAN_CHARS_RE.search(tag) or LATIN_CHARS_RE.search(tag):
                    add_error(
                        "persian_when_tag",
                        item_id,
                        f"Non-Arabic character in when_tags[{idx_pos}]: {tag!r}",
                    )
                normalized_tags.append(tag)

            if not normalized_tags and not allow_empty:
                add_error("empty_when_tag_disallowed", item_id, "when_tags cannot be empty")

        # Enforce absence of legacy when_tag drift: must equal when_tags[0] || ""
        expected_legacy = normalized_tags[0] if normalized_tags else ""
        if "when_tag" not in it or it.get("when_tag") != expected_legacy:
            add_error(
                "legacy_when_tag_drift",
                item_id,
                f"Legacy when_tag {it.get('when_tag')!r} drifted from primary when_tags[0] {expected_legacy!r}",
            )

        if normalized_tags:
            tagged_entries += 1
            if len(normalized_tags) > 1:
                multi_tag_entries += 1
            for tag in normalized_tags:
                tag_counts[tag] += 1
                if it.get("temporal") == "بدون تاريخ أو وقت محدد":
                    undated_tag_counts[tag] += 1
        else:
            empty_entries += 1

        # Check about field for illness boilerplate on non-illness entries
        about = it.get("about")
        if isinstance(about, str):
            if PERSIAN_CHARS_RE.search(about):
                add_error("persian_about", item_id, "Persian character found in about")
            if illness_tag not in normalized_tags:
                for pat in illness_patterns:
                    if pat in about:
                        add_error(
                            "illness_boilerplate_in_about",
                            item_id,
                            f"Non-illness entry (when_tags={normalized_tags!r}) contains illness boilerplate {pat!r} in about",
                        )
                        break

        # Check execution_window.label_ar does not carry stale illness tag on non-illness entries
        ew = it.get("execution_window")
        if isinstance(ew, dict) and illness_tag not in normalized_tags:
            label_ar = ew.get("label_ar") or ""
            if illness_tag in label_ar:
                add_error(
                    "stale_illness_label_ar",
                    item_id,
                    f"Non-illness entry still has {illness_tag!r} in execution_window.label_ar",
                )

    # Optional split-index sync check
    if index_items is not None:
        if len(index_items) != len(items):
            add_error("index_sync", None, f"Index length {len(index_items)} != full length {len(items)}")
        else:
            for full_it, idx_it in zip(items, index_items):
                for field in ("when_tags", "when_tag", "about"):
                    if full_it.get(field) != idx_it.get(field):
                        add_error(
                            "index_sync",
                            full_it.get("id"),
                            f"Index field {field!r} out of sync: {idx_it.get(field)!r} != {full_it.get(field)!r}",
                        )

    summary = {
        "total": len(items),
        "taxonomy_size": len(allowed_tags),
        "max_tags_per_entry": max_tags,
        "tagged_count": tagged_entries,
        "empty_count": empty_entries,
        "multi_tag_count": multi_tag_entries,
        "illness_count": tag_counts.get(illness_tag, 0),
        "undated_illness_count": undated_tag_counts.get(illness_tag, 0),
        "tag_counts": dict(tag_counts.most_common()),
        "undated_tag_counts": dict(undated_tag_counts.most_common()),
    }
    return errors, summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate when_tag taxonomy and about boilerplate hygiene.")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--taxonomy", type=Path, default=DEFAULT_TAXONOMY, help="Path to when_tag_taxonomy.json")
    parser.add_argument("--check-split", action="store_true", help="Verify mafatih_index.json sync")
    parser.add_argument("--index", type=Path, default=DEFAULT_INDEX, help="Path to mafatih_index.json")
    parser.add_argument("--json", action="store_true", help="Output machine-readable JSON report")
    args = parser.parse_args()

    items = json.loads(args.data.read_text(encoding="utf-8"))
    taxonomy = json.loads(args.taxonomy.read_text(encoding="utf-8"))
    index_items = json.loads(args.index.read_text(encoding="utf-8")) if args.check_split else None

    errors, summary = validate_when_tags(items, taxonomy, index_items=index_items)

    if args.json:
        print(
            json.dumps(
                {
                    "ok": len(errors) == 0,
                    "error_count": len(errors),
                    "summary": summary,
                    "errors": errors,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    else:
        if not errors:
            print(
                f"OK: when_tag taxonomy validated across {summary['total']} entries "
                f"(taxonomy={summary['taxonomy_size']} tags | tagged={summary['tagged_count']}, "
                f"empty={summary['empty_count']} | illness={summary['illness_count']} "
                f"[undated={summary['undated_illness_count']}])"
            )
        else:
            print(f"FAIL: {len(errors)} when_tag validation error(s) found:")
            for err in errors[:50]:
                prefix = f"id={err['id']}" if err["id"] is not None else "global"
                print(f"  [{err['category']}] {prefix}: {err['message']}")
            if len(errors) > 50:
                print(f"  ... and {len(errors) - 50} more")

    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
