import { createAssert, loadCoreDatasets, runCli } from "./lib/load-data.mjs";
import { normalizeArabicCore } from "./lib/arabic-text.mjs";

const MIN_OVERLAP_TOKENS = 15;
const TOKEN_CONTAINMENT_THRESHOLD = 0.95;
const TRIGRAM_CONTAINMENT_THRESHOLD = 0.85;
const COMPOSITE_CHILD_CONTAINMENT_THRESHOLD = 0.90;
const COMPOSITE_MIN_CHILDREN = 3;

// Explicitly reviewed multi-part anthologies that intentionally contain standalone child practices
const REVIEWED_ANTHOLOGY_IDS = new Set([77]);

// Explicitly reviewed distinct practice pairs that share an embedded formula or opening
// without being canonical duplicates (keyed as "<minId>-<maxId>").
const REVIEWED_OVERLAP_EXCEPTIONS = new Map([
  ["432-475", "Distinct practices: 432 is a daily post-Fajr dua (requires_wudu=false), 475 is a two-rak'ah prayer (requires_wudu=true)"],
  ["420-466", "Distinct Tahlil practices sharing only a 16-word opening formula"],
  ["554-589", "Distinct contexts: 554 is a daily morning/evening dua, 589 is an anytime protection dua"],
  ["153-154", "Separate 1st-of-Ramadan entries with distinct supplementary acts"],
  ["132-133", "Separate Ramadan post-prayer duas sharing opening supplication"],
  ["366-676", "Short pre-study dua (676) embedded inside longer comprehension supplication (366)"],
  ["378-695", "Short occultation dua (695) embedded inside longer occultation supplication (378)"],
  ["444-540", "Short eye-pain dua (540) embedded inside comprehensive bedtime adab (444)"],
  ["189-385", "Short Arafah dua (385) embedded inside Imam al-Sadiq Arafah salawat (189)"],
  ["9-447", "Short morning/evening dhikr (447) embedded inside longer Sajdat al-Shukr collection (9)"],
  ["188-447", "Short morning/evening dhikr (447) embedded inside Prophet tasbihat collection (188)"],
  ["404-447", "Short morning/evening dhikr (447) embedded inside dawn supplication (404)"],
  ["299-326", "Standalone salawat on Imam al-Mahdi (326) excerpted from Ziyarah Al Yasin (299)"],
  ["137-138", "Standalone Ramadan night prayer (138) embedded inside Ramadan night deeds (137)"],
  ["159-671", "Shared Qur'an-tawassul supplication between Surah al-Mulk (671) and Laylat al-Qadr (159)"],
  ["8-432", "Short distress dua (432) embedded inside Fajr ta'qibat (8)"],
  ["3-432", "Short distress dua (432) embedded inside shared ta'qibat (3)"],
  ["52-432", "Short distress dua (432) embedded inside Dua al-Asharat (52)"],
  ["149-153", "Short 1st-Ramadan dua (153) embedded inside 1st-Ramadan eve/day deeds (149)"],
  ["232-312", "Distinct Mafatih entries for Ziyarat Amin Allah: Imam Ali in Najaf (232) vs universal Ziyarat Amin Allah for any Imam (312)"],
  ["295-329", "Distinct Mafatih ziyarahs sharing the Prophets & Imams salutation formula: Lady Hakima (295) vs Lady Fatimah al-Ma'sumah (329)"],
  ["566-568", "Distinct Imam al-Sadiq house-departure duas sharing the closing refuge formula (بسم الله توكلت على الله vs بسم الله آمنت بالله)"],
  ["114-321", "Standalone salawat on Imam al-Kazim (321) embedded inside 25th Rajab martyrdom deeds (114)"],
  ["205-316", "Standalone salawat on Lady Fatimah al-Zahra (316) embedded inside 20th Jumada al-Akhirah birth deeds (205)"],
  ["308-374", "Distinct Mafatih narrations of Ziyarah al-Jami'ah al-Saghirah: Bab 3 (308) vs Mulhaqat 1 extended version with closing testimony (374)"],
  ["139-176", "Distinct complementary Ramadan night prayer entries: 1000-rak'ah schedule & Laylat al-Qadr inter-rak'ah dua (139) vs Ramadan nights nawafil & canonical supplication (176)"],
  ["328-383", "Distinct canonical Imamzadeh Ziyarahs: Khatima 1 Ziyarah of the Children of the Imams (328) vs Mulhaqat 2 Ziyarah opening with salutation to the Prophet (383)"],
  ["67-526", "Distinct Mafatih entries for Hirz al-Nur: Bab 1 general Hirz of Lady Fatimah (67) vs al-Baqiyat al-Salihat fever ta'widh #2 (526)"],
  ["426-549", "Standalone morning protection dua (549) embedded inside longer Fajr ta'qibat collection (426)"],
  ["513-514", "Standalone toothache Quranic verse 27:88 (514) embedded inside longer mouth-and-tooth pain dua (513)"],
  ["8-430", "Standalone post-Fajr comprehensive dua (430) embedded inside Fajr ta'qibat collection (8)"],
  ["426-430", "Standalone post-Fajr comprehensive dua (430) embedded inside Fajr ta'qibat collection (426)"],
  ["136-303", "Standalone salawat on Imam al-Mahdi (303) excerpted from Dua al-Iftitah (136)"],
  ["277-291", "Distinct Mafatih ziyarahs sharing the canonical dual-Imam salutation formula: Kadhimayn (277) vs Askariyyayn (291)"]
]);

