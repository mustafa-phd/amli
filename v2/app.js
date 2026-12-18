import { schedule, next } from "./times.js";
import { load, find } from "./deeds.js";
const $ = s => document.querySelector(s), KEY = "v2.loc";
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } })();
const loc = saved || { name: "النجف", lat: 32, lng: 44.3314, tz: "Asia/Baghdad" };
const dayOf = (t, tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(t);
let list = [], fmt, day, cur = -1, timer = 0;
function build() {
  list = schedule(loc).filter(x => x.t instanceof Date && !isNaN(x.t));
  fmt = new Intl.DateTimeFormat("ar-u-nu-latn", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: loc.tz });
  day = dayOf(Date.now(), loc.tz); cur = -1;
  $("#locName").textContent = loc.name;
  $("#list").replaceChildren(...list.slice(0, 7).map(x => {
    const li = document.createElement("li"), n = document.createElement("span"), t = document.createElement("time");
    n.textContent = x.n; t.textContent = fmt.format(x.t); t.dateTime = x.t.toISOString(); li.append(n, t); return li;
  }));
  $("#hero").classList.remove("sk"); $("#hero").removeAttribute("aria-busy");
}
function tick() {
  const now = Date.now();
  if (dayOf(now, loc.tz) !== day) build();
  if (!list.length) { $("#hn").textContent = "تعذّر حساب الأوقات لهذا الموقع"; return; }
  const i = next(list, now), s = Math.max(0, Math.floor((+list[i].t - now) / 1e3)), p = n => String(n).padStart(2, "0");
  $("#hc").textContent = `${p(s / 3600 | 0)}:${p(s / 60 % 60 | 0)}:${p(s % 60)}`;
  if (i !== cur) {
    cur = i; $("#hn").textContent = `المتبقي إلى ${list[i].n}`;
    [...$("#list").children].forEach((li, j) => { li.className = j < i ? "past" : j === i ? "next" : ""; j === i ? li.setAttribute("aria-current", "time") : li.removeAttribute("aria-current"); });
  }
}
const loop = () => { tick(); timer = setTimeout(loop, 1000 - Date.now() % 1000); };
document.addEventListener("visibilitychange", () => { clearTimeout(timer); if (!document.hidden) loop(); });
$("#loc").onclick = () => navigator.geolocation?.getCurrentPosition(p => {
  Object.assign(loc, { name: "موقعي", lat: p.coords.latitude, lng: p.coords.longitude, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  try { localStorage.setItem(KEY, JSON.stringify(loc)); } catch {}
  build(); tick();
}, () => { $("#locName").textContent = "تعذّر تحديد الموقع"; }, { maximumAge: 6e5, timeout: 1e4 });
function route() {
  const r = location.hash === "#deeds" ? "deeds" : "times";
  const go = () => { for (const v of ["times", "deeds"]) { $("#v-" + v).hidden = v !== r; const a = $(`.nav a[href="#${v}"]`); v === r ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); } };
  document.startViewTransition ? document.startViewTransition(go) : go();
}
addEventListener("hashchange", route); route();
let q = 0;
$("#q").addEventListener("input", e => { clearTimeout(q); q = setTimeout(async () => {
  const v = e.target.value.trim(), st = $("#st"), ul = $("#res");
  if (!v) { ul.replaceChildren(); st.textContent = ""; return; }
  try { await load(); } catch { st.textContent = "تعذّر تحميل الأعمال. تحقق من الاتصال."; return; }
  const out = find(v);
  st.textContent = out.length ? `${out.length} نتيجة` : "لا توجد أعمال مطابقة";
  ul.replaceChildren(...out.map(i => { const li = document.createElement("li"), s = document.createElement("small"); li.append(i.title); s.textContent = i.main; li.append(s); return li; }));
}, 120); });
build(); loop();
