#!/usr/bin/env node
/**
 * Batch 9 Deliverable 3 Validator: Lazy Timetable .ics / .csv / text export.
 */
import { isDirectExecution, readText } from "./lib/load-data.mjs";
import {
  escapeIcsText,
  foldIcsLine,
  buildMonthlyTimetableIcs,
  buildMonthlyTimetableCsv,
  buildMonthlyTimetableShareText,
  buildUpcomingOccasionsIcs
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

  const tableData = {
    monthName: "رمضان",
    month: 9,
    year: 1447,
    rows: [
      {
        hijriDay: 1,
        civil: { year: 2026, month: 2, day: 19 },
        imsak: new Date(Date.UTC(2026, 1, 19, 2, 10, 0)),
        fajr: new Date(Date.UTC(2026, 1, 19, 2, 20, 0)),
        sunrise: new Date(Date.UTC(2026, 1, 19, 3, 45, 0)),
        dhuhr: new Date(Date.UTC(2026, 1, 19, 9, 15, 0)),
        maghrib: new Date(Date.UTC(2026, 1, 19, 14, 55, 0)),
        midnight: new Date(Date.UTC(2026, 1, 19, 20, 35, 0)),
        fasting: { type: "obligatory" }
      }
    ]
  };
  const meta = { cityLabel: "النجف الأشرف", methodLabel: "معهد ليفا - قم", timeZone: "Asia/Baghdad" };

  const ics = buildMonthlyTimetableIcs(tableData, meta);
  assert(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"), "ICS must start with BEGIN:VCALENDAR and end with END:VCALENDAR CRLF");
  assert(ics.includes("VERSION:2.0\r\n") && ics.includes("BEGIN:VEVENT\r\n") && ics.includes("DTSTART;VALUE=DATE:20260219\r\n") && ics.includes("END:VEVENT\r\n"), "ICS must contain valid VEVENT blocks");
  assert(ics.includes("METHOD:PUBLISH\r\n"), "ICS must include METHOD:PUBLISH");

  const csv = buildMonthlyTimetableCsv(tableData, meta);
  assert(csv.startsWith("\uFEFF"), "CSV must start with UTF-8 BOM for Arabic Excel compatibility");
  assert(csv.includes("صيام شهر رمضان") && csv.includes("2026-02-19"), "CSV must include row data");

  const shareText = buildMonthlyTimetableShareText(tableData, meta);
  assert(shareText.includes("رمضان") && shareText.includes("النجف الأشرف") && shareText.includes("فجر"), "Share text must include header and prayer times");

  const occIcs = buildUpcomingOccasionsIcs([
    { year: 1447, month: 12, day: 18, primaryTitle: "عيد الغدير الأغر", dateLabel: "18 ذو الحجة", gregDate: new Date(2026, 5, 4), count: 3 }
  ]);
  assert(occIcs.includes("BEGIN:VCALENDAR\r\n") && occIcs.includes("DTSTART;VALUE=DATE:20260604\r\n") && occIcs.includes("DTEND;VALUE=DATE:20260605\r\n"), "Occasions ICS must emit all-day DATE VEVENT");

  return {
    name: "timetable-export",
    ok: errors.length === 0,
    summary: "Lazy timetable-export.js (.ics RFC 5545 folding/escaping, UTF-8 BOM .csv, share text, occasions .ics, SW precache) verified",
    errors
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateTimetableExport();
  if (!res.ok) {
    console.error("[FAIL] timetable-export:\n" + res.errors.join("\n"));
    process.exit(1);
  }
  console.log(`[PASS] timetable-export: ${res.summary}`);
}