function normalizeArabicText(text) {
  if (typeof text !== "string" || !text) return "";
  return normalizeArabicCore(text)
    .replace(/[^\u0621-\u064A0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildFeatureRecord(item) {
  const norm = normalizeArabicText(item.arabic_text);
  const tokens = norm ? norm.split(" ") : [];
  const tokenSet = new Set(tokens);
  const trigrams = new Set();
  for (let i = 0; i <= tokens.length - 3; i++) {
    trigrams.add(`${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`);
  }
  return { id: item.id, title: item.title, norm, tokens, tokenSet, trigrams };
}

function setContainment(smallerSet, largerSet) {
  if (smallerSet.size === 0) return 0;
  let hits = 0;
  for (const elem of smallerSet) {
    if (largerSet.has(elem)) hits++;
  }
  return hits / smallerSet.size;
}

export function validateDuplicates(datasets) {
  const { errors, assert } = createAssert();
  const { full } = datasets ?? loadCoreDatasets();
  const byId = new Map(full.map(item => [item.id, item]));

  // 1. Regression locks for curated Wave 8/10/15/16 canonical duplicate links
  const expectedCanonicalLinks = [
    [278, 220],
    [300, 49],
    [521, 520],
    [555, 447],
    [565, 642],
    [609, 71],
    [677, 661]
  ];
  for (const [dupId, canonId] of expectedCanonicalLinks) {
    const item = byId.get(dupId);
    assert(
      Boolean(item) && item.canonical_id === canonId && item.schedule_mode === "excluded",
      `ID ${dupId}: expected canonical_id=${canonId} with schedule_mode='excluded' (got canonical_id=${JSON.stringify(item?.canonical_id)}, schedule_mode=${JSON.stringify(item?.schedule_mode)})`
    );
  }
  const item77 = byId.get(77);
  assert(
    Boolean(item77) && item77.canonical_id === undefined && item77.schedule_mode !== "excluded",
    `ID 77 (المناجاة الخمس عشرة): must remain a standalone anthology without canonical_id or schedule_mode='excluded' (got canonical_id=${JSON.stringify(item77?.canonical_id)}, schedule_mode=${JSON.stringify(item77?.schedule_mode)})`
  );
  // Reject any lossy canonical_id redirect where source text is more than 2x the target text
  for (const item of full) {
    if (item.canonical_id === undefined) continue;
    const target = byId.get(item.canonical_id);
    if (!target) continue;
    const srcLen = typeof item.arabic_text === "string" ? item.arabic_text.length : 0;
    const tgtLen = typeof target.arabic_text === "string" ? target.arabic_text.length : 0;
    if (tgtLen > 0 && srcLen > 2 * tgtLen) {
      errors.push(
        `Lossy canonical_id link on ID ${item.id} -> ${item.canonical_id}: source arabic_text.length (${srcLen}) > 2 * target.arabic_text.length (${tgtLen})`
      );
    }
  }
  const item432 = byId.get(432);
  const item475 = byId.get(475);
  assert(
    Boolean(item432) && item432.canonical_id === undefined && item432.schedule_mode !== "excluded" &&
    Boolean(item475) && item475.canonical_id === undefined && item475.schedule_mode !== "excluded",
    "IDs 432 and 475 must remain distinct unlinked practices"
  );
  // Wave 15: ID 502 (Salat for Forgiveness of Sins) must NOT link to unrelated ID 492 (Salat al-Hajah with Hawqalah)
  const item492 = byId.get(492);
  const item502 = byId.get(502);
  assert(
    Boolean(item492) && item492.canonical_id === undefined && item492.schedule_mode !== "excluded" &&
    Boolean(item502) && item502.canonical_id === undefined && item502.schedule_mode !== "excluded",
    `IDs 492 and 502 must remain distinct unlinked practices (got 502 canonical_id=${JSON.stringify(item502?.canonical_id)}, schedule_mode=${JSON.stringify(item502?.schedule_mode)})`
  );
  // Wave 15: Distinct canonical pairs (308/374, 139/176, 328/383) and Wave 16 distinct fever ta'widh narrations (525/527) must remain active unlinked practices
  for (const distinctId of [308, 374, 139, 176, 328, 383, 525, 527]) {
    const dItem = byId.get(distinctId);
    assert(
      Boolean(dItem) && dItem.canonical_id === undefined && dItem.schedule_mode !== "excluded",
      `ID ${distinctId}: must remain a distinct active practice without canonical_id or schedule_mode='excluded'`
    );
  }

  // 2. Pairwise overlap & composite container detection across active unlinked practices
  const activePractices = full
    .filter(item =>
      item.entry_kind === "practice" &&
      item.canonical_id === undefined &&
      item.schedule_mode !== "excluded"
    )
    .map(buildFeatureRecord);

  const containedChildrenByParent = new Map();
  let reviewedExceptionsUsed = 0;

  for (let i = 0; i < activePractices.length; i++) {
    for (let j = i + 1; j < activePractices.length; j++) {
      const a = activePractices[i];
      const b = activePractices[j];
      const [shorter, longer] = a.norm.length <= b.norm.length ? [a, b] : [b, a];
      if (shorter.tokens.length < MIN_OVERLAP_TOKENS) continue;

      const isExactSubstr = longer.norm.includes(shorter.norm);
      const tokCont = setContainment(shorter.tokenSet, longer.tokenSet);
      const triCont = setContainment(shorter.trigrams, longer.trigrams);

      const pairKey = `${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`;
      const isReviewedException =
        REVIEWED_OVERLAP_EXCEPTIONS.has(pairKey) ||
        REVIEWED_ANTHOLOGY_IDS.has(longer.id);

      if (isExactSubstr || (tokCont >= TOKEN_CONTAINMENT_THRESHOLD && triCont >= TRIGRAM_CONTAINMENT_THRESHOLD)) {
        if (isReviewedException) {
          reviewedExceptionsUsed++;
        } else {
          errors.push(
            `Unlinked duplicate/overlap pair (${shorter.id} vs ${longer.id}): ` +
            `substr=${isExactSubstr}, tok=${tokCont.toFixed(3)}, tri=${triCont.toFixed(3)} ` +
            `("${shorter.title}" vs "${longer.title}")`
          );
        }
      }

      if (
        !isReviewedException &&
        longer.norm.length >= shorter.norm.length * 2 &&
        (isExactSubstr || (tokCont >= COMPOSITE_CHILD_CONTAINMENT_THRESHOLD && triCont >= COMPOSITE_CHILD_CONTAINMENT_THRESHOLD))
      ) {
        if (!containedChildrenByParent.has(longer.id)) {
          containedChildrenByParent.set(longer.id, []);
        }
        containedChildrenByParent.get(longer.id).push(shorter.id);
      }
    }
  }

  for (const [parentId, children] of containedChildrenByParent.entries()) {
    if (children.length >= COMPOSITE_MIN_CHILDREN) {
      const parent = byId.get(parentId);
      errors.push(
        `Unlinked composite container ID ${parentId} ("${parent?.title}") covers >= 90% of ${children.length} child practices: [${children.join(", ")}]`
      );
    }
  }

  return {
    name: "duplicates",
    ok: errors.length === 0,
    errors,
    summary: `${activePractices.length} active practices checked (0 unlinked duplicate pairs, 0 unlinked composite containers, ${reviewedExceptionsUsed} reviewed exceptions)`
  };
}

await runCli(import.meta.url, validateDuplicates, { loadDatasets: true });
