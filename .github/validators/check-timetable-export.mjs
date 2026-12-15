#!/usr/bin/env node
/**
 * Batch 9 Deliverable 3 Validator: Lazy Calendar occasions .ics export.
 */
import { runCli, readText } from "./lib/load-data.mjs";
import {
  escapeIcsText,
  foldIcsLine,
  buildUpcomingOccasionsIcs,
  downloadOrShareExportFile
} from "../../assets/js/timetable-export.js";

export async function validateTimetableExport() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const swJs = readText("sw.js");
  const coreJs = readText("assets/js/core-app.js");
  const timesJs = readText("assets/js/pages/times.js");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const calendarHtml = readText("calendar.html");
  const exportJs = readText("assets/js/timetable-export.js");

  assert(
    !exportJs.includes("buildMonthlyTimetableIcs") &&
    !exportJs.includes("buildMonthlyTimetableCsv") &&
    !exportJs.includes("buildMonthlyTimetableShareText") &&
    !exportJs.includes("shareOrCopyTimetableText") &&
    !exportJs.includes("copyTextFallback"),
    "timetable-export.js must NOT retain removed monthly Imsakiyah export helpers or unused copyTextFallback import"
  );
  assert(typeof downloadOrShareExportFile === "function", "timetable-export.js must export downloadOrShareExportFile");

  const swVerMatch = swJs.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  const swVer = swVerMatch ? swVerMatch[1] : "";
  assert(Boolean(swVer) && swJs.includes(`./assets/js/timetable-export.js?v=${swVer}`), `sw.js CORE_ASSETS must precache ./assets/js/timetable-export.js?v=${swVer}`);
  assert(coreJs.includes("loadTimetableExportModule"), "core-app.js must export lazy loadTimetableExportModule");
  assert(
    !timesJs.includes("imsakiyahIcsBtn") &&
    !timesJs.includes("imsakiyahCsvBtn") &&
    !timesJs.includes("imsakiyahShareBtn") &&
    !timesJs.includes("loadTimetableExportModule"),
    "times.js must NOT render or wire removed Imsakiyah export buttons"
  );
  assert(calendarHtml.includes('id="upcomingOccExportIcsBtn"') && calendarJs.includes("upcomingOccExportIcsBtn"), "calendar.html & calendar.js must wire #upcomingOccExportIcsBtn");

  // Lazy-loading guardrail: never modulepreloaded in HTML
  for (const htmlFile of ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"]) {
    assert(!readText(htmlFile).includes("timetable-export.js"), `${htmlFile} must NOT statically preload timetable-export.js`);
  }

  // Runtime checks for ICS, CSV, Share text, and Upcoming Occasions ICS
  assert(escapeIcsText("a,b;c\\d\ne") === "a\\,b\\;c\\\\d\\ne", "escapeIcsText must escape RFC 5545 special chars");

  const longLine = "SUMMARY:" + "أ".repeat(50);
  const folded = foldIcsLine(longLine);
  assert(folded.includes("\r\n "), "foldIcsLine must fold lines exceeding 75 UTF-8 octets with CRLF+SPACE");
  for (const seg of folded.split("\r\n")) {
    assert(Buffer.byteLength(seg, "utf8") <= 75, `Folded ICS line exceeded 75 octets: ${Buffer.byteLength(seg, "utf8")}`);
  }

  const occIcs = buildUpcomingOccasionsIcs([
    { year: 1447, month: 12, day: 18, primaryTitle: "عيد الغدير الأغر", dateLabel: "18 ذو الحجة", gregDate: new Date(2026, 5, 4), count: 3 }
  ]);
  assert(occIcs.startsWith("BEGIN:VCALENDAR\r\n") && occIcs.endsWith("END:VCALENDAR\r\n"), "Occasions ICS must start with BEGIN:VCALENDAR and end with END:VCALENDAR CRLF");
  assert(occIcs.includes("VERSION:2.0\r\n") && occIcs.includes("METHOD:PUBLISH\r\n"), "Occasions ICS must include VERSION:2.0 and METHOD:PUBLISH");
  assert(occIcs.includes("BEGIN:VEVENT\r\n") && occIcs.includes("DTSTART;VALUE=DATE:20260604\r\n") && occIcs.includes("DTEND;VALUE=DATE:20260605\r\n") && occIcs.includes("END:VEVENT\r\n"), "Occasions ICS must emit all-day DATE VEVENT");

  return {
    name: "timetable-export",
    ok: errors.length === 0,
    summary: "Lazy timetable-export.js (RFC 5545 folding/escaping, Calendar occasions .ics, SW precache, dead monthly exports removed) verified",
    errors
  };
}

await runCli(import.meta.url, validateTimetableExport);
