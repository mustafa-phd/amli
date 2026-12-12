import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

test("header .app-bar exposes visible brand H1 and calendar month title uses H2", () => {
  assert.match(
    html,
    /<header class="app-bar" id="appBar">[\s\S]*?<h1 class="app-brand-title">مفاتيح الجنان<\/h1>/,
    "Expected visible <h1 class=\"app-brand-title\">مفاتيح الجنان</h1> inside <header class=\"app-bar\">"
  );
  assert.match(
    html,
    /<h2[^>]*id="calMonthTitle"[^>]*>/,
    "Expected #calMonthTitle to be rendered as <h2>"
  );
});

test("Location Center city and remote lists use ARIA listbox/option with sibling status elements", () => {
  assert.match(
    html,
    /<div class="loc-empty" id="locRemoteEmpty" role="status" hidden><\/div>\s*<div class="loc-list" id="locRemoteList" role="listbox"/,
    "Expected #locRemoteList to use role=\"listbox\" with sibling role=\"status\" empty element"
  );
  assert.match(
    html,
    /<div class="loc-empty" id="locCityStatus" role="status" hidden><\/div>\s*<div class="loc-list" id="locCityList" role="listbox"/,
    "Expected #locCityList to use role=\"listbox\" with sibling role=\"status\" status element"
  );
  assert.ok(html.includes('btn.setAttribute("role", "option")'), "Expected option role on city/place buttons");
  assert.ok(html.includes('btn.setAttribute("aria-selected", String(active))'), "Expected aria-selected on options");
  assert.ok(html.includes("function bindListboxKeyboard(listboxEl)"), "Expected shared listbox keyboard handler");
  assert.ok(html.includes('id="locQuickPicks" role="group"'), "Expected #locQuickPicks to retain role=\"group\"");
});

test("Hijri calendar uses ARIA grid/row/columnheader/gridcell semantics with explicit 7-column rows and RTL keyboard navigation", () => {
  assert.match(
    html,
    /<div class="cal-grid" id="calGrid" role="grid" aria-labelledby="calMonthTitle"><\/div>/,
    "Expected #calGrid to declare role=\"grid\" and aria-labelledby=\"calMonthTitle\""
  );
  assert.ok(
    html.includes(".cal-row{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}"),
    "Expected explicit 7-column CSS grid rows on .cal-row instead of display:contents"
  );
  assert.ok(html.includes('el.setAttribute("role", "columnheader")'), "Expected role=\"columnheader\" on weekday headers");
  assert.ok(html.includes('cell.setAttribute("role", "gridcell")'), "Expected role=\"gridcell\" on date cells");
  assert.ok(html.includes('cell.setAttribute("aria-selected", String(isSel))'), "Expected aria-selected on date cells");
  assert.ok(html.includes('if (isToday) cell.setAttribute("aria-current", "date")'), "Expected aria-current=\"date\" on today cell");
  assert.ok(html.includes("function bindCalendarGridKeyboard(grid)"), "Expected 2D RTL keyboard controller for #calGrid");
});
