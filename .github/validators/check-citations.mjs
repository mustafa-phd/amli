import { isDirectExecution, loadCoreDatasets } from "./lib/load-data.mjs";

const VALID_VERIFICATION_STATUSES = new Set([
  "verified",
  "mafatih_only",
  "pending_review"
]);

export function validateCitations(datasets) {
  const errors = [];
  const { full, sources, citations } = datasets ?? loadCoreDatasets();

  if (!Array.isArray(sources) || sources.length === 0) {
    errors.push("data/sources_catalog.json must be a non-empty array");
    return { name: "citations", ok: false, errors, summary: "invalid sources_catalog.json" };
  }
  if (!citations || typeof citations !== "object" || Array.isArray(citations)) {
    errors.push("data/citations_by_id.json must be a JSON object");
    return { name: "citations", ok: false, errors, summary: "invalid citations_by_id.json" };
  }

  const sourceById = new Map();
  for (let i = 0; i < sources.length; i++) {
    const src = sources[i];
    if (!src || typeof src !== "object") {
      errors.push(`sources_catalog.json[${i}]: entry must be an object`);
      continue;
    }
    for (const field of ["source_id", "book_title", "author", "edition"]) {
      if (typeof src[field] !== "string" || !src[field].trim()) {
        errors.push(`sources_catalog.json[${i}] (${src.source_id ?? "unknown"}): missing or empty '${field}'`);
      }
    }
    if (sourceById.has(src.source_id)) {
      errors.push(`sources_catalog.json duplicate source_id: ${src.source_id}`);
    }
    sourceById.set(src.source_id, src);
  }

  const fullById = new Map(full.map(item => [String(item.id), item]));
  let totalCitations = 0;

  for (const item of full) {
    const idStr = String(item.id);
    const entry = citations[idStr];
    if (!entry || typeof entry !== "object") {
      errors.push(`ID ${idStr}: missing from data/citations_by_id.json`);
      continue;
    }

    if (!VALID_VERIFICATION_STATUSES.has(item.verification_status)) {
      errors.push(`ID ${idStr}: invalid verification_status in mafatih_full.json: ${JSON.stringify(item.verification_status)}`);
    }
    if (!VALID_VERIFICATION_STATUSES.has(entry.verification_status)) {
      errors.push(`ID ${idStr}: invalid verification_status in citations_by_id.json: ${JSON.stringify(entry.verification_status)}`);
    }
    if (entry.verification_status !== item.verification_status) {
      errors.push(`ID ${idStr}: verification_status diverges (${item.verification_status} vs ${entry.verification_status})`);
    }

    const fullCits = Array.isArray(item.citations) ? item.citations : [];
    const byIdCits = Array.isArray(entry.citations) ? entry.citations : null;
    if (!byIdCits) {
      errors.push(`ID ${idStr}: citations_by_id.json entry missing citations array`);
      continue;
    }
    if (fullCits.length !== byIdCits.length) {
      errors.push(`ID ${idStr}: citations count diverges (${fullCits.length} in mafatih_full.json vs ${byIdCits.length} in citations_by_id.json)`);
      continue;
    }

    for (let i = 0; i < byIdCits.length; i++) {
      totalCitations++;
      const cc = byIdCits[i];
      const fc = fullCits[i];
      const src = sourceById.get(cc?.source_id);
      if (!src) {
        errors.push(`ID ${idStr} citation[${i}]: unknown source_id ${JSON.stringify(cc?.source_id)}`);
        continue;
      }
      if (src.book_title !== fc.primary_book) {
        errors.push(`ID ${idStr} citation[${i}]: book_title mismatch (${src.book_title} vs ${fc.primary_book})`);
      }
      if (src.author !== fc.author) {
        errors.push(`ID ${idStr} citation[${i}]: author mismatch (${src.author} vs ${fc.author})`);
      }
      for (const field of ["narrator", "volume_page", "note"]) {
        if ((cc[field] ?? "") !== (fc[field] ?? "")) {
          errors.push(`ID ${idStr} citation[${i}]: '${field}' diverges between citations_by_id.json and mafatih_full.json`);
        }
      }
    }
  }

  for (const idStr of Object.keys(citations)) {
    if (!fullById.has(idStr)) {
      errors.push(`ID ${idStr}: present in data/citations_by_id.json but missing from data/mafatih_full.json`);
    }
  }

  return {
    name: "citations",
    ok: errors.length === 0,
    errors,
    summary: `${sources.length} sources and ${totalCitations} citations across ${full.length} records verified`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = validateCitations();
  if (!res.ok) {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
  console.log(`[PASS] ${res.name}: ${res.summary}`);
}
