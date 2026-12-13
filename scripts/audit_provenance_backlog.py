#!/usr/bin/env python3
"""Offline provenance coverage audit and prioritized verification backlog generator.

Reports Mafatih al-Jinan chapter provenance & primary-source citation coverage
by UI module (مناسبات اليوم, أعمال أخرى, يومي) and exports a prioritized
verification queue for entries still pending primary Hadith attribution.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"

OCCASIONS_TEMPORALS = {
    "سنوي / أشهر محددة",
    "شهري (كل شهر)",
    "أسبوعي / أيام الأسبوع",
}
OTHER_DEEDS_TEMPORAL = "بدون تاريخ أو وقت محدد"
DAILY_TEMPORAL = "يومي / أوقات اليوم"

MODULE_ORDER = (
    ("calendar_occasions", "مناسبات اليوم", 1),
    ("other_deeds", "أعمال أخرى", 2),
    ("daily", "الأعمال اليومية", 3),
)
MODULE_PRIORITY = {key: prio for key, _, prio in MODULE_ORDER}
MODULE_LABEL = {key: label for key, label, _ in MODULE_ORDER}

PERSIAN_CHARS_RE = re.compile(r"[پچژگکی]")
LATIN_CHARS_RE = re.compile(r"[A-Za-z]")
ARABIC_LETTER_RE = re.compile(r"[\u0621-\u064A]")


def classify_module(temporal: str) -> str:
    if temporal in OCCASIONS_TEMPORALS:
        return "calendar_occasions"
    if temporal == OTHER_DEEDS_TEMPORAL:
        return "other_deeds"
    if temporal == DAILY_TEMPORAL:
        return "daily"
    return "other_deeds"


def deduplicate_path(book: Any, part: Any, main: Any) -> list[str]:
    parts: list[str] = []
    for seg in (book, part, main):
        clean = seg.strip() if isinstance(seg, str) else ""
        if clean and clean not in parts:
            parts.append(clean)
    return parts


PRIORITY_MODULES = ("calendar_occasions", "other_deeds")


def audit_dataset(
    items: list[dict[str, Any]],
    *,
    enforce_priority_completion: bool = True,
) -> dict[str, Any]:
    errors: list[dict[str, Any]] = []
    modules: dict[str, dict[str, Any]] = {
        key: {
            "module_key": key,
            "module_ar": label,
            "priority": prio,
            "total": 0,
            "with_mafatih_path": 0,
            "verified": 0,
            "mafatih_only": 0,
            "pending_review": 0,
            "with_primary_source_note": 0,
            "coverage_pct": 0.0,
        }
        for key, label, prio in MODULE_ORDER
    }

    pending_candidates: list[dict[str, Any]] = []
    total_with_path = 0
    total_with_note = 0
    total_verified = 0
    total_mafatih_only = 0
    total_pending = 0

    for item in items:
        item_id = item.get("id")
        temporal = item.get("temporal") or ""
        mod_key = classify_module(temporal)
        mod = modules[mod_key]
        mod["total"] += 1

        # Check Mafatih chapter hierarchy
        missing_prov = [
            f for f in ("book", "part", "main")
            if not isinstance(item.get(f), str) or not item.get(f, "").strip()
        ]
        if missing_prov:
            errors.append(
                {
                    "category": "mafatih_provenance_missing",
                    "id": item_id,
                    "message": f"Missing Mafatih hierarchy field(s): {', '.join(missing_prov)}",
                }
            )
        else:
            mod["with_mafatih_path"] += 1
            total_with_path += 1

        # Validate optional primary_source_note
        raw_note = item.get("primary_source_note")
        note = ""
        if raw_note is not None:
            if not isinstance(raw_note, str) or not raw_note.strip():
                errors.append(
                    {
                        "category": "invalid_primary_source_note",
                        "id": item_id,
                        "message": "primary_source_note must be a non-empty Arabic string when present",
                    }
                )
            else:
                note = raw_note.strip()
                if PERSIAN_CHARS_RE.search(note):
                    errors.append(
                        {
                            "category": "primary_source_note_persian_chars",
                            "id": item_id,
                            "message": f"primary_source_note contains Persian characters: {note!r}",
                        }
                    )
                if LATIN_CHARS_RE.search(note):
                    errors.append(
                        {
                            "category": "primary_source_note_latin_chars",
                            "id": item_id,
                            "message": f"primary_source_note contains Latin characters: {note!r}",
                        }
                    )
                if not ARABIC_LETTER_RE.search(note):
                    errors.append(
                        {
                            "category": "primary_source_note_non_arabic",
                            "id": item_id,
                            "message": f"primary_source_note must contain Arabic text: {note!r}",
                        }
                    )
                mod["with_primary_source_note"] += 1
                total_with_note += 1

        status = item.get("verification_status") or "pending_review"
        if status == "verified":
            mod["verified"] += 1
            total_verified += 1
        elif status == "mafatih_only":
            mod["mafatih_only"] += 1
            total_mafatih_only += 1
        else:
            mod["pending_review"] += 1
            total_pending += 1
            if enforce_priority_completion and mod_key in PRIORITY_MODULES:
                errors.append(
                    {
                        "category": "priority_module_pending_review",
                        "id": item_id,
                        "message": (
                            f"Priority-module entry in {MODULE_LABEL[mod_key]} ({mod_key}) "
                            f"must be 'verified' or 'mafatih_only', got {status!r}"
                        ),
                    }
                )
            has_arabic = isinstance(item.get("arabic_text"), str) and bool(item["arabic_text"].strip())
            entry: dict[str, Any] = {
                "module_key": mod_key,
                "module_ar": MODULE_LABEL[mod_key],
                "module_priority": MODULE_PRIORITY[mod_key],
                "id": item_id,
                "title": item.get("title", ""),
                "temporal": temporal,
                "subtemporal": item.get("subtemporal", ""),
                "mafatih_path": deduplicate_path(item.get("book"), item.get("part"), item.get("main")),
                "book": item.get("book", ""),
                "part": item.get("part", ""),
                "main": item.get("main", ""),
                "verification_status": status,
                "has_primary_source_note": bool(note),
                "has_arabic_text": has_arabic,
            }
            if note:
                entry["primary_source_note"] = note
            pending_candidates.append(entry)

    for mod in modules.values():
        resolved = mod["verified"] + mod["mafatih_only"]
        mod["coverage_pct"] = round((resolved / mod["total"]) * 100.0, 2) if mod["total"] else 0.0

    # Prioritize: مناسبات اليوم first, then أعمال أخرى, then الأعمال اليومية;
    # within each module, entries with primary_source_note first, then entries with arabic_text, then id asc.
    pending_candidates.sort(
        key=lambda e: (
            e["module_priority"],
            0 if e["has_primary_source_note"] else 1,
            0 if e["has_arabic_text"] else 1,
            int(e["id"]) if isinstance(e["id"], int) else 0,
        )
    )
    for rank, entry in enumerate(pending_candidates, start=1):
        entry["priority_rank"] = rank

    total = len(items)
    resolved_total = total_verified + total_mafatih_only
    return {
        "ok": len(errors) == 0,
        "error_count": len(errors),
        "errors": errors,
        "summary": {
            "total": total,
            "with_mafatih_path": total_with_path,
            "mafatih_path_coverage_pct": round((total_with_path / total) * 100.0, 2) if total else 0.0,
            "verified": total_verified,
            "mafatih_only": total_mafatih_only,
            "pending_review": total_pending,
            "with_primary_source_note": total_with_note,
            "primary_verification_coverage_pct": round((resolved_total / total) * 100.0, 2) if total else 0.0,
            "modules": {k: modules[k] for k, _, _ in MODULE_ORDER},
        },
        "verification_queue_count": len(pending_candidates),
        "verification_queue": pending_candidates,
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Audit Mafatih provenance coverage by module and export a prioritized verification backlog."
    )
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--out", type=Path, default=None, help="Optional JSON output path for prioritized backlog export")
    parser.add_argument("--json", action="store_true", help="Print machine-readable JSON report to stdout")
    args = parser.parse_args()

    items = json.loads(args.data.read_text(encoding="utf-8"))
    report = audit_dataset(items)

    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        s = report["summary"]
        mods = s["modules"]
        occ = mods["calendar_occasions"]
        other = mods["other_deeds"]
        daily = mods["daily"]
        print(
            f"Mafatih Provenance Audit — {s['total']} total entries | "
            f"Mafatih path coverage: {s['with_mafatih_path']}/{s['total']} ({s['mafatih_path_coverage_pct']}%) | "
            f"primary_source_note: {s['with_primary_source_note']} | "
            f"verified={s['verified']}, mafatih_only={s['mafatih_only']}, pending_review={s['pending_review']}"
        )
        print(
            f"  [1] مناسبات اليوم: {occ['total']} total "
            f"(verified={occ['verified']}, mafatih_only={occ['mafatih_only']}, "
            f"with_note={occ['with_primary_source_note']}, pending={occ['pending_review']})"
        )
        print(
            f"  [2] أعمال أخرى: {other['total']} total "
            f"(verified={other['verified']}, mafatih_only={other['mafatih_only']}, "
            f"with_note={other['with_primary_source_note']}, pending={other['pending_review']})"
        )
        print(
            f"  [3] الأعمال اليومية (يومي): {daily['total']} total "
            f"(verified={daily['verified']}, mafatih_only={daily['mafatih_only']}, "
            f"with_note={daily['with_primary_source_note']}, pending={daily['pending_review']})"
        )
        print(f"Prioritized verification queue: {report['verification_queue_count']} remaining entries")
        if args.out is not None:
            print(f"Exported backlog to {args.out}")
        if report["errors"]:
            print(f"ERRORS ({report['error_count']}):")
            for err in report["errors"][:25]:
                print(f"  [{err['category']}] id={err['id']}: {err['message']}")

    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
