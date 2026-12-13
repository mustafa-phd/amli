import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

test(".w-drawer-toggle derives accessible name from visible text with .sr-only station context", () => {
  assert.match(
    html,
    /<span class="w-drawer-toggle-label">أعمال مفاتيح<\/span>\s*<span class="w-drawer-count"><\/span>\s*<\/span>\s*<span class="sr-only w-drawer-sr-context"><\/span>/,
    "Expected .w-drawer-toggle to append .sr-only.w-drawer-sr-context after visible label and count"
  );
  assert.ok(
    html.includes('const srContext = st && st.name ? `لوقت ${st.name}` : "";'),
    "Expected idempotent .sr-only station context update on .w-drawer-toggle"
  );
  assert.ok(
    !html.includes('refs.drawerToggleBtn.setAttribute("aria-label"'),
    "Expected no aria-label override on .w-drawer-toggle"
  );
});

test(".tasbih-preset-btn derives accessible name from visible preset name and tag without aria-label override", () => {
  assert.ok(
    html.includes('class="tasbih-preset-btn sl" data-tasbih-preset="${p.id}" aria-pressed="${active}"><span>${p.name}</span> <span class="tasbih-preset-tag">${p.shortTag}</span></button>'),
    "Expected .tasbih-preset-btn to omit aria-label and separate visible name and shortTag with a space"
  );
  assert.ok(
    !html.includes('aria-label="اختيار ${p.name}"'),
    "Expected no aria-label override on .tasbih-preset-btn"
  );
});

test(".tracker-prayer-btn derives accessible name from visible name/time with .sr-only context and preserves aria-pressed", () => {
  const prayerBlockMatch = html.match(/btn\.className = "tracker-prayer-btn sl";[\s\S]*?obGrid\.appendChild\(btn\);/);
  assert.ok(prayerBlockMatch, "Expected .tracker-prayer-btn rendering block in index.html");
  const prayerBlock = prayerBlockMatch[0];
  assert.ok(!prayerBlock.includes('setAttribute("aria-label"'), "Expected no aria-label override on .tracker-prayer-btn");
  assert.ok(prayerBlock.includes('btn.setAttribute("aria-pressed", String(prog.done))'), "Expected aria-pressed on .tracker-prayer-btn");
  assert.ok(prayerBlock.includes('<span class="sr-only">تبديل إتمام الصلاة</span>'), "Expected .sr-only completion context on .tracker-prayer-btn");
});

test("getCompletionAriaLabel is preserved for icon-only .card-check-btn and .tracker-nafila-btn controls", () => {
  assert.ok(html.includes("function getCompletionAriaLabel(name, done)"), "Expected getCompletionAriaLabel helper to remain defined");
  assert.ok(html.includes('refs.chkBtn.setAttribute("aria-label", chkAriaLabel)'), "Expected .card-check-btn to preserve aria-label");
  assert.ok(
    html.includes('btn.className = "tracker-nafila-btn sl";') &&
    html.includes('btn.setAttribute("aria-label", getCompletionAriaLabel(st.name, prog.done));'),
    "Expected .tracker-nafila-btn to preserve getCompletionAriaLabel"
  );
});
