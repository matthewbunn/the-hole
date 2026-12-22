/**
 * Cielo Weather Card v0.3.2 (a409979), src/30-astro.js, typed. MIT, see
 * ./LICENSE and ./NOTICE.md.
 *
 * Low-precision solar and lunar ephemeris (accurate to a few arcminutes),
 * based on Jean Meeus / Astronomy Answers formulas.
 */
export const RAD = Math.PI / 180;
const OBLIQUITY = RAD * 23.4397;

/** Days since the J2000.0 epoch (2000-01-01T12:00:00Z). */
export function astroDays(ms: number): number {
  return ms / 86400000 - 10957.5;
}

function rightAscension(l: number, b: number): number {
  return Math.atan2(Math.sin(l) * Math.cos(OBLIQUITY) - Math.tan(b) * Math.sin(OBLIQUITY), Math.cos(l));
}

function declination(l: number, b: number): number {
  return Math.asin(Math.sin(b) * Math.cos(OBLIQUITY) + Math.cos(b) * Math.sin(OBLIQUITY) * Math.sin(l));
}

function siderealTime(d: number, lw: number): number {
  return RAD * (280.16 + 360.9856235 * d) - lw;
}

export function wrapPi(a: number): number {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

export function sunCoords(d: number): { dec: number; ra: number } {
  const M = RAD * (357.5291 + 0.98560028 * d);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  return { dec: declination(L, 0), ra: rightAscension(L, 0) };
}

function moonCoords(d: number): { ra: number; dec: number; dist: number } {
  const L = RAD * (218.316 + 13.176396 * d);
  const M = RAD * (134.963 + 13.064993 * d);
  const F = RAD * (93.272 + 13.22935 * d);
  const l = L + RAD * 6.289 * Math.sin(M);
  const b = RAD * 5.128 * Math.sin(F);
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: 385001 - 20905 * Math.cos(M) };
}

export type SkyPoint = { alt: number; az: number };

/** Equatorial to local horizon coordinates: altitude, and azimuth clockwise from north, in radians. */
function horizontalPosition(d: number, lat: number, lon: number, ra: number, dec: number): SkyPoint {
  const phi = RAD * lat;
  const H = siderealTime(d, RAD * -lon) - ra;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const azSouth = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  const az = azSouth + Math.PI;
  return { alt, az: az - 2 * Math.PI * Math.floor(az / (2 * Math.PI)) };
}

export function sunPosition(ms: number, lat: number, lon: number): SkyPoint {
  const d = astroDays(ms);
  const c = sunCoords(d);
  return horizontalPosition(d, lat, lon, c.ra, c.dec);
}

export function moonPosition(ms: number, lat: number, lon: number): SkyPoint {
  const d = astroDays(ms);
  const c = moonCoords(d);
  return horizontalPosition(d, lat, lon, c.ra, c.dec);
}

/**
 * The lit fraction of the moon [0, 1] and its phase [0, 1):
 * 0 = new moon, 0.25 = first quarter, 0.5 = full moon, 0.75 = last quarter.
 */
export function moonIllumination(ms: number): { fraction: number; phase: number } {
  const d = astroDays(ms);
  const s = sunCoords(d);
  const m = moonCoords(d);
  const sdist = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sdist * Math.sin(phi), m.dist - sdist * Math.cos(phi));
  const angle = Math.atan2(
    Math.cos(s.dec) * Math.sin(s.ra - m.ra),
    Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra),
  );
  return { fraction: (1 + Math.cos(inc)) / 2, phase: 0.5 + (0.5 * inc * (angle < 0 ? -1 : 1)) / Math.PI };
}

/** The horizon a sunrise crosses, with the sun's half-width and refraction (-0.833 degrees). */
const SUN_HORIZON = RAD * -0.833;

export type SunEvent = { t: number; type: 'rise' | 'set' };

/** Sunrise and sunset in [fromMs, toMs]: ten-minute steps, then bisection; polar day and night give none. */
export function sunEvents(fromMs: number, toMs: number, lat: number, lon: number): SunEvent[] {
  const out: SunEvent[] = [];
  const step = 600000;
  let prevT = fromMs;
  let prevUp = sunPosition(prevT, lat, lon).alt > SUN_HORIZON;
  for (let t = fromMs + step; t <= toMs + step; t += step) {
    const up = sunPosition(t, lat, lon).alt > SUN_HORIZON;
    if (up !== prevUp) {
      let a = prevT;
      let b = t;
      for (let i = 0; i < 12; i++) {
        const mid = (a + b) / 2;
        if (sunPosition(mid, lat, lon).alt > SUN_HORIZON === prevUp) a = mid;
        else b = mid;
      }
      const when = Math.round((a + b) / 2);
      if (when >= fromMs && when <= toMs) out.push({ t: when, type: up ? 'rise' : 'set' });
    }
    prevT = t;
    prevUp = up;
  }
  return out;
}

export function isSunUp(ms: number, lat: number, lon: number): boolean {
  return sunPosition(ms, lat, lon).alt > SUN_HORIZON;
}
