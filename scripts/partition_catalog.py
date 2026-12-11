#!/usr/bin/env python3
"""Partition data/mafatih_full.json into tab-aligned temporal bundles.

Usage:
    python3 scripts/partition_catalog.py
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
SOURCE_FILE = DATA_DIR / "mafatih_full.json"

BUNDLE_RULES = {
    "daily_weekly.json": {
        "يومي / أوقات اليوم",
        "أسبوعي / أيام الأسبوع",
    },
    "calendar_occasions.json": {
        "سنوي / أشهر محددة",
        "شهري (كل شهر)",
    },
    "other_deeds.json": {
        "بدون تاريخ أو وقت محدد",
    },
}


def main() -> None:
    with SOURCE_FILE.open("r", encoding="utf-8") as f:
        catalog = json.load(f)

    buckets = {name: [] for name in BUNDLE_RULES}
    unmatched = []

    for item in catalog:
        temporal = item.get("temporal", "")
        assigned = False
        for filename, allowed_values in BUNDLE_RULES.items():
            if temporal in allowed_values:
                buckets[filename].append(item)
                assigned = True
                break
        if not assigned:
            unmatched.append((item.get("id"), temporal))

    if unmatched:
        raise ValueError(
            f"Found {len(unmatched)} records with unrecognized temporal values: {unmatched[:5]}"
        )

    total_written = 0
    for filename, records in buckets.items():
        out_path = DATA_DIR / filename
        payload = json.dumps(records, ensure_ascii=False, separators=(",", ":"))
        out_path.write_text(payload, encoding="utf-8")
        size = out_path.stat().st_size
        total_written += len(records)
        print(f"Wrote {out_path.relative_to(ROOT)}: {len(records)} records ({size:,} bytes)")

    assert total_written == len(catalog), (
        f"Record count mismatch: wrote {total_written}, expected {len(catalog)}"
    )
    print(f"Total partitioned: {total_written} / {len(catalog)} records.")


if __name__ == "__main__":
    main()
