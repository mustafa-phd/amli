import test from "node:test";
import assert from "node:assert/strict";
import { readAppSources } from "./helpers/test_env.js";
import { buildAccessibleButtonLabel } from "../js/state.js";
import { getCompletionAriaLabel } from "../js/main.js";

const { mainJs: MAIN_JS, trackerTasbihJs: TRACKER_JS } = readAppSources();

function loadLabelHelpers() {
  assert.equal(typeof buildAccessibleButtonLabel, "function", "Expected buildAccessibleButtonLabel function");
  assert.equal(typeof getCompletionAriaLabel, "function", "Expected getCompletionAriaLabel function");
  return { buildAccessibleButtonLabel, getCompletionAriaLabel };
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
    MAIN_JS.includes('buildAccessibleButtonLabel(\n      ["أعمال مفاتيح", countStr],'),
    "Expected .w-drawer-toggle to build aria-label via buildAccessibleButtonLabel"
  );
  assert.ok(
    MAIN_JS.includes('refs.drawerToggleBtn.setAttribute("aria-label", toggleAriaLabel)'),
    "Expected .w-drawer-toggle to set aria-label idempotently"
  );

  const prayerBlockMatch = TRACKER_JS.match(/btn\.className = "tracker-prayer-btn sl";[\s\S]*?obGrid\.appendChild\(btn\);/);
  assert.ok(prayerBlockMatch, "Expected .tracker-prayer-btn rendering block in js/tracker-tasbih.js");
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
    TRACKER_JS.includes('const presetAria = buildAccessibleButtonLabel([p.name, p.shortTag], "اختيار صيغة التسبيح");'),
    "Expected .tasbih-preset-btn to build aria-label via buildAccessibleButtonLabel"
  );
  assert.ok(
    TRACKER_JS.includes('aria-pressed="${active}" aria-label="${presetAria}"'),
    "Expected .tasbih-preset-btn template to apply presetAria"
  );
});

test("getCompletionAriaLabel is preserved for icon-only .card-check-btn and .tracker-nafila-btn controls", () => {
  const { getCompletionAriaLabel } = loadLabelHelpers();
  assert.equal(getCompletionAriaLabel("صلاة الصبح", false), "تحديد «صلاة الصبح» كمكتمل");
  assert.equal(getCompletionAriaLabel("صلاة الصبح", true), "إلغاء إكمال «صلاة الصبح»");

  assert.ok(MAIN_JS.includes('refs.chkBtn.setAttribute("aria-label", chkAriaLabel)'), "Expected .card-check-btn to preserve aria-label");
  assert.ok(
    TRACKER_JS.includes('btn.className = "tracker-nafila-btn sl";') &&
    TRACKER_JS.includes('btn.setAttribute("aria-label", getCompletionAriaLabel(st.name, prog.done));'),
    "Expected .tracker-nafila-btn to preserve getCompletionAriaLabel"
  );
});
