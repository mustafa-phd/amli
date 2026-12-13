#!/usr/bin/env python3
"""Synchronize canonical citation metadata into data/mafatih_full.json and split artifacts.

Reads:
  - data/sources_catalog.json (canonical Arabic classical compilations)
  - data/citations_by_id.json (practice ID -> verification_status + normalized citations)

Writes:
  - data/mafatih_full.json (updated verification_status and denormalized citations)
  - Derived split artifacts via scripts/split_dataset.py (unless --no-split is passed)
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_SOURCES = ROOT / "data" / "sources_catalog.json"
DEFAULT_CITATIONS = ROOT / "data" / "citations_by_id.json"


def denormalize_citations(
    normalized_citations: list[dict[str, Any]],
    sources_by_id: dict[str, dict[str, Any]],
    practice_id: Any,
) -> list[dict[str, Any]]:
    denormalized: list[dict[str, Any]] = []
    for idx, cit in enumerate(normalized_citations):
        source_id = cit.get("source_id")
        if source_id not in sources_by_id:
            raise ValueError(
                f"Practice id={practice_id} citations[{idx}] references unknown source_id={source_id!r}"
            )
        src = sources_by_id[source_id]
        record: dict[str, Any] = {
            "primary_book": src["book_title"],
            "author": src["author"],
            "narrator": cit["narrator"],
            "volume_page": cit["volume_page"],
        }
        if "note" in cit and cit["note"] is not None:
            record["note"] = cit["note"]
        denormalized.append(record)
    return denormalized


def sync_dataset_in_memory(
    dataset: list[dict[str, Any]],
    sources_catalog: list[dict[str, Any]],
    citations_by_id: dict[str, dict[str, Any]],
) -> tuple[list[dict[str, Any]], int]:
    sources_by_id = {src["source_id"]: src for src in sources_catalog}
    changed_count = 0

    for item in dataset:
        pid = item.get("id")
        pid_str = str(pid)
        if pid_str not in citations_by_id:
            raise ValueError(f"Practice id={pid} in mafatih_full.json is missing from citations_by_id.json")

        entry = citations_by_id[pid_str]
        new_status = entry["verification_status"]
        new_citations = denormalize_citations(entry["citations"], sources_by_id, pid)

        if item.get("verification_status") != new_status or item.get("citations") != new_citations:
            item["verification_status"] = new_status
            item["citations"] = new_citations
            changed_count += 1

    return dataset, changed_count


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Sync canonical citations from data/citations_by_id.json into data/mafatih_full.json."
    )
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--sources", type=Path, default=DEFAULT_SOURCES, help="Path to sources_catalog.json")
    parser.add_argument("--citations", type=Path, default=DEFAULT_CITATIONS, help="Path to citations_by_id.json")
    parser.add_argument(
        "--check",
        action="store_true",
        help="Exit non-zero if data/mafatih_full.json is out of sync without modifying files",
    )
    parser.add_argument(
        "--no-split",
        action="store_true",
        help="Skip running scripts/split_dataset.py after syncing mafatih_full.json",
    )
    args = parser.parse_args()

    dataset = json.loads(args.data.read_text(encoding="utf-8"))
    sources_catalog = json.loads(args.sources.read_text(encoding="utf-8"))
    citations_by_id = json.loads(args.citations.read_text(encoding="utf-8"))

    updated_dataset, changed_count = sync_dataset_in_memory(dataset, sources_catalog, citations_by_id)

    if args.check:
        if changed_count > 0:
            print(f"OUT OF SYNC: {changed_count} practice(s) in {args.data} differ from canonical citations")
            return 1
        print(f"OK: {len(updated_dataset)} practices in {args.data} are in sync with canonical citations")
        return 0

    if changed_count > 0:
        args.data.write_text(
            json.dumps(updated_dataset, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"Synced {changed_count} updated practice(s) into {args.data}")
    else:
        print(f"No changes needed: {len(updated_dataset)} practices in {args.data} already in sync")

    if not args.no_split:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import split_dataset

        split_dataset.main()

    return 0


if __name__ == "__main__":
    sys.exit(main())
