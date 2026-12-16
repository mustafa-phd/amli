#!/usr/bin/env node
/**
 * Batch 9 Deliverable 3 Validator: Lazy Calendar occasions .ics export.
 */
import { runCli, readText, createAssert, HTML_PAGES } from "./lib/load-data.mjs";
import {
  escapeIcsText,
  foldIcsLine,
  buildUpcomingOccasionsIcs,
  downloadOrShareExportFile
} from "../../assets/js/timetable-export.js";
import { getUpcomingAnnualOccasions } from "../../assets/js/hijri-tools.js";

export async function validateTimetableExport() {
  const { errors, assert } = createAssert();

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
  assert(
    Boolean(swVer) && !/timetable-export\.js\?v=/.test(swJs),
    "sw.js must not precache timetable-export.js with a mismatched ?v= query string (core-app.js imports unversioned ./timetable-export.js)"
  );
  assert(coreJs.includes("loadTimetableExportModule"), "core-app.js must export lazy loadTimetableExportModule");
  assert(
    !timesJs.includes("imsakiyahIcsBtn") &&
    !timesJs.includes("imsakiyahCsvBtn") &&
    !timesJs.includes("imsakiyahShareBtn") &&
    !timesJs.includes("loadTimetableExportModule"),
    "times.js must NOT render or wire removed Imsakiyah export buttons"
  );
  assert(!calendarHtml.includes('id="upcomingOccExportIcsBtn"') && !calendarJs.includes("upcomingOccExportIcsBtn"), "calendar.html & calendar.js must NOT render removed #upcomingOccExportIcsBtn");

  // Lazy-loading guardrail: never modulepreloaded in HTML
  for (const htmlFile of HTML_PAGES) {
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
    { year: 1447, month: 12, day: 18, primaryTitle: "عيد الغدير الأغر", dateLabel: "18 ذو الحجة", gregDate: new Date(2026, 5, 4), count: 3 },
    { year: 1447, month: 9, day: 23, primaryTitle: "ليلة القدر الثالثة والعشرين", dateLabel: "23 رمضان", gregDate: new Date(2026, 2, 13), isEveOnly: true, count: 8 }
  ]);
  assert(occIcs.startsWith("BEGIN:VCALENDAR\r\n") && occIcs.endsWith("END:VCALENDAR\r\n"), "Occasions ICS must start with BEGIN:VCALENDAR and end with END:VCALENDAR CRLF");
  assert(occIcs.includes("VERSION:2.0\r\n") && occIcs.includes("METHOD:PUBLISH\r\n"), "Occasions ICS must include VERSION:2.0 and METHOD:PUBLISH");
  assert(occIcs.includes("BEGIN:VEVENT\r\n") && occIcs.includes("DTSTART;VALUE=DATE:20260604\r\n") && occIcs.includes("DTEND;VALUE=DATE:20260605\r\n") && occIcs.includes("END:VEVENT\r\n"), "Occasions ICS must emit all-day DATE VEVENT");
  assert(occIcs.includes("DTSTART;VALUE=DATE:20260312\r\n") && occIcs.includes("DTEND;VALUE=DATE:20260313\r\n"), "Nocturnal-only eve occasions must export on preceding Gregorian sunset eve date");

  const fakeDataById = new Map([
    [211, { id: 211, title: "خواص ماء نيسان", type: "أعمال ومناسك" }],
    [164, { id: 164, title: "دعاء الليلة الثالثة والعشرين من رمضان", type: "أدعية" }]
  ]);
  const fakeBuckets = {
    hijri: { "9-23": { eve_after_sunset: [164], daytime: [] } },
    solar_range: { "4-14..5-13": { eve_after_sunset: [], daytime: [211] } }
  };
  const upcomingSolar = getUpcomingAnnualOccasions(
    { year: 1447, month: 9, day: 20 },
    fakeBuckets,
    fakeDataById,
    {
      limit: 6,
      hijriToGregorianFn: (y, m, d) => new Date(2026, 2, 10 + (d - 20)),
      gregorianKeyToHijriKeyFn: iso => (iso === "2026-04-14" ? "1447-10-26" : "1447-9-20")
    }
  );
  const qadrOcc = upcomingSolar.find(o => o.month === 9 && o.day === 23);
  const nisanOcc = upcomingSolar.find(o => o.itemIds.includes(211));
  assert(Boolean(qadrOcc && qadrOcc.isEveOnly === true), "getUpcomingAnnualOccasions must mark eve-only occasions with isEveOnly=true");
  assert(Boolean(nisanOcc && nisanOcc.month === 10 && nisanOcc.day === 26), "getUpcomingAnnualOccasions must include solar_range buckets (Nisan water 4-14..5-13)");

  // Mixed eve-and-day occasions: nocturnal-titled primary shifts back 1 civil day; daytime-titled stays on civil date (v179)
  const mixedDataById = new Map([
    [301, { id: 301, title: "ليلة النصف من شعبان", type: "أعمال ومناسك" }],
    [302, { id: 302, title: "أعمال يوم النصف من شعبان", type: "أدعية" }],
    [303, { id: 303, title: "أعمال اليوم الأول من ذي الحجة", type: "أعمال ومناسك" }],
    [304, { id: 304, title: "دعاء الليلة الأولى من ذي الحجة", type: "أدعية" }]
  ]);
  const mixedBuckets = {
    hijri: {
      "8-15": { eve_after_sunset: [301], daytime: [302] },
      "12-1": { eve_after_sunset: [304], daytime: [303] }
    }
  };
  const mixedUpcoming = getUpcomingAnnualOccasions({ year: 1447, month: 8, day: 1 }, mixedBuckets, mixedDataById, { limit: 6 });
  const shaban15 = mixedUpcoming.find(o => o.month === 8 && o.day === 15);
  const dhulHijjah1 = mixedUpcoming.find(o => o.month === 12 && o.day === 1);
  assert(Boolean(shaban15 && shaban15.isEveOnly === false && shaban15.isPrimaryEve === true), "Mixed nocturnal-titled occasion (15 Sha'ban) must set isPrimaryEve=true and isEveOnly=false");
  assert(Boolean(dhulHijjah1 && dhulHijjah1.isEveOnly === false && dhulHijjah1.isPrimaryEve === false), "Mixed daytime-titled occasion (1 Dhu al-Hijjah) must set isPrimaryEve=false");
  const mixedIcs = buildUpcomingOccasionsIcs([
    { ...shaban15, gregDate: new Date(2026, 1, 4) },
    { ...dhulHijjah1, gregDate: new Date(2026, 4, 18) }
  ]);
  assert(
    mixedIcs.includes("DTSTART;VALUE=DATE:20260203\r\nDTEND;VALUE=DATE:20260204\r\n"),
    "Mixed nocturnal-titled occasion must export on preceding Gregorian sunset eve (20260203)"
  );
  assert(
    mixedIcs.includes("DTSTART;VALUE=DATE:20260518\r\nDTEND;VALUE=DATE:20260519\r\n"),
    "Mixed daytime-titled occasion must stay on its daytime Gregorian date (20260518)"
  );

  return {
    name: "timetable-export",
    ok: errors.length === 0,
    summary: "Lazy timetable-export.js (RFC 5545 folding/escaping, Calendar occasions .ics, SW precache, dead monthly exports removed) verified",
    errors
  };
}

await runCli(import.meta.url, validateTimetableExport);
