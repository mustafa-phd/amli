// Lazy ES module: timetable-export
// Pure client-side RFC 5545 (.ics), UTF-8 BOM (.csv), and Arabic text export for Imsakiyah & Hijri occasions.
import { copyTextFallback } from "./state.js";

const ICS_CRLF = "\r\n";

function escapeIcsText(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function foldIcsLine(line) {
  const str = String(line ?? "");
  const encoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
  if (!encoder) {
    if (str.length <= 75) return str;
    const chunks = [];
    for (let i = 0; i < str.length; i += 74) {
      chunks.push((i === 0 ? "" : " ") + str.slice(i, i + 74));
    }
    return chunks.join(ICS_CRLF);
  }
  const maxBytesFirst = 75;
  const maxBytesCont = 74; // leading space takes 1 octet
  if (encoder.encode(str).length <= maxBytesFirst) return str;
  const out = [];
  let cur = "";
  let curBytes = 0;
  let limit = maxBytesFirst;
  for (const ch of str) {
    const chBytes = encoder.encode(ch).length;
    if (cur && curBytes + chBytes > limit) {
      out.push(cur);
      cur = " " + ch;
      curBytes = 1 + chBytes;
      limit = maxBytesCont + 1;
    } else {
      cur += ch;
      curBytes += chBytes;
    }
  }
  if (cur) out.push(cur);
  return out.join(ICS_CRLF);
}

function pad2(n) {
  return String(Math.trunc(Number(n) || 0)).padStart(2, "0");
}

function formatIcsDateValue(year, month, day) {
  const y = String(Math.trunc(Number(year) || 1970)).padStart(4, "0");
  return `${y}${pad2(month)}${pad2(day)}`;
}

function addOneCivilDay(year, month, day) {
  const dt = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + 1));
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate()
  };
}

function formatIcsUtcStamp(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return (
    String(d.getUTCFullYear()).padStart(4, "0") +
    pad2(d.getUTCMonth() + 1) +
    pad2(d.getUTCDate()) +
    "T" +
    pad2(d.getUTCHours()) +
    pad2(d.getUTCMinutes()) +
    pad2(d.getUTCSeconds()) +
    "Z"
  );
}

function defaultFormatTime(date, timeZone) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "--:--";
  try {
    const opts = { hour: "2-digit", minute: "2-digit", hour12: true };
    if (timeZone) opts.timeZone = timeZone;
    return new Intl.DateTimeFormat("ar", opts).format(date);
  } catch {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }
}

function formatRowFastingLabel(fasting) {
  if (!fasting || typeof fasting !== "object") return "";
  if (fasting.type === "obligatory") return "صيام شهر رمضان";
  if (fasting.reason) return `صيام مستحب (${fasting.reason})`;
  return "صيام مستحب";
}

function escapeCsvCell(value) {
  const str = String(value ?? "");
  return `"${str.replace(/"/g, '""')}"`;
}

function buildIcsCalendar(calName, events, now = new Date()) {
  const dtstamp = formatIcsUtcStamp(now);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Amli//Mafatih Al-Jinan//AR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calName || "مفاتيح الجنان")}`
  ];

  for (const ev of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${ev.uid}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`DTSTART;VALUE=DATE:${ev.dtStart}`);
    lines.push(`DTEND;VALUE=DATE:${ev.dtEnd}`);
    lines.push(`SUMMARY:${escapeIcsText(ev.summary)}`);
    if (ev.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    }
    if (ev.location) {
      lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join(ICS_CRLF) + ICS_CRLF;
}

