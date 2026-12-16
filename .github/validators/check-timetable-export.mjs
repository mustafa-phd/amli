#!/usr/bin/env node
/**
 * Orphaned Export & Hijri Tools Removal Validator (v230).
 * Verifies that orphaned assets/js/timetable-export.js and assets/js/hijri-tools.js
 * remain deleted and have zero dangling references across sw.js, JS modules, and HTML pages.
 */
import fs from "node:fs";
import { runCli, readText, repoPath, createAssert, HTML_PAGES } from "./lib/load-data.mjs";

export async function validateTimetableExport() {
  const { errors, assert } = createAssert();

  const swJs = readText("sw.js");
  const coreJs = readText("assets/js/core-app.js");
  const timesJs = readText("assets/js/pages/times.js");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const calendarHtml = readText("calendar.html");

  // Orphaned modules must remain deleted
  assert(!fs.existsSync(repoPath("assets/js/timetable-export.js")), "Orphaned assets/js/timetable-export.js must remain deleted");
  assert(!fs.existsSync(repoPath("assets/js/hijri-tools.js")), "Orphaned assets/js/hijri-tools.js must remain deleted");

  // Zero dangling references in sw.js, core-app.js, times.js, calendar.js, and HTML pages
  assert(!swJs.includes("timetable-export.js"), "sw.js must not reference deleted timetable-export.js");
  assert(!swJs.includes("hijri-tools.js"), "sw.js must not reference deleted hijri-tools.js");
  assert(!coreJs.includes("loadTimetableExportModule"), "core-app.js must not export unused loadTimetableExportModule");
  assert(!coreJs.includes("timetable-export.js"), "core-app.js must not import deleted timetable-export.js");
  assert(!coreJs.includes("getDateCompletedCount"), "core-app.js must not retain unused getDateCompletedCount");
  assert(
    !timesJs.includes("imsakiyahIcsBtn") &&
    !timesJs.includes("imsakiyahCsvBtn") &&
    !timesJs.includes("imsakiyahShareBtn") &&
    !timesJs.includes("loadTimetableExportModule"),
    "times.js must NOT render or wire removed Imsakiyah export buttons"
  );
  assert(!calendarHtml.includes('id="upcomingOccExportIcsBtn"') && !calendarJs.includes("upcomingOccExportIcsBtn"), "calendar.html & calendar.js must NOT render removed #upcomingOccExportIcsBtn");

  for (const htmlFile of HTML_PAGES) {
    const html = htmlFile === "calendar.html" ? calendarHtml : readText(htmlFile);
    assert(!html.includes("timetable-export.js"), `${htmlFile} must NOT reference deleted timetable-export.js`);
    assert(!html.includes("hijri-tools.js"), `${htmlFile} must NOT reference deleted hijri-tools.js`);
  }

  return {
    name: "timetable-export",
    ok: errors.length === 0,
    errors,
    summary: "Orphaned timetable-export.js & hijri-tools.js removal verified (0 dangling references)"
  };
}

await runCli(import.meta.url, validateTimetableExport);
