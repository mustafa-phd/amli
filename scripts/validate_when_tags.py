#!/usr/bin/env python3
"""Validate removal of heuristic when_tag fields, canonical chapter shelves, and about-field hygiene."""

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

PERSIAN_CHAR_RE = re.compile(r"[پچژگکی]|نماز")
ILLNESS_CHAPTER = "أدعية وعوذات الآلام والأسقام وعلل الأعضاء والحمى وغيرها"
ILLNESS_SHELF = "أدعية الآلام والأسقام"

ILLNESS_BOILERPLATE_PATTERNS = (
    "عند المرض والحمى والألم",
    "يُقرأ عند المرض",
    "للشفاء من المرض والألم",
    "طلب الشفاء من المرض والحمى",
)

CANONICAL_SHELF_ORDER = (
    "الزيارات",
    "أدعية الآلام والأسقام",
    "الأحراز والعوذات",
    "أدعية الحوائج والفرج",
    "الصلوات المستحبة",
    "المناجاة",
    "خواص السور والآيات",
    "الصلوات على المعصومين",
    "آداب وأدعية الموت",
    "الأدعية المأثورة",
)


def derive_canonical_shelf(item: dict[str, Any]) -> str:
    """Mirror getCanonicalShelf(it) in index.html using only canonical book, main, and type."""
    book = str(item.get("book") or "").strip()
    main = str(item.get("main") or "").strip()
    typ = str(item.get("type") or "").strip()

    if main == ILLNESS_CHAPTER:
        return ILLNESS_SHELF
    if main == "في بعض آداب وأدعية الموت":
        return "آداب وأدعية الموت"
    if typ == "مناجاة" or "المناجاة" in main or "مناجاة" in main:
        return "المناجاة"
    if (
        typ == "صلوات على المعصومين"
        or main == "المقام الثالث: الصلوات على الحجج الطاهرة عليهم السلام"
    ):
        return "الصلوات على المعصومين"
    if (
        book == "الباب الثالث: الزيارات"
        or book == "الخاتمة ١: زيارة الأنبياء والمؤمنين"
        or typ == "زيارات وإذن دخول ووداع"
    ):
        return "الزيارات"
    if (
        main == "الصلوات المستحبة التي لم تُذكر في مفاتيح الجنان"
        or typ == "صلوات ركعتية"
    ):
        return "الصلوات المستحبة"
    if (
        typ == "أحراز وعوذات"
        or main in (
            "بعض الأحراز والأدعية الموجزة",
            "الفصل التاسع: في بعض الأحراز والعوذات",
            "بعض الأدعية الموجزة والعوذات المختصرة",
        )
    ):
        return "الأحراز والعوذات"
    if (
        main in (
            "ذكر خواص بعض السور والآيات وبعض الأدعية والمتفرقات",
            "فضائل بعض السور",
            "سور العنكبوت والروم والدخان وحديث الكساء",
            "آيات الاسم الأعظم",
        )
        or typ in ("سور وآيات ومرويات ومقدمات", "فضائل وثواب وخواص")
    ):
        return "خواص السور والآيات"
    if main in (
        "الفصل العاشر: أدعية لحوائج الدنيا والآخرة",
        "الفصل السابع: أدعية للهم والغم والخوف وغيرها",
        "الفصل الثالث: أدعية عند الخروج من المنزل",
        "الفصل الخامس: أدعية للرزق",
        "الفصل الثامن: أدعية للعلل والأمراض",
        "الفصل السادس: الدعاء لقضاء الدين",
        "أدعية الوسائل إلى المسائل",
    ):
        return "أدعية الحوائج والفرج"
    return "الأدعية المأثورة"


