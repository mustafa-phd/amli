#!/usr/bin/env python3
"""Offline catalog integrity validator for data/mafatih_full.json and split artifacts."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_INDEX = ROOT / "data" / "mafatih_index.json"
DEFAULT_DETAILS_DIR = ROOT / "data" / "details"
DEFAULT_MANIFEST = ROOT / "data" / "catalog_manifest.json"
MANIFEST_CATALOG_FILES = (
    "mafatih_index.json",
    "calendar_schedule.json",
    "hijri_day_buckets.json",
    "sources_catalog.json",
    "citations_by_id.json",
    "cities.json",
    "hijri_months.json",
)

VALID_ENTRY_KINDS = {"practice", "structural_note"}
VALID_CONTENT_STATUSES = {"complete", "pending_text"}
REMOVED_STUB_IDS = {202, 203, 206, 298}
EXPECTED_STRUCTURAL_NOTE_IDS = {2, 197, 216, 331}
WAVE1_CORE_IDS = {10, 11, 14, 38, 44, 51, 306, 365, 413}
WAVE1_TEMPORALS = {"يومي / أوقات اليوم", "أسبوعي / أيام الأسبوع"}
WAVE2_CORE_IDS = {106, 113, 142, 159, 207, 208, 209, 235, 260, 262, 268, 372}
WAVE2_TEMPORALS = {"سنوي / أشهر محددة", "شهري (كل شهر)"}
WAVE3_CORE_IDS = {57, 63, 77, 93, 309}
WAVE3_TEMPORALS = {"بدون تاريخ أو وقت محدد"}

PERSIAN_CHARS_RE = re.compile(r"[پچژگکی]")
DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670\u0640]")
ZIYARAH_TYPE = "زيارات وإذن دخول ووداع"
TWO_RAKAH_BOILERPLATE = (
    "الركعة الأولى: تكبيرة الإحرام، ثم الفاتحة والسورة، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام. "
    "الركعة الثانية: الفاتحة والسورة، ثم القنوت قبل الركوع، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد والتسليم."
)
LEGACY_BOILERPLATE_PERFORMANCES = {
    "قراءة النص الوارد بتدبر وخشوع وتأنٍ، مع استحضار المعاني والتوسل إلى الله تعالى بالقبول.",
    "البدء بقراءة إذن الدخول بأدب وخشوع، ثم التوجه نحو القبلة أو القبر الشريف وقراءة نص الزيارة كاملاً، ثم صلاة ركعتين هديةً للمزور، ثم قراءة دعاء ما بعد الزيارة والوداع.",
    TWO_RAKAH_BOILERPLATE,
    "الطهارة والوضوء، ثم قراءة نص الحرز أو العوذة بيقين وتوكل على الله تعالى للحفظ والتحصين.",
    "الجلوس في موضع هادئ أو بعد صلاة ركعتين، وقراءة فقرات المناجاة بتأمل وتضرع وانقطاع إلى الله تعالى.",
    "تكبير الله ثلاثاً، ثم تسبيح السيدة الزهراء عليها السلام (٣٤ الله أكبر، ٣٣ الحمد لله، ٣٣ سبحان الله)، ثم قراءة نص التعقيب المأثور.",
    "استحضار عظمة الله تعالى وترديد التسبيحات والتهليلات بالعدد الوارد مع التدبر.",
    "الوضوء واستقبال القبلة، ثم قراءة الدعاء الوارد والتوسل قبل الأخذ بالاستخارة وفق الكيفية المذكورة في النص.",
}
MULTI_RAKAH_OR_FUNERAL_IDS = {
    20, 22, 24, 25, 26, 30, 35, 36, 105, 138, 139, 176, 179,
    281, 342, 439, 440, 442, 443, 481, 484, 501, 505,
}
MULTI_RAKAH_OR_FUNERAL_RE = re.compile(
    r"(?:اربع ركعات|اربعة ركعات|ست ركعات|ستة ركعات|ثمان ركعات|ثماني ركعات|"
    r"عشر ركعات|اثنتا عشرة|اثنتي عشرة|ستين ركعة|الف ركعة|الالف ركعة|"
    r"ثلاث ركعات|خمس تكبيرات|صلاة الميت|صلاة جعفر)"
)


def _norm_arabic(text: str) -> str:
    stripped = DIACRITICS_RE.sub("", text or "")
    return re.sub(r"[أإآٱ]", "ا", stripped)


def validate_catalog(
    items: list[dict[str, Any]],
    index_items: list[dict[str, Any]] | None = None,
    details_dir: Path | None = None,
    manifest_path: Path | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    errors: list[dict[str, Any]] = []

    def add_error(category: str, item_id: Any, message: str) -> None:
        errors.append({"category": category, "id": item_id, "message": message})

    if not isinstance(items, list) or len(items) == 0:
        add_error("dataset_invalid", None, "Dataset must be a non-empty JSON array")
        return errors, {"total": 0}

    seen_ids: set[int] = set()
    seen_publishable_titles: dict[str, int] = {}
    seen_guide_performances: dict[str, int] = {}
    seen_guide_niyyahs: dict[str, int] = {}
    seen_abouts: dict[str, int] = {}
    duplicate_publishable_titles = 0
    boilerplate_guide_performance = 0
    duplicate_guide_performance = 0
    duplicate_guide_niyyah = 0
    duplicate_about = 0
    custom_guide_performance = 0
    custom_guide_niyyah = 0
    placeholder_main_practices = 0
    entry_kind_counts = {k: 0 for k in sorted(VALID_ENTRY_KINDS)}
    content_status_counts = {s: 0 for s in sorted(VALID_CONTENT_STATUSES)}
    publishable_count = 0
    fadila_populated_count = 0
    wave1_daily_weekly_pending = 0
    wave2_scheduled_pending = 0
    wave3_other_deeds_pending = 0
    requires_wudu_true = 0
    requires_wudu_false = 0

    for it in items:
        item_id = it.get("id")
        if not isinstance(item_id, int):
            add_error("invalid_id", item_id, f"Entry id must be an integer, got {item_id!r}")
            continue
        if item_id in seen_ids:
            add_error("duplicate_id", item_id, f"Duplicate entry id={item_id}")
        seen_ids.add(item_id)

        if item_id in REMOVED_STUB_IDS:
            add_error("removed_stub_present", item_id, f"Removed empty chapter divider stub id={item_id} must not exist")

        # requires_wudu validation
        requires_wudu = it.get("requires_wudu")
        if not isinstance(requires_wudu, bool):
            add_error(
                "invalid_requires_wudu",
                item_id,
                f"Field 'requires_wudu' must be a boolean, got {requires_wudu!r}",
            )
        elif requires_wudu:
            requires_wudu_true += 1
        else:
            requires_wudu_false += 1

        # entry_kind validation
        entry_kind = it.get("entry_kind")
        if entry_kind not in VALID_ENTRY_KINDS:
            add_error(
                "invalid_entry_kind",
                item_id,
                f"Invalid entry_kind {entry_kind!r}; expected one of {sorted(VALID_ENTRY_KINDS)}",
            )
        else:
            entry_kind_counts[entry_kind] += 1

        # content_status validation
        content_status = it.get("content_status")
        if content_status not in VALID_CONTENT_STATUSES:
            add_error(
                "invalid_content_status",
                item_id,
                f"Invalid content_status {content_status!r}; expected one of {sorted(VALID_CONTENT_STATUSES)}",
            )
        else:
            content_status_counts[content_status] += 1

        # arabic_text <-> content_status consistency
        arabic_text = it.get("arabic_text")
        has_text = isinstance(arabic_text, str) and bool(arabic_text.strip())
        if content_status == "complete" and not has_text:
            add_error(
                "complete_without_text",
                item_id,
                "Entries with content_status='complete' must have non-empty arabic_text",
            )
        if content_status == "pending_text" and has_text:
            add_error(
                "pending_with_text",
                item_id,
                "Entries with non-empty arabic_text should have content_status='complete'",
            )
        if has_text and PERSIAN_CHARS_RE.search(arabic_text):
            add_error("persian_char_arabic_text", item_id, "Persian character found in arabic_text")

        # structural_note rules
        if entry_kind == "structural_note":
            if "guide" in it:
                add_error(
                    "structural_note_has_guide",
                    item_id,
                    "Structural notes must not carry boilerplate worship 'guide' objects",
                )
        elif entry_kind == "practice" and content_status == "complete":
            publishable_count += 1
            norm_title = str(it.get("title") or "").strip()
            if norm_title:
                first_id = seen_publishable_titles.get(norm_title)
                if first_id is not None:
                    duplicate_publishable_titles += 1
                    add_error(
                        "duplicate_publishable_title",
                        item_id,
                        f"Duplicate publishable practice title {norm_title!r} (also used by id={first_id})",
                    )
                else:
                    seen_publishable_titles[norm_title] = item_id

        # Reject placeholder chapter heading 'عام' on practice entries
        if entry_kind == "practice" and str(it.get("main") or "").strip() == "عام":
            placeholder_main_practices += 1
            add_error(
                "placeholder_main_heading",
                item_id,
                "Practice entries must not retain placeholder main='عام'",
            )

        # Wave 1 gate: all daily and weekly practices must be complete with non-empty text
        if entry_kind == "practice" and it.get("temporal") in WAVE1_TEMPORALS:
            if content_status != "complete" or not has_text:
                wave1_daily_weekly_pending += 1
                add_error(
                    "wave1_daily_weekly_incomplete",
                    item_id,
                    f"Wave 1 daily/weekly practice id={item_id} must have content_status='complete' and non-empty arabic_text",
                )

        # Wave 2 gate: all annual and monthly scheduled practices must be complete with non-empty text
        if entry_kind == "practice" and it.get("temporal") in WAVE2_TEMPORALS:
            if content_status != "complete" or not has_text:
                wave2_scheduled_pending += 1
                add_error(
                    "wave2_scheduled_incomplete",
                    item_id,
                    f"Wave 2 scheduled practice id={item_id} must have content_status='complete' and non-empty arabic_text",
                )

        # Wave 3 gate: all undated (أعمال أخرى) practices must be complete with non-empty text
        if entry_kind == "practice" and it.get("temporal") in WAVE3_TEMPORALS:
            if content_status != "complete" or not has_text:
                wave3_other_deeds_pending += 1
                add_error(
                    "wave3_other_deeds_incomplete",
                    item_id,
                    f"Wave 3 other-deeds practice id={item_id} must have content_status='complete' and non-empty arabic_text",
                )

        # fadila validation: zero empty strings allowed
        if "fadila" in it:
            fadila = it.get("fadila")
            if not isinstance(fadila, str) or not fadila.strip():
                add_error("empty_fadila", item_id, "Field 'fadila' must be omitted when empty (never empty string)")
            else:
                fadila_populated_count += 1
                if PERSIAN_CHARS_RE.search(fadila):
                    add_error("persian_char_fadila", item_id, "Persian character found in fadila")

        # Persian character validation in title, about, and after_ziyarah
        title = it.get("title")
        if isinstance(title, str) and PERSIAN_CHARS_RE.search(title):
            add_error("persian_char_title", item_id, "Persian character found in title")

        about = it.get("about")
        if isinstance(about, str) and PERSIAN_CHARS_RE.search(about):
            add_error("persian_char_about", item_id, "Persian character found in about")
        if entry_kind == "practice":
            norm_about = about.strip() if isinstance(about, str) else ""
            if not norm_about:
                add_error("missing_about", item_id, "Practice entry must have a non-empty 'about' description")
            elif norm_about in seen_abouts:
                duplicate_about += 1
                add_error(
                    "duplicate_about",
                    item_id,
                    f"Duplicate 'about' description (also used by id={seen_abouts[norm_about]})",
                )
            else:
                seen_abouts[norm_about] = item_id

        # after_ziyarah validation: forbidden on non-ziyarah types and no Persian characters
        if "after_ziyarah" in it:
            after_ziyarah = it.get("after_ziyarah")
            if it.get("type") != ZIYARAH_TYPE:
                add_error(
                    "after_ziyarah_on_non_ziyarah",
                    item_id,
                    f"Field 'after_ziyarah' is only allowed on type={ZIYARAH_TYPE!r}, got {it.get('type')!r}",
                )
            if isinstance(after_ziyarah, str) and PERSIAN_CHARS_RE.search(after_ziyarah):
                add_error("persian_char_after_ziyarah", item_id, "Persian character found in after_ziyarah")

        # guide validation: Persian characters, anti-boilerplate, and uniqueness across all practices
        guide = it.get("guide")
        if entry_kind == "practice" and not isinstance(guide, dict):
            add_error("missing_guide", item_id, "Practice entry must carry a 'guide' object")
        if isinstance(guide, dict):
            for gk, gv in guide.items():
                if isinstance(gv, str) and PERSIAN_CHARS_RE.search(gv):
                    add_error("persian_char_guide", item_id, f"Persian character found in guide.{gk}")
            perf = str(guide.get("performance") or "").strip()
            if perf == TWO_RAKAH_BOILERPLATE:
                if requires_wudu is False:
                    add_error(
                        "non_prayer_two_rakah_boilerplate",
                        item_id,
                        "Entry with requires_wudu=false must not carry 2-rak'ah prayer boilerplate in guide.performance",
                    )
                norm_title_text = _norm_arabic(f"{it.get('title') or ''} {(arabic_text or '')[:800]}")
                if item_id in MULTI_RAKAH_OR_FUNERAL_IDS or MULTI_RAKAH_OR_FUNERAL_RE.search(norm_title_text):
                    add_error(
                        "boilerplate_prayer_conflict",
                        item_id,
                        "Multi-rak'ah or funeral prayer must not carry 2-rak'ah boilerplate in guide.performance",
                    )
            if entry_kind == "practice":
                if not perf:
                    add_error("missing_guide_performance", item_id, "Practice entry must have non-empty guide.performance")
                elif perf in LEGACY_BOILERPLATE_PERFORMANCES:
                    boilerplate_guide_performance += 1
                    add_error(
                        "boilerplate_guide_performance",
                        item_id,
                        "Practice entry must not reuse any of the 8 legacy guide.performance boilerplate templates",
                    )
                else:
                    custom_guide_performance += 1
                    if perf in seen_guide_performances:
                        duplicate_guide_performance += 1
                        add_error(
                            "duplicate_guide_performance",
                            item_id,
                            f"Duplicate guide.performance (also used by id={seen_guide_performances[perf]})",
                        )
                    else:
                        seen_guide_performances[perf] = item_id

                niyyah = str(guide.get("niyyah") or "").strip()
                if not niyyah:
                    add_error("missing_guide_niyyah", item_id, "Practice entry must have non-empty custom guide.niyyah")
                else:
                    custom_guide_niyyah += 1
                    if niyyah in seen_guide_niyyahs:
                        duplicate_guide_niyyah += 1
                        add_error(
                            "duplicate_guide_niyyah",
                            item_id,
                            f"Duplicate guide.niyyah (also used by id={seen_guide_niyyahs[niyyah]})",
                        )
                    else:
                        seen_guide_niyyahs[niyyah] = item_id

    # Verify expected structural notes are classified properly
    by_id = {it["id"]: it for it in items if isinstance(it.get("id"), int)}
    for sn_id in sorted(EXPECTED_STRUCTURAL_NOTE_IDS):
        sn = by_id.get(sn_id)
        if sn is None:
            add_error("missing_structural_note", sn_id, f"Expected structural_note id={sn_id} not found")
        elif sn.get("entry_kind") != "structural_note":
            add_error("structural_note_misclassified", sn_id, f"Expected id={sn_id} to have entry_kind='structural_note'")

    # Verify Wave 1, Wave 2, and Wave 3 core practices are complete with non-empty text
    for wave_label, core_ids, missing_cat, incomplete_cat in (
        ("Wave 1", WAVE1_CORE_IDS, "missing_wave1_entry", "wave1_incomplete"),
        ("Wave 2", WAVE2_CORE_IDS, "missing_wave2_entry", "wave2_incomplete"),
        ("Wave 3", WAVE3_CORE_IDS, "missing_wave3_entry", "wave3_incomplete"),
    ):
        for core_id in sorted(core_ids):
            entry = by_id.get(core_id)
            if entry is None:
                add_error(missing_cat, core_id, f"Expected {wave_label} entry id={core_id} not found")
            elif entry.get("entry_kind") != "practice" or entry.get("content_status") != "complete":
                add_error(
                    incomplete_cat,
                    core_id,
                    f"Expected {wave_label} entry id={core_id} to be a complete practice",
                )

    # Optional split-dataset sync checks
    if index_items is not None:
        if len(index_items) != len(items):
            add_error("index_sync", None, f"Index length {len(index_items)} != full length {len(items)}")
        else:
            for full_it, idx_it in zip(items, index_items):
                for field in ("id", "entry_kind", "content_status", "requires_wudu"):
                    if full_it.get(field) != idx_it.get(field):
                        add_error(
                            "index_sync",
                            full_it.get("id"),
                            f"Index field {field!r} out of sync: {idx_it.get(field)!r} != {full_it.get(field)!r}",
                        )

    if details_dir is not None:
        chunk_cache: dict[int, dict[str, Any]] = {}
        for full_it in items:
            item_id = int(full_it["id"])
            bucket = item_id // 50
            if bucket not in chunk_cache:
                chunk_path = details_dir / f"chunk_{bucket}.json"
                if not chunk_path.exists():
                    add_error("details_sync", item_id, f"Missing detail chunk {chunk_path.name}")
                    chunk_cache[bucket] = {}
                else:
                    chunk_cache[bucket] = json.loads(chunk_path.read_text(encoding="utf-8"))
            detail = chunk_cache[bucket].get(str(item_id))
            if not isinstance(detail, dict):
                add_error("details_sync", item_id, f"Missing entry id={item_id} in chunk_{bucket}.json")
                continue
            for field in ("arabic_text", "guide", "fadila", "after_ziyarah"):
                if (field in full_it) != (field in detail) or detail.get(field) != full_it.get(field):
                    add_error(
                        "details_sync",
                        item_id,
                        f"Detail chunk_{bucket}.json out of sync on field {field!r}",
                    )

    if manifest_path is not None:
        if not manifest_path.is_file():
            add_error("manifest_sync", None, f"Missing catalog manifest: {manifest_path}")
        else:
            raw_manifest = manifest_path.read_bytes()
            if len(raw_manifest) >= 500:
                add_error(
                    "manifest_sync",
                    None,
                    f"Catalog manifest exceeds 500 bytes ({len(raw_manifest)} bytes)",
                )
            try:
                manifest = json.loads(raw_manifest.decode("utf-8"))
            except Exception as exc:
                add_error("manifest_sync", None, f"Invalid catalog_manifest.json: {exc}")
                manifest = None
            if isinstance(manifest, dict):
                files_map = manifest.get("files")
                if not isinstance(files_map, dict):
                    add_error("manifest_sync", None, "catalog_manifest.json missing 'files' object")
                else:
                    data_dir = manifest_path.parent
                    for filename in MANIFEST_CATALOG_FILES:
                        target_file = data_dir / filename
                        if not target_file.is_file():
                            add_error("manifest_sync", None, f"Missing catalog file on disk: {filename}")
                            continue
                        expected_hash = hashlib.sha256(target_file.read_bytes()).hexdigest()[:32]
                        actual_hash = files_map.get(filename)
                        if actual_hash != expected_hash:
                            add_error(
                                "manifest_sync",
                                None,
                                f"Manifest hash mismatch for {filename}: {actual_hash!r} != {expected_hash!r}",
                            )
            elif manifest is not None:
                add_error("manifest_sync", None, "catalog_manifest.json root must be a JSON object")

    summary = {
        "total": len(items),
        "entry_kind_counts": entry_kind_counts,
        "content_status_counts": content_status_counts,
        "publishable_practices": publishable_count,
        "duplicate_publishable_titles": duplicate_publishable_titles,
        "boilerplate_guide_performance": boilerplate_guide_performance,
        "duplicate_guide_performance": duplicate_guide_performance,
        "duplicate_guide_niyyah": duplicate_guide_niyyah,
        "duplicate_about": duplicate_about,
        "custom_guide_performance": custom_guide_performance,
        "custom_guide_niyyah": custom_guide_niyyah,
        "unique_about": len(seen_abouts),
        "placeholder_main_practices": placeholder_main_practices,
        "fadila_populated": fadila_populated_count,
        "wave1_daily_weekly_pending": wave1_daily_weekly_pending,
        "wave2_scheduled_pending": wave2_scheduled_pending,
        "wave3_other_deeds_pending": wave3_other_deeds_pending,
        "requires_wudu_true": requires_wudu_true,
        "requires_wudu_false": requires_wudu_false,
    }
    return errors, summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate catalog integrity for data/mafatih_full.json.")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--check-split", action="store_true", help="Verify mafatih_index.json and details/chunk_*.json sync")
    parser.add_argument("--index", type=Path, default=DEFAULT_INDEX, help="Path to mafatih_index.json")
    parser.add_argument("--details-dir", type=Path, default=DEFAULT_DETAILS_DIR, help="Path to data/details directory")
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST, help="Path to catalog_manifest.json")
    parser.add_argument("--json", action="store_true", help="Output machine-readable JSON report")
    args = parser.parse_args()

    items = json.loads(args.data.read_text(encoding="utf-8"))
    index_items = json.loads(args.index.read_text(encoding="utf-8")) if args.check_split else None
    details_dir = args.details_dir if args.check_split else None
    manifest_path = args.manifest if args.check_split else None

    errors, summary = validate_catalog(
        items,
        index_items=index_items,
        details_dir=details_dir,
        manifest_path=manifest_path,
    )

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
            ek = summary["entry_kind_counts"]
            cs = summary["content_status_counts"]
            print(
                f"OK: Catalog integrity verified across {summary['total']} entries "
                f"(practice={ek['practice']}, structural_note={ek['structural_note']} | "
                f"complete={cs['complete']}, pending_text={cs['pending_text']} | "
                f"publishable={summary['publishable_practices']}, fadila_populated={summary['fadila_populated']})"
            )
        else:
            print(f"FAIL: {len(errors)} catalog integrity error(s) found:")
            for err in errors[:50]:
                prefix = f"id={err['id']}" if err["id"] is not None else "global"
                print(f"  [{err['category']}] {prefix}: {err['message']}")
            if len(errors) > 50:
                print(f"  ... and {len(errors) - 50} more")

    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
