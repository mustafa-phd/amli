import test from "node:test";
import assert from "node:assert/strict";
import { loadAppSources } from "./helpers/app_sources.js";

const { html, css, js } = loadAppSources();

test("header .app-bar exposes sr-only H1 and calendar month title uses aria-live H2 with margin:0", () => {
  assert.match(
    html,
    /<header class="app-bar" id="appBar">\s*<h1 class="sr-only">مفاتيح الجنان<\/h1>/,
    "Expected visually hidden <h1 class=\"sr-only\">مفاتيح الجنان</h1> inside <header class=\"app-bar\">"
  );
  assert.match(
    html,
    /<h2[^>]*margin:0[^>]*id="calMonthTitle"[^>]*aria-live="polite"[^>]*>/,
    "Expected #calMonthTitle to be rendered as <h2> with margin:0 and aria-live=\"polite\""
  );
});

test("Location Center city and remote lists use native <ul>/<li> with aria-pressed buttons and sibling polite status elements", () => {
  assert.match(
    css,
    /\.loc-list\{list-style:none;margin:0;padding:2px;/,
    "Expected .loc-list to reset default list bullets, margin, and padding"
  );
  assert.match(
    js,
    /<div class="loc-empty" id="locRemoteEmpty" role="status" aria-live="polite" hidden><\/div>\s*<ul class="loc-list" id="locRemoteList" aria-label="نتائج البحث عبر الإنترنت" hidden><\/ul>/,
    "Expected #locRemoteList to be a native <ul> with sibling polite status element"
  );
  assert.match(
    js,
    /<div class="loc-empty" id="locCityStatus" role="status" aria-live="polite" hidden><\/div>\s*<ul class="loc-list" id="locCityList" aria-label="نتائج البحث عن المدن"><\/ul>/,
    "Expected #locCityList to be a native <ul> with sibling polite status element"
  );
  assert.ok(js.includes("function createLocationListItem("), "Expected shared helper for building <li><button> location rows");
  assert.ok(js.includes('btn.setAttribute("aria-pressed", String(Boolean(active)))'), "Expected aria-pressed on location list buttons");
  assert.ok(!html.includes('role="listbox"') && !js.includes('role="listbox"'), "Expected no ARIA listbox role on location lists");
  assert.ok(!html.includes('role="option"') && !js.includes('role="option"'), "Expected no ARIA option role on location buttons");
  assert.ok(js.includes('id="locQuickPicks" role="group"'), "Expected #locQuickPicks to retain role=\"group\"");
});

test("Hijri calendar uses native buttons with aria-pressed, aria-current, comma-separated Arabic aria-label, and aria-hidden spacers", () => {
  assert.match(
    html,
    /<div class="cal-grid" id="calGrid"><\/div>/,
    "Expected #calGrid without ARIA grid role"
  );
  assert.ok(!html.includes('role="gridcell"') && !js.includes('role="gridcell"'), "Expected no ARIA gridcell role on calendar cells");
  assert.ok(js.includes('empty.setAttribute("aria-hidden", "true")'), "Expected aria-hidden=\"true\" on .cal-cell.empty spacers");
  assert.ok(js.includes('cell.setAttribute("aria-pressed", String(isSel))'), "Expected aria-pressed on every .cal-cell button");
  assert.ok(js.includes('if (isToday) cell.setAttribute("aria-current", "date")'), "Expected aria-current=\"date\" on today cell");
  assert.ok(js.includes('cell.setAttribute("aria-label", labelParts.join("، "))'), "Expected comma-separated Arabic aria-label on every .cal-cell button");
  assert.ok(js.includes('prev.setAttribute("aria-pressed", "false")'), "Expected previous selected cell aria-pressed to reset to false on click");
  assert.ok(js.includes('cell.setAttribute("aria-pressed", "true")'), "Expected newly clicked cell aria-pressed to be set to true");
});
