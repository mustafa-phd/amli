/* geomag.js v2 — World Magnetic Model WMM2025 (NOAA/NCEI + BGS), epoch 2025.0, valid 2025–2030.
 * Phones report MAGNETIC heading; the qibla bearing is relative to TRUE north, so the compass
 * must add the local magnetic declination (east positive). about 4.3 degrees in Al-Amarah, if ignored the needle is off by that much.
 * Full degree-12 spherical-harmonic synthesis (no lookup tables), validated against the NOAA reference implementation. */
const WMM_EPOCH = 2025.0;
// [n, m, g, h, gDot, hDot]  (nT, nT/yr)
const WMM = [[1,0,-29351.8,0,12,0],[1,1,-1410.8,4545.4,9.7,-21.5],[2,0,-2556.6,0,-11.6,0],[2,1,2951.1,-3133.6,-5.2,-27.7],[2,2,1649.3,-815.1,-8,-12.1],[3,0,1361,0,-1.3,0],[3,1,-2404.1,-56.6,-4.2,4],[3,2,1243.8,237.5,0.4,-0.3],[3,3,453.6,-549.5,-15.6,-4.1],[4,0,895,0,-1.6,0],[4,1,799.5,278.6,-2.4,-1.1],[4,2,55.7,-133.9,-6,4.1],[4,3,-281.1,212,5.6,1.6],[4,4,12.1,-375.6,-7,-4.4],[5,0,-233.2,0,0.6,0],[5,1,368.9,45.4,1.4,-0.5],[5,2,187.2,220.2,0,2.2],[5,3,-138.7,-122.9,0.6,0.4],[5,4,-142,43,2.2,1.7],[5,5,20.9,106.1,0.9,1.9],[6,0,64.4,0,-0.2,0],[6,1,63.8,-18.4,-0.4,0.3],[6,2,76.9,16.8,0.9,-1.6],[6,3,-115.7,48.8,1.2,-0.4],[6,4,-40.9,-59.8,-0.9,0.9],[6,5,14.9,10.9,0.3,0.7],[6,6,-60.7,72.7,0.9,0.9],[7,0,79.5,0,-0,0],[7,1,-77,-48.9,-0.1,0.6],[7,2,-8.8,-14.4,-0.1,0.5],[7,3,59.3,-1,0.5,-0.8],[7,4,15.8,23.4,-0.1,0],[7,5,2.5,-7.4,-0.8,-1],[7,6,-11.1,-25.1,-0.8,0.6],[7,7,14.2,-2.3,0.8,-0.2],[8,0,23.2,0,-0.1,0],[8,1,10.8,7.1,0.2,-0.2],[8,2,-17.5,-12.6,0,0.5],[8,3,2,11.4,0.5,-0.4],[8,4,-21.7,-9.7,-0.1,0.4],[8,5,16.9,12.7,0.3,-0.5],[8,6,15,0.7,0.2,-0.6],[8,7,-16.8,-5.2,-0,0.3],[8,8,0.9,3.9,0.2,0.2],[9,0,4.6,0,-0,0],[9,1,7.8,-24.8,-0.1,-0.3],[9,2,3,12.2,0.1,0.3],[9,3,-0.2,8.3,0.3,-0.3],[9,4,-2.5,-3.3,-0.3,0.3],[9,5,-13.1,-5.2,0,0.2],[9,6,2.4,7.2,0.3,-0.1],[9,7,8.6,-0.6,-0.1,-0.2],[9,8,-8.7,0.8,0.1,0.4],[9,9,-12.9,10,-0.1,0.1],[10,0,-1.3,0,0.1,0],[10,1,-6.4,3.3,0,0],[10,2,0.2,0,0.1,-0],[10,3,2,2.4,0.1,-0.2],[10,4,-1,5.3,-0,0.1],[10,5,-0.6,-9.1,-0.3,-0.1],[10,6,-0.9,0.4,0,0.1],[10,7,1.5,-4.2,-0.1,0],[10,8,0.9,-3.8,-0.1,-0.1],[10,9,-2.7,0.9,-0,0.2],[10,10,-3.9,-9.1,-0,-0],[11,0,2.9,0,0,0],[11,1,-1.5,0,-0,-0],[11,2,-2.5,2.9,0,0.1],[11,3,2.4,-0.6,0,-0],[11,4,-0.6,0.2,0,0.1],[11,5,-0.1,0.5,-0.1,-0],[11,6,-0.6,-0.3,0,-0],[11,7,-0.1,-1.2,-0,0.1],[11,8,1.1,-1.7,-0.1,-0],[11,9,-1,-2.9,-0.1,0],[11,10,-0.2,-1.8,-0.1,0],[11,11,2.6,-2.3,-0.1,0],[12,0,-2,0,0,0],[12,1,-0.2,-1.3,0,-0],[12,2,0.3,0.7,-0,0],[12,3,1.2,1,-0,-0.1],[12,4,-1.3,-1.4,-0,0.1],[12,5,0.6,-0,-0,-0],[12,6,0.6,0.6,0.1,-0],[12,7,0.5,-0.1,-0,-0],[12,8,-0.1,0.8,0,0],[12,9,-0.4,0.1,0,-0],[12,10,-0.2,-1,-0.1,-0],[12,11,-1.3,0.1,-0,0],[12,12,-0.7,0.2,-0.1,-0.1]];
const A_KM = 6378.137, F_INV = 298.257223563, RE_KM = 6371.2, RAD = Math.PI / 180;
const E2 = (2 - 1 / F_INV) / F_INV, N_MAX = 12;