def validate_canonical_facets(
    items: list[dict[str, Any]],
    index_items: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    errors: list[dict[str, Any]] = []

    def add_error(category: str, item_id: Any, message: str) -> None:
        errors.append({"category": category, "id": item_id, "message": message})

    undated_shelves: Counter[str] = Counter()
    undated_count = 0
    illness_shelf_count = 0

    for it in items:
        item_id = it.get("id")

        if "when_tag" in it:
            add_error("forbidden_when_tag", item_id, "Deprecated heuristic field 'when_tag' must be removed")
        if "when_tags" in it:
            add_error("forbidden_when_tags", item_id, "Deprecated heuristic field 'when_tags' must be removed")

        main = str(it.get("main") or "").strip()
        typ = str(it.get("type") or "").strip()
        if main == "آيات الاسم الأعظم" and typ == "أدعية":
            add_error(
                "misrouted_supplication_chapter",
                item_id,
                "Supplication (type='أدعية') must not carry chapter heading main='آيات الاسم الأعظم'",
            )

        about = str(it.get("about") or "")
        if main != ILLNESS_CHAPTER and main != "الفصل الثامن: أدعية للعلل والأمراض":
            for pat in ILLNESS_BOILERPLATE_PATTERNS:
                if pat in about:
                    add_error(
                        "illness_about_boilerplate",
                        item_id,
                        f"Non-illness entry (main={main!r}) contains illness boilerplate {pat!r} in about",
                    )

        is_publishable = it.get("entry_kind", "practice") == "practice"
        is_undated = it.get("temporal") == "بدون تاريخ أو وقت محدد"
        if is_publishable and is_undated:
            undated_count += 1
            shelf = derive_canonical_shelf(it)
            if not shelf:
                add_error("empty_canonical_shelf", item_id, "Undated entry mapped to empty shelf")
            else:
                if PERSIAN_CHAR_RE.search(shelf):
                    add_error("persian_shelf_label", item_id, f"Non-Arabic character in shelf {shelf!r}")
                undated_shelves[shelf] += 1
                if shelf == ILLNESS_SHELF:
                    illness_shelf_count += 1
                    if main != ILLNESS_CHAPTER:
                        add_error(
                            "illness_shelf_pollution",
                            item_id,
                            f"Non-illness chapter entry (main={main!r}) mapped to illness shelf",
                        )

    if not (8 <= len(undated_shelves) <= 10):
        add_error(
            "shelf_count_out_of_range",
            None,
            f"Expected 8..10 canonical shelves for undated entries, got {len(undated_shelves)}",
        )

    if index_items is not None:
        full_by_id = {it.get("id"): it for it in items}
        idx_by_id = {it.get("id"): it for it in index_items}
        if set(full_by_id.keys()) != set(idx_by_id.keys()):
            add_error("split_id_mismatch", None, "mafatih_full.json and mafatih_index.json ID sets differ")
        for item_id, full_it in full_by_id.items():
            idx_it = idx_by_id.get(item_id)
            if idx_it is None:
                continue
            if "when_tag" in idx_it or "when_tags" in idx_it:
                add_error("split_forbidden_when_tag", item_id, "mafatih_index.json retains when_tag/when_tags")
            for field in ("title", "book", "main", "type", "about"):
                if idx_it.get(field) != full_it.get(field):
                    add_error(
                        "split_field_mismatch",
                        item_id,
                        f"mafatih_index.json field '{field}' does not match mafatih_full.json",
                    )

    summary = {
        "total": len(items),
        "undated_publishable": undated_count,
        "shelf_count": len(undated_shelves),
        "illness_shelf_count": illness_shelf_count,
        "shelf_distribution": dict(undated_shelves),
    }
    return errors, summary


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Validate removal of when_tag fields and canonical chapter shelf coverage."
    )
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--index", type=Path, default=DEFAULT_INDEX, help="Path to mafatih_index.json")
    parser.add_argument("--check-split", action="store_true", help="Also verify parity with mafatih_index.json")
    parser.add_argument("--json", action="store_true", dest="as_json", help="Emit JSON report")
    args = parser.parse_args()

    items = json.loads(args.data.read_text(encoding="utf-8"))
    index_items = json.loads(args.index.read_text(encoding="utf-8")) if args.check_split else None

    errors, summary = validate_canonical_facets(items, index_items=index_items)

    if args.as_json:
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
                f"OK: canonical chapter facets validated across {summary['total']} entries "
                f"({summary['undated_publishable']} undated across {summary['shelf_count']} shelves, "
                f"{summary['illness_shelf_count']} in illness shelf, 0 when_tag fields)."
            )
        else:
            print(f"FAIL: {len(errors)} canonical facet validation error(s) found:")
            for err in errors[:20]:
                print(f"  - [{err['category']}] id={err['id']}: {err['message']}")

    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
