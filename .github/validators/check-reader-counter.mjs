#!/usr/bin/env node
/**
 * Batch 9 Deliverable 2 Validator: Inline reader repetition counter pill & Tasbih bridge.
 */
import { isDirectExecution, readText } from "./lib/load-data.mjs";
import "../../assets/js/core-app.js";
import { extractArabicRepetitionTargets } from "../../assets/js/reader.js";

export async function validateReaderCounter() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const shellJs = readText("assets/js/shared-shell.js");
  const readerJs = readText("assets/js/reader.js");
  const tasbihJs = readText("assets/js/tracker-tasbih.js");
  const overlaysCss = readText("assets/css/overlays.css");

  for (const id of [
    "readerCounterBtn",
    "readerCounterStrip",
    "readerCounterTargets",
    "readerCounterTapBtn",
    "readerCounterUndoBtn",
    "readerCounterResetBtn",
    "readerFullTasbihBtn"
  ]) {
    assert(shellJs.includes(`id="${id}"`), `shared-shell.js must include #${id}`);
  }
  assert(!shellJs.includes("\u221E") && !readerJs.includes("\u221E"), "Reader counter must use Arabic 'مفتوح' rather than disallowed U+221E infinity symbol");
  assert(readerJs.includes("vibrateTasbih") && readerJs.includes("playTasbihSound") && readerJs.includes("recordWorshipDhikr"), "reader.js must reuse vibrateTasbih, playTasbihSound, and recordWorshipDhikr");
  assert(tasbihJs.includes('const readerView = $("#readerView")') && tasbihJs.includes("readerView.inert = true") && tasbihJs.includes("readerView.inert = false"), "tracker-tasbih.js must preserve #readerView.inert symmetry when opening/closing Tasbih over Reader");
  assert(overlaysCss.includes(".reader-counter-strip") && overlaysCss.includes(".reader-counter-tap"), "overlays.css must style .reader-counter-strip and .reader-counter-tap");

  // Runtime tests for extractArabicRepetitionTargets
  const t1 = extractArabicRepetitionTargets("يُقرأ هذا الدعاء 3 مرات ثم سبعين مرة ومائة مرة");
  assert(t1.includes(3) && t1.includes(70) && t1.includes(100) && t1.length <= 3, `Expected [3, 70, 100], got ${JSON.stringify(t1)}`);

  const t2 = extractArabicRepetitionTargets("قل سبحان الله ثلاثاً وثلاثين والحمد لله ٣٣ مرة والله أكبر أربعاً وثلاثين");
  assert(t2.includes(33) && t2.includes(34), `Expected 33 and 34 from Arabic-Indic and word cues, got ${JSON.stringify(t2)}`);

  const t3 = extractArabicRepetitionTargets("اقرأ 7 مرات في الصباح");
  assert(t3.length === 1 && t3[0] === 7, `Expected [7], got ${JSON.stringify(t3)}`);

  const t4 = extractArabicRepetitionTargets("دعاء عام بلا تكرار محدد");
  assert(Array.isArray(t4) && t4.length === 0, `Expected [], got ${JSON.stringify(t4)}`);

  return {
    name: "reader-counter",
    ok: errors.length === 0,
    summary: "Inline reader counter pill, Arabic repetition target extraction, and Reader->Tasbih inert bridge verified",
    errors
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateReaderCounter();
  if (!res.ok) {
    console.error("[FAIL] reader-counter:\n" + res.errors.join("\n"));
    process.exit(1);
  }
  console.log(`[PASS] reader-counter: ${res.summary}`);
}