function decimalYear(date) {
  const y = date.getUTCFullYear(), start = Date.UTC(y, 0, 1), end = Date.UTC(y + 1, 0, 1);
  return y + (date.getTime() - start) / (end - start);
}

/** Magnetic declination in degrees (east positive) at geodetic latitude/longitude. Returns null for invalid input. */
export function estimateDeclination(lat, lng, date = new Date(), heightKm = 0) {
  const la = Number(lat), lo = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 89.9) return null;
  const dt = Math.min(Math.max(decimalYear(date) - WMM_EPOCH, 0), 5.5);
  const phi = la * RAD, lam = lo * RAD, sp = Math.sin(phi), cp = Math.cos(phi);
  const rc = A_KM / Math.sqrt(1 - E2 * sp * sp);
  const p = (rc + heightKm) * cp, z = (rc * (1 - E2) + heightKm) * sp, r = Math.hypot(p, z);
  const phiG = Math.asin(z / r), theta = Math.PI / 2 - phiG, c = Math.cos(theta), s = Math.sin(theta);

  // Schmidt semi-normalised associated Legendre functions and their theta-derivatives
  const P = [], dP = [];
  for (let n = 0; n <= N_MAX; n++) { P.push(new Float64Array(N_MAX + 1)); dP.push(new Float64Array(N_MAX + 1)); }
  P[0][0] = 1;
  for (let n = 1; n <= N_MAX; n++) {
    for (let m = 0; m <= n; m++) {
      if (n === m) {
        const k = n === 1 ? 1 : Math.sqrt(1 - 0.5 / n);
        P[n][n] = k * s * P[n - 1][n - 1];
        dP[n][n] = k * (s * dP[n - 1][n - 1] + c * P[n - 1][n - 1]);
      } else {
        const a = Math.sqrt(n * n - m * m), b = Math.sqrt((n - 1) * (n - 1) - m * m);
        const p2 = n - 2 >= m ? P[n - 2][m] : 0, d2 = n - 2 >= m ? dP[n - 2][m] : 0;
        P[n][m] = ((2 * n - 1) * c * P[n - 1][m] - b * p2) / a;
        dP[n][m] = ((2 * n - 1) * (c * dP[n - 1][m] - s * P[n - 1][m]) - b * d2) / a;
      }
    }
  }
  let xN = 0, yE = 0, zD = 0;
  const ratio = RE_KM / r;
  for (const [n, m, g0, h0, gd, hd] of WMM) {
    const rn = Math.pow(ratio, n + 2), g = g0 + dt * gd, h = h0 + dt * hd;
    const cm = Math.cos(m * lam), sm = Math.sin(m * lam), A = g * cm + h * sm;
    xN += rn * A * dP[n][m];
    yE += rn * (m / s) * (g * sm - h * cm) * P[n][m];
    zD -= (n + 1) * rn * A * P[n][m];
  }
  const psi = phiG - phi; // geocentric -> geodetic rotation
  const x = xN * Math.cos(psi) - zD * Math.sin(psi);
  return Math.atan2(yE, x) / RAD;
}