function buildMonthlyTimetableIcs(tableData, meta = {}) {
  const rows = tableData && Array.isArray(tableData.rows) ? tableData.rows : [];
  const monthName = (tableData && tableData.monthName) || "";
  const year = (tableData && tableData.year) || "";
  const month = (tableData && tableData.month) || "";
  const cityLabel = meta.cityLabel || "";
  const methodLabel = meta.methodLabel || "";
  const timeZone = meta.timeZone || "";
  const fmt = typeof meta.formatTime === "function"
    ? d => meta.formatTime(d)
    : d => defaultFormatTime(d, timeZone);

  const calName = `إمساكية ${monthName} ${year} هـ${cityLabel ? ` - ${cityLabel}` : ""}`;
  const events = [];

  for (const row of rows) {
    if (!row || !row.civil) continue;
    const { year: gy, month: gm, day: gd } = row.civil;
    const nextCivil = addOneCivilDay(gy, gm, gd);
    const fastingLabel = formatRowFastingLabel(row.fasting);
    const descParts = [
      `التاريخ الهجري: ${row.hijriDay} ${monthName} ${year} هـ`,
      `الإمساك: ${fmt(row.imsak)}`,
      `الفجر: ${fmt(row.fajr)}`,
      `الشروق: ${fmt(row.sunrise)}`,
      `الظهر: ${fmt(row.dhuhr)}`,
      `المغرب: ${fmt(row.maghrib)}`,
      `منتصف الليل: ${fmt(row.midnight)}`
    ];
    if (fastingLabel) descParts.push(`الصيام: ${fastingLabel}`);
    if (methodLabel) descParts.push(`طريقة الحساب: ${methodLabel}`);

    events.push({
      uid: `amli-imsakiyah-${year}-${pad2(month)}-${pad2(row.hijriDay)}@amli.app`,
      dtStart: formatIcsDateValue(gy, gm, gd),
      dtEnd: formatIcsDateValue(nextCivil.year, nextCivil.month, nextCivil.day),
      summary: `إمساكية ${row.hijriDay} ${monthName}${fastingLabel ? ` - ${fastingLabel}` : ""}`,
      description: descParts.join("\n"),
      location: cityLabel
    });
  }

  return buildIcsCalendar(calName, events, meta.now);
}

function buildMonthlyTimetableCsv(tableData, meta = {}) {
  const rows = tableData && Array.isArray(tableData.rows) ? tableData.rows : [];
  const monthName = (tableData && tableData.monthName) || "";
  const year = (tableData && tableData.year) || "";
  const timeZone = meta.timeZone || "";
  const fmt = typeof meta.formatTime === "function"
    ? d => meta.formatTime(d)
    : d => defaultFormatTime(d, timeZone);

  const headers = [
    "اليوم الهجري",
    "التاريخ الميلادي",
    "الإمساك",
    "الفجر",
    "الشروق",
    "الظهر",
    "المغرب",
    "منتصف الليل",
    "الصيام"
  ];
  const lines = [headers.map(escapeCsvCell).join(",")];

  for (const row of rows) {
    if (!row) continue;
    const hijriLabel = `${row.hijriDay} ${monthName} ${year} هـ`;
    const gregLabel = row.civil
      ? `${row.civil.year}-${pad2(row.civil.month)}-${pad2(row.civil.day)}`
      : "";
    const cells = [
      hijriLabel,
      gregLabel,
      fmt(row.imsak),
      fmt(row.fajr),
      fmt(row.sunrise),
      fmt(row.dhuhr),
      fmt(row.maghrib),
      fmt(row.midnight),
      formatRowFastingLabel(row.fasting)
    ];
    lines.push(cells.map(escapeCsvCell).join(","));
  }

  return "\uFEFF" + lines.join(ICS_CRLF) + ICS_CRLF;
}

function buildMonthlyTimetableShareText(tableData, meta = {}) {
  const rows = tableData && Array.isArray(tableData.rows) ? tableData.rows : [];
  const monthName = (tableData && tableData.monthName) || "";
  const year = (tableData && tableData.year) || "";
  const cityLabel = meta.cityLabel || "";
  const methodLabel = meta.methodLabel || "";
  const tzLabel = meta.tzLabel || meta.timeZone || "";
  const timeZone = meta.timeZone || "";
  const fmt = typeof meta.formatTime === "function"
    ? d => meta.formatTime(d)
    : d => defaultFormatTime(d, timeZone);

  const headerLines = [
    `إمساكية شهر ${monthName} ${year} هـ`,
    cityLabel ? `المدينة: ${cityLabel}` : "",
    methodLabel ? `طريقة الحساب: ${methodLabel}` : "",
    tzLabel ? `المنطقة الزمنية: ${tzLabel}` : "",
    ""
  ].filter((line, idx, arr) => line !== "" || idx === arr.length - 1);

  const bodyLines = rows.map(row => {
    const fastingLabel = formatRowFastingLabel(row.fasting);
    const suffix = fastingLabel ? ` [${fastingLabel}]` : "";
    return `${row.hijriDay} ${monthName}: إمساك ${fmt(row.imsak)} | فجر ${fmt(row.fajr)} | شروق ${fmt(row.sunrise)} | ظهر ${fmt(row.dhuhr)} | مغرب ${fmt(row.maghrib)} | منتصف الليل ${fmt(row.midnight)}${suffix}`;
  });

  return [...headerLines, ...bodyLines].join("\n");
}

