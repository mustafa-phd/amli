let items = null;
const norm = s => (s || "").replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/\s+/g, " ").trim();
export async function load() {
  if (items) return items;
  const r = await fetch("../data/mafatih_index.json");
  if (!r.ok) throw new Error(r.status);
  items = (await r.json()).map(i => ({ id: i.id, title: i.title || "", main: i.main || "", k: norm(`${i.title} ${i.about} ${i.main}`) }));
  return items;
}
export function find(q) {
  const t = norm(q).split(" ").filter(Boolean);
  return !items || !t.length ? [] : items.filter(i => t.every(w => i.k.includes(w))).slice(0, 50);
}
