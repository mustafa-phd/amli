import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const INDEX_HTML = fs.readFileSync(path.join(REPO_ROOT, "index.html"), "utf8");

function extractInlineAppScript(html) {
  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(matches.length >= 1, "Expected app inline script in index.html");
  return matches[matches.length - 1][1];
}

function loadLabelHelpers() {
  const scriptSrc = extractInlineAppScript(INDEX_HTML);
  const startIdx = scriptSrc.indexOf("function getCompletionAriaLabel(");
  const endIdx = scriptSrc.indexOf("/* Daily Worship Completion Log");
  assert.ok(startIdx !== -1 && endIdx !== -1 && endIdx > startIdx, "Could not locate ARIA label helper block");
  const helperBlock = scriptSrc.slice(startIdx, endIdx);
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(helperBlock, sandbox);
  assert.equal(typeof sandbox.buildAccessibleButtonLabel, "function", "Expected buildAccessibleButtonLabel function");
  assert.equal(typeof sandbox.getCompletionAriaLabel, "function", "Expected getCompletionAriaLabel function");
  return sandbox;
}

test("buildAccessibleButtonLabel places Arabic visible text and numerals verbatim at the start before contextSuffix", () => {
  const { buildAccessibleButtonLabel } = loadLabelHelpers();

  assert.equal(
    buildAccessibleButtonLabel(["أعمال مفاتيح", "12"], "لوقت صلاة الصبح"),
    "أعمال مفاتيح 12 — لوقت صلاة الصبح"
  );
  assert.equal(
    buildAccessibleButtonLabel(["الفجر", "05:12 ص"], "تحديد كمكتمل"),
    "الفجر 05:12 ص — تحديد كمكتمل"
  );
  assert.equal(
    buildAccessibleButtonLabel(["الفجر", "05:12 ص"], "إلغاء الإكمال"),
    "الفجر 05:12 ص — إلغاء الإكمال"
  );
  assert.equal(
    buildAccessibleButtonLabel(["تسبيح الزهراء", "100"], "اختيار صيغة التسبيح"),
    "تسبيح الزهراء 100 — اختيار صيغة التسبيح"
  );
  assert.equal(
    buildAccessibleButtonLabel(["الاستغفار ٧٠", "70"], "اختيار صيغة التسبيح"),
    "الاستغفار ٧٠ 70 — اختيار صيغة التسبيح"
  );
  assert.equal(
    buildAccessibleButtonLabel([0, "من 34", "اضغط للتسبيح"], "تسبيح الله أكبر"),
    "0 من 34 اضغط للتسبيح — تسبيح الله أكبر"
  );
});

test("buildAccessibleButtonLabel normalizes whitespace and handles empty, null, or missing parts safely", () => {
  const { buildAccessibleButtonLabel } = loadLabelHelpers();

  assert.equal(
    buildAccessibleButtonLabel(["  أعمال   مفاتيح  ", null, undefined, "", "   ", 5], "  لوقت   الظهر  "),
    "أعمال مفاتيح 5 — لوقت الظهر"
  );
  assert.equal(
    buildAccessibleButtonLabel(["ذكر حر", "حر"], ""),
    "ذكر حر حر"
  );
  assert.equal(
    buildAccessibleButtonLabel(["ذكر حر", "حر"], "   "),
    "ذكر حر حر"
  );
  assert.equal(
    buildAccessibleButtonLabel(["ذكر حر", "حر"]),
    "ذكر حر حر"
  );
  assert.equal(
    buildAccessibleButtonLabel([], "اختيار صيغة التسبيح"),
    "اختيار صيغة التسبيح"
  );
  assert.equal(
    buildAccessibleButtonLabel([null, "   "], ""),
    ""
  );
  assert.equal(
    buildAccessibleButtonLabel("  صلاة الظهر  ", "تحديد كمكتمل"),
    "صلاة الظهر — تحديد كمكتمل"
  );
});

test(".w-drawer-toggle, .tracker-prayer-btn, and .tasbih-preset-btn route aria-label through buildAccessibleButtonLabel", () => {
  assert.ok(
    INDEX_HTML.includes('buildAccessibleButtonLabel(\n      ["أعمال مفاتيح", countStr],'),
    "Expected .w-drawer-toggle to build aria-label via buildAccessibleButtonLabel"
  );
  assert.ok(
    INDEX_HTML.includes('refs.drawerToggleBtn.setAttribute("aria-label", toggleAriaLabel)'),
    "Expected .w-drawer-toggle to set aria-label idempotently"
  );

  const prayerBlockMatch = INDEX_HTML.match(/btn\.className = "tracker-prayer-btn sl";[\s\S]*?obGrid\.appendChild\(btn\);/);
  assert.ok(prayerBlockMatch, "Expected .tracker-prayer-btn rendering block in index.html");
  const prayerBlock = prayerBlockMatch[0];
  assert.ok(
    prayerBlock.includes('buildAccessibleButtonLabel([shortLabel, timeStr], prog.done ? "إلغاء الإكمال" : "تحديد كمكتمل")'),
    "Expected .tracker-prayer-btn to build aria-label via buildAccessibleButtonLabel"
  );
  assert.ok(
    prayerBlock.includes('btn.setAttribute("aria-pressed", String(prog.done))'),
    "Expected aria-pressed to remain synchronized on .tracker-prayer-btn"
  );

  assert.ok(
    INDEX_HTML.includes('const presetAria = buildAccessibleButtonLabel([p.name, p.shortTag], "اختيار صيغة التسبيح");'),
    "Expected .tasbih-preset-btn to build aria-label via buildAccessibleButtonLabel"
  );
  assert.ok(
    INDEX_HTML.includes('aria-pressed="${active}" aria-label="${presetAria}"'),
    "Expected .tasbih-preset-btn template to apply presetAria"
  );
});

test("getCompletionAriaLabel is preserved for icon-only .card-check-btn and .tracker-nafila-btn controls", () => {
  const { getCompletionAriaLabel } = loadLabelHelpers();
  assert.equal(getCompletionAriaLabel("صلاة الصبح", false), "تحديد «صلاة الصبح» كمكتمل");
  assert.equal(getCompletionAriaLabel("صلاة الصبح", true), "إلغاء إكمال «صلاة الصبح»");

  assert.ok(INDEX_HTML.includes('refs.chkBtn.setAttribute("aria-label", chkAriaLabel)'), "Expected .card-check-btn to preserve aria-label");
  assert.ok(
    INDEX_HTML.includes('btn.className = "tracker-nafila-btn sl";') &&
    INDEX_HTML.includes('btn.setAttribute("aria-label", getCompletionAriaLabel(st.name, prog.done));'),
    "Expected .tracker-nafila-btn to preserve getCompletionAriaLabel"
  );
});
