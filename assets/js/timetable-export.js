// Lazy ES module: timetable-export
// Pure client-side RFC 5545 (.ics) export for Hijri occasions.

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

function shiftCivilDay(year, month, day, deltaDays) {
  const dt = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + Number(deltaDays || 0)));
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
    const isEveOnly = occ.isEveOnly === true || occ.eveOnly === true;
    const isNocturnalStart = isEveOnly || occ.isPrimaryEve === true;
    const baseCivil = isNocturnalStart
      ? shiftCivilDay(greg.getFullYear(), greg.getMonth() + 1, greg.getDate(), -1)
      : { year: greg.getFullYear(), month: greg.getMonth() + 1, day: greg.getDate() };
    const nextCivil = shiftCivilDay(baseCivil.year, baseCivil.month, baseCivil.day, 1);
    const title = occ.primaryTitle || occ.dateLabel || `مناسبة ${occ.day}/${occ.month}`;
    const descParts = [
      isNocturnalStart
        ? `تبدأ الليلة عند غروب الشمس (ليلة ${occ.dateLabel || `${occ.day}/${occ.month}`} ${occ.year} هـ)`
        : `التاريخ الهجري: ${occ.dateLabel || `${occ.day}/${occ.month}`} ${occ.year} هـ`
    ];
    if (occ.count > 1) {
      descParts.push(`عدد الأعمال المسجلة: ${occ.count}`);
    }

    events.push({
      uid: `amli-occasion-${occ.year}-${pad2(occ.month)}-${pad2(occ.day)}@amli.app`,
      dtStart: formatIcsDateValue(baseCivil.year, baseCivil.month, baseCivil.day),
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

export {
  escapeIcsText,
  foldIcsLine,
  buildUpcomingOccasionsIcs,
  downloadOrShareExportFile
};
