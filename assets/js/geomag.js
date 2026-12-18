/* geomag.js v2 — approximate magnetic declination (degrees, east positive, epoch ≈ 2026).
 * Phone compasses report MAGNETIC heading while the qibla bearing is relative to TRUE north,
 * so in Iraq the needle is off by ≈ 4–5° unless corrected.
 * Inverse-distance interpolation between anchor cities of the region; accuracy ≈ ±1°.
 * Returns null far from the region (no correction applied). */
const ANCHORS = [
  [31.84, 47.14, 4.4], [33.31, 44.37, 4.7], [30.51, 47.78, 4.3], [36.34, 43.13, 5.1],
  [32.00, 44.34, 4.6], [32.62, 44.02, 4.7], [29.38, 47.99, 4.3], [24.71, 46.68, 4.2],
  [21.42, 39.83, 4.5], [24.47, 39.61, 4.7], [35.69, 51.39, 5.4], [36.30, 59.60, 4.4],
  [25.20, 55.27, 2.9], [23.59, 58.41, 2.7], [41.01, 28.98, 6.4], [39.93, 32.86, 5.9],
  [33.51, 36.29, 5.0], [31.95, 35.93, 4.9], [33.89, 35.50, 5.2], [30.04, 31.24, 5.0]
];
const RAD = Math.PI / 180;
function distKm(la1, lo1, la2, lo2) {
  const a = Math.sin((la2 - la1) * RAD / 2) ** 2 + Math.cos(la1 * RAD) * Math.cos(la2 * RAD) * Math.sin((lo2 - lo1) * RAD / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}
export function estimateDeclination(lat, lng) {
  const la = Number(lat), lo = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  let w = 0, s = 0, nearest = Infinity;
  for (const [alat, alng, d] of ANCHORS) {
    const km = distKm(la, lo, alat, alng);
    nearest = Math.min(nearest, km);
    const k = 1 / Math.max(km, 25) ** 2;
    w += k; s += k * d;
  }
  return nearest > 1500 ? null : s / w;
}