function buildUpcomingOccasionsIcs(occasions, meta = {}) {
  const list = Array.isArray(occasions) ? occasions : [];
  const hijriToGregorianFn = typeof meta.hijriToGregorian === "function" ? meta.hijriToGregorian : null;
  const now = meta.now instanceof Date ? meta.now : new Date();
  const events = [];

  for (const occ of list) {
    if (!occ || !Number.isInteger(occ.year) || !Number.isInteger(occ.month) || !Number.isInteger(occ.day)) {
      continue;
    }
    let greg = occ.gregDate instanceof Date ? occ.gregDate : null;
    if (!greg && hijriToGregorianFn) {
      greg = hijriToGregorianFn(occ.year, occ.month, occ.day, now);
    }
    if (!(greg instanceof Date) || Number.isNaN(greg.getTime())) continue;
    const gy = greg.getFullYear();
    const gm = greg.getMonth() + 1;
    const gd = greg.getDate();
    const nextCivil = addOneCivilDay(gy, gm, gd);
    const title = occ.primaryTitle || occ.dateLabel || `مناسبة ${occ.day}/${occ.month}`;
    const descParts = [
      `التاريخ الهجري: ${occ.dateLabel || `${occ.day}/${occ.month}`} ${occ.year} هـ`
    ];
    if (occ.count > 1) {
      descParts.push(`عدد الأعمال المسجلة: ${occ.count}`);
    }

    events.push({
      uid: `amli-occasion-${occ.year}-${pad2(occ.month)}-${pad2(occ.day)}@amli.app`,
      dtStart: formatIcsDateValue(gy, gm, gd),
      dtEnd: formatIcsDateValue(nextCivil.year, nextCivil.month, nextCivil.day),
      summary: title,
      description: descParts.join("\n")
    });
  }

  return buildIcsCalendar(meta.calName || "المناسبات الدينية القادمة - مفاتيح الجنان", events, now);
}

async function downloadOrShareExportFile(content, filename, mimeType, title = "") {
  const text = String(content ?? "");
  const safeName = filename || "export.txt";
  const safeMime = mimeType || "text/plain;charset=utf-8";

  if (typeof Blob !== "function" || typeof document === "undefined") {
    return { ok: false, reason: "unsupported" };
  }

  const blob = new Blob([text], { type: safeMime });

  if (
    typeof navigator !== "undefined" &&
    navigator &&
    typeof navigator.share === "function" &&
    typeof File === "function" &&
    typeof navigator.canShare === "function"
  ) {
    try {
      const file = new File([blob], safeName, { type: safeMime });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ title: title || safeName, files: [file] });
        return { ok: true, method: "share" };
      }
    } catch (err) {
      if (err && err.name === "AbortError") {
        return { ok: false, cancelled: true, reason: "cancelled" };
      }
    }
  }

  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    return { ok: false, reason: "unsupported" };
  }

  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = safeName;
    a.rel = "noopener";
    if (document.body && typeof document.body.appendChild === "function") {
      document.body.appendChild(a);
    }
    if (typeof a.click === "function") a.click();
    if (a.parentNode && typeof a.parentNode.removeChild === "function") {
      a.parentNode.removeChild(a);
    }
    return { ok: true, method: "download" };
  } finally {
    if (typeof URL.revokeObjectURL === "function") {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
}

async function shareOrCopyTimetableText(text, title = "") {
  const payload = String(text ?? "");
  if (!payload) return { ok: false, reason: "empty" };

  if (typeof navigator !== "undefined" && navigator && typeof navigator.share === "function") {
    try {
      await navigator.share({ title: title || "إمساكية الشهر", text: payload });
      return { ok: true, method: "share" };
    } catch (err) {
      if (err && err.name === "AbortError") {
        return { ok: false, cancelled: true, reason: "cancelled" };
      }
    }
  }

  if (
    typeof navigator !== "undefined" &&
    navigator &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(payload);
      return { ok: true, method: "clipboard" };
    } catch {}
  }

  const copied = copyTextFallback(payload);
  return copied ? { ok: true, method: "clipboard" } : { ok: false, reason: "copy-failed" };
}

export {
  escapeIcsText,
  foldIcsLine,
  buildMonthlyTimetableIcs,
  buildMonthlyTimetableCsv,
  buildMonthlyTimetableShareText,
  buildUpcomingOccasionsIcs,
  downloadOrShareExportFile,
  shareOrCopyTimetableText
};
