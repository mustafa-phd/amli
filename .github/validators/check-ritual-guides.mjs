import { isDirectExecution, loadCoreDatasets } from "./lib/load-data.mjs";

// Audited rak'ah-prescribing practices that must require wudu
const REQUIRED_WUDU_PRACTICE_IDS = [
  76, 106, 109, 111, 116, 117, 119, 122, 123, 125,
  126, 130, 137, 143, 156, 157, 158, 159, 180, 187,
  192, 195, 198, 201, 207, 212, 219, 240, 246, 248,
  379
];

// Entries that mention rak'ahs only descriptively (virtues/merits, burial rulings, or overview of Istikharah types)
const RAKAH_MENTION_ONLY_IDS = new Set([239, 266, 348, 478, 665]);

const RAKAH_PRESCRIPTION_RE = /(?:صلاة\s+(?:ركعتين|ركعتي|أربع|ست|عشر|اثنتي|مئة|الألف|الليلة|الليالي|أول\s+الشهر|سلمان)|يُ?صلّ?ي\s+(?:فيه\s+|في\s+أسحار[^.\n]*?)?(?:ركعتين|ركعات|إحدى\s+عشرة\s+ركعة|اثنتي\s+عشرة\s+ركعة)|ركعتان\s+يقرأ)/;

const MIN_PRACTICE_ARABIC_TEXT_LEN = 55;
const NESTED_GUILLEMET_RE = /«[^»]*«/;

export function validateRitualGuides(datasets) {
  const errors = [];
  const { full, index } = datasets ?? loadCoreDatasets();

  const fullById = new Map(full.map(item => [item.id, item]));
  const indexById = new Map(index.map(item => [item.id, item]));

  // 1. Enforce requires_wudu: true on all audited rak'ah-prescribing practices
  for (const id of REQUIRED_WUDU_PRACTICE_IDS) {
    const item = fullById.get(id);
    if (!item) {
      errors.push(`ID ${id}: missing from data/mafatih_full.json`);
      continue;
    }
    if (item.requires_wudu !== true) {
      errors.push(`ID ${id} (${item.title}): rak'ah-prescribing practice must have requires_wudu === true`);
    }
    const idxItem = indexById.get(id);
    if (idxItem && idxItem.requires_wudu !== true) {
      errors.push(`ID ${id} (${item.title}): mafatih_index.json must mirror requires_wudu === true`);
    }
  }

  let practiceCount = 0;
  for (const item of full) {
    const id = item.id;
    const perf = typeof item.guide?.performance === "string" ? item.guide.performance : "";
    const niyyah = typeof item.guide?.niyyah === "string" ? item.guide.niyyah : "";
    const text = typeof item.arabic_text === "string" ? item.arabic_text.trim() : "";

    // 2. Reject "بحسب عنوانه" meta-template phrasing in guide.performance
    if (perf.includes("بحسب عنوانه")) {
      errors.push(`ID ${id}: guide.performance contains banned meta-template phrase 'بحسب عنوانه'`);
    }

    // 3. Reject malformed nested guillemets in guide strings
    if (NESTED_GUILLEMET_RE.test(perf)) {
      errors.push(`ID ${id}: guide.performance contains nested guillemets`);
    }
    if (NESTED_GUILLEMET_RE.test(niyyah)) {
      errors.push(`ID ${id}: guide.niyyah contains nested guillemets`);
    }

    if (item.entry_kind === "practice") {
      practiceCount++;

      // 4. Reject stub-length practice texts
      if (text.length < MIN_PRACTICE_ARABIC_TEXT_LEN) {
        errors.push(`ID ${id} (${item.title}): practice arabic_text too short (${text.length} < ${MIN_PRACTICE_ARABIC_TEXT_LEN} chars)`);
      }

      // 5. Catch any unflagged rak'ah-prescribing practice
      if (
        item.requires_wudu !== true &&
        !RAKAH_MENTION_ONLY_IDS.has(id) &&
        item.type !== "فضائل وثواب وخواص" &&
        RAKAH_PRESCRIPTION_RE.test(text)
      ) {
        errors.push(`ID ${id} (${item.title}): prescribes rak'ah prayer in arabic_text but requires_wudu !== true`);
      }
    }
  }

  // 6. Verify specific remediated guides and stub entries (IDs 76, 219, 412, 478)
  const item76 = fullById.get(76);
  if (item76 && !/ركعتين/.test(item76.guide?.performance || "")) {
    errors.push("ID 76: guide.performance must include the two-rak'ah prayer before the supplication");
  }

  const item219 = fullById.get(219);
  if (item219) {
    const perf219 = item219.guide?.performance || "";
    const idxGhusl = perf219.indexOf("يغتسل");
    const idxRakah = perf219.indexOf("ركعتين");
    const idxRead = perf219.indexOf("يقرأ");
    if (idxGhusl === -1 || idxRakah === -1 || idxRead === -1 || !(idxGhusl < idxRakah && idxRakah < idxRead)) {
      errors.push("ID 219: guide.performance must place ghusl and two rak'ahs before reading the ziyarah");
    }
  }

  const item412 = fullById.get(412);
  if (item412) {
    if ((item412.arabic_text || "").trim().length < 200) {
      errors.push("ID 412: arabic_text must be remediated beyond stub length (>= 200 chars)");
    }
    if (/أعداد التكرار/.test(item412.guide?.performance || "")) {
      errors.push("ID 412: guide.performance must not reference unverified repetition counts");
    }
  }

  const item478 = fullById.get(478);
  if (item478) {
    if ((item478.arabic_text || "").trim().length < 200) {
      errors.push("ID 478: arabic_text must be remediated beyond stub length (>= 200 chars)");
    }
  }

  return {
    name: "ritual-guides",
    ok: errors.length === 0,
    errors,
    summary: `${REQUIRED_WUDU_PRACTICE_IDS.length} rak'ah wudu flags, 0 meta-template guides, and ${practiceCount} non-stub practice entries verified`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = validateRitualGuides();
  if (!res.ok) {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
  console.log(`[PASS] ${res.name}: ${res.summary}`);
}
