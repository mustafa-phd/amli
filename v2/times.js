import E from "../assets/js/astro-engine.js";
const NAMES = [["fajr", "الفجر"], ["sunrise", "الشروق"], ["dhuhr", "الظهر"], ["asr", "العصر"], ["sunset", "الغروب"], ["maghrib", "المغرب"], ["isha", "العشاء"]];
const day = (c, d, tz) => E.computeDaySchedule(c, d, { timeZone: tz, method: "Jafari" }).pt;
export function schedule({ lat, lng, tz }, now = new Date()) {
  const c = { lat, lng, latitude: lat, longitude: lng }, a = day(c, now, tz), b = day(c, new Date(+now + 864e5), tz);
  return [...NAMES.map(([k, n]) => ({ k, n, t: a[k] })), { k: "fajr2", n: "الفجر", t: b.fajr }];
}
export const next = (list, now = Date.now()) => { const i = list.findIndex(x => +x.t > now); return i < 0 ? list.length - 1 : i; };
