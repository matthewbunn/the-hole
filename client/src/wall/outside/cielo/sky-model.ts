/**
 * Cielo Weather Card v0.3.2 (a409979), src/40-sky-model.js, typed. MIT, see
 * ./LICENSE and ./NOTICE.md.
 *
 * Turns a moment, a place and the weather into the linear-light numbers the sky
 * shader draws. The palette below is light, not interface colour, so it stays
 * here with the shader and never in design/tokens.css.
 */
import { RAD, astroDays, moonIllumination, moonPosition, sunCoords, sunPosition, wrapPi } from './astro.ts';
import { clamp, hexLin, lerp, smooth, type Vec2, type Vec3 } from './util.ts';

type Look = { cover: number; dark: number; rain: number; snow: number; hail: number; fog: number; lightning: number; wind: number; haze: number };

/**
 * How each of Home Assistant's conditions looks. cover: how much of the sky is
 * cloud; dark: how heavy a storm sits; the rest are strengths, all [0, 1].
 */
const CONDITION_LOOK: Readonly<Record<string, Partial<Look>>> = {
  sunny: { cover: 0.1 },
  'clear-night': { cover: 0.08 },
  partlycloudy: { cover: 0.47 },
  cloudy: { cover: 0.9, dark: 0.25 },
  fog: { cover: 0.6, dark: 0.1, fog: 1 },
  rainy: { cover: 0.93, dark: 0.45, rain: 0.55 },
  pouring: { cover: 1, dark: 0.75, rain: 1 },
  lightning: { cover: 0.92, dark: 0.7, lightning: 1 },
  'lightning-rainy': { cover: 1, dark: 0.8, rain: 0.8, lightning: 1 },
  snowy: { cover: 0.93, dark: 0.2, snow: 0.75 },
  'snowy-rainy': { cover: 0.93, dark: 0.4, rain: 0.4, snow: 0.45 },
  hail: { cover: 0.96, dark: 0.6, hail: 0.85, rain: 0.3 },
  windy: { cover: 0.32, wind: 1 },
  'windy-variant': { cover: 0.66, dark: 0.15, wind: 1 },
  exceptional: { cover: 0.75, dark: 0.5, haze: 1 },
};

function conditionLook(cond: string): Look {
  const base: Look = { cover: 0.4, dark: 0, rain: 0, snow: 0, hail: 0, fog: 0, lightning: 0, wind: 0, haze: 0 };
  return Object.hasOwn(CONDITION_LOOK, cond) ? { ...base, ...CONDITION_LOOK[cond] } : base;
}

type Palette = { alt: number; zenith: Vec3; horizon: Vec3; glow: Vec3; light: Vec3; glowK: number; lightK: number; sunsetK: number };

/** The sky by the sun's height, in degrees: [height, zenith, horizon, glow, light, glow strength, light strength, sunset band]. */
const SKY_KEYS: readonly Palette[] = ([
  [-90, '#03050b', '#0c1324', '#000000', '#000000', 0, 0, 0],
  [-18, '#050915', '#111a31', '#000000', '#000000', 0, 0, 0],
  [-12, '#08112b', '#172042', '#241a3e', '#000000', 0.35, 0, 0.3],
  [-8, '#0f1a40', '#34345e', '#5c3159', '#000000', 0.6, 0, 0.7],
  [-4, '#182a5c', '#74506f', '#b5525a', '#c0402a', 0.85, 0.14, 1],
  [-1, '#22397a', '#c97564', '#ff6a3d', '#ff4d1f', 1, 0.55, 1],
  [2, '#2c4d95', '#eea079', '#ff8a4c', '#ff7a3a', 1, 0.9, 1],
  [6, '#3462ad', '#f1c39c', '#ffae6c', '#ffad6a', 0.8, 1.15, 0.75],
  [12, '#3a72c3', '#d4dfeb', '#ffd9a8', '#ffe1bd', 0.55, 1.35, 0.3],
  [25, '#2f71cf', '#b0d0ee', '#fff1dc', '#fff3e6', 0.4, 1.5, 0.05],
  [45, '#2a69ca', '#a2c7ee', '#ffffff', '#ffffff', 0.3, 1.55, 0],
  [90, '#2565c4', '#9dc4ed', '#ffffff', '#ffffff', 0.3, 1.6, 0],
] as const).map(([alt, zenith, horizon, glow, light, glowK, lightK, sunsetK]) => ({
  alt, zenith: hexLin(zenith), horizon: hexLin(horizon), glow: hexLin(glow), light: hexLin(light), glowK, lightK, sunsetK,
}));

const GREY_DAY_Z = hexLin('#7f8996');
const GREY_DAY_H = hexLin('#aab2bc');
const GREY_NIGHT_Z = hexLin('#0b0e14');
const GREY_NIGHT_H = hexLin('#151920');
const RIDGE_DAY = hexLin('#46566b');
const RIDGE_NIGHT = hexLin('#030407');
const SNOW_DAY = hexLin('#c9d3de');
const SNOW_NIGHT = hexLin('#1d2330');
const DUST = hexLin('#b0844f');
const MOONLIGHT: Vec3 = [0.62, 0.7, 0.9];

export function v3mix(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
const v3scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const v3add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export function v3norm(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
const v3lum = (a: Vec3): number => a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;

function paletteAt(altDeg: number): Omit<Palette, 'alt'> {
  let i = 0;
  while (i < SKY_KEYS.length - 2 && SKY_KEYS[i + 1]!.alt < altDeg) i++;
  const a = SKY_KEYS[i]!;
  const b = SKY_KEYS[i + 1]!;
  let k = clamp((altDeg - a.alt) / (b.alt - a.alt), 0, 1);
  k = k * k * (3 - 2 * k);
  return {
    zenith: v3mix(a.zenith, b.zenith, k),
    horizon: v3mix(a.horizon, b.horizon, k),
    glow: v3mix(a.glow, b.glow, k),
    light: v3mix(a.light, b.light, k),
    glowK: lerp(a.glowK, b.glowK, k),
    lightK: lerp(a.lightK, b.lightK, k),
    sunsetK: lerp(a.sunsetK, b.sunsetK, k),
  };
}

type Frame = { yaw: number; kAz: number; kEl: number };

/**
 * The camera looks toward the equator (south, in the north). Its azimuth is
 * squeezed so sunrise and sunset stay inside the frame, and its elevation so
 * the noon sun does.
 */
function viewFrame(ms: number, lat: number, hfov: number): Frame {
  const yaw = lat >= 0 ? Math.PI : 0;
  const dec = sunCoords(astroDays(ms)).dec;
  const phi = lat * RAD;
  const x = Math.sin(dec) / Math.max(Math.cos(phi), 0.01);
  const riseAz = Math.acos(clamp(x, -1, 1));
  const dev = clamp(Math.abs(wrapPi(riseAz - yaw)), 35 * RAD, 170 * RAD);
  const kAz = clamp((hfov * 0.5 * 0.84) / dev, 0.3, 1.25);
  const noon = Math.PI / 2 - Math.abs(phi - dec);
  const kEl = noon > 0 ? Math.min(1, (25 * RAD) / noon) : 1;
  return { yaw, kAz, kEl };
}

function viewDir(az: number, alt: number, frame: Frame): Vec3 {
  const rel = wrapPi(az - frame.yaw) * frame.kAz;
  const el = alt > 0 ? alt * frame.kEl : alt;
  const ce = Math.cos(el);
  return [Math.sin(rel) * ce, Math.sin(el), Math.cos(rel) * ce];
}

/** What the sky is asked to show. Anything the house did not send is left undefined, and the condition's own look stands. */
export type SkyMoment = {
  /** The moment, in ms. */
  t: number;
  lat: number;
  lon: number;
  /** The view's width, in radians. */
  hfov: number;
  /** One of Home Assistant's conditions. */
  cond: string;
  /** Cloud cover, 0 to 100. */
  cloud?: number;
  /** Rain or snow, mm per hour. */
  precip?: number;
  windMs?: number;
  /** Where the wind comes from, in degrees. */
  bearing?: number;
  tempC?: number;
};

export type SkyTarget = {
  sunDir: Vec3; moonDir: Vec3; lightDir: Vec3; lightCol: Vec3; sunCol: Vec3; zenith: Vec3; horizon: Vec3; glow: Vec3;
  ambTop: Vec3; ambBot: Vec3; ridge: Vec3;
  sunset: number; sunVis: number; moonVis: number; moonPhase: number; moonFrac: number; night: number;
  cover: number; dark: number; rain: number; snow: number; hail: number; fog: number; haze: number; lightning: number;
  exposure: number; windDir: Vec2; windSpeed: number; slant: number; altDeg: number;
};

export function buildSkyTarget(o: SkyMoment): SkyTarget {
  const frame = viewFrame(o.t, o.lat, o.hfov);
  const sun = sunPosition(o.t, o.lat, o.lon);
  const moon = moonPosition(o.t, o.lat, o.lon);
  const ill = moonIllumination(o.t);
  const altDeg = sun.alt / RAD;
  const moonAltDeg = moon.alt / RAD;
  const P = paletteAt(altDeg);
  const c = conditionLook(o.cond);

  const wet = c.rain || c.snow || c.hail || c.lightning;
  let cover = c.cover;
  if (o.cloud !== undefined) {
    cover = clamp(0.2 * c.cover + 0.8 * (o.cloud / 100), 0, 1);
    if (wet) cover = Math.max(cover, 0.85);
  }
  let rain = c.rain;
  let snow = c.snow;
  let hail = c.hail;
  if (o.precip !== undefined && wet) {
    const k = clamp(0.45 + o.precip / 3, 0.45, 1.25);
    rain = clamp(rain * k * 1.3, 0, 1);
    snow = clamp(snow * k * 1.3, 0, 1);
    hail = clamp(hail * k * 1.3, 0, 1);
  }

  const dayF = smooth(-8, 8, altDeg);
  const nightF = 1 - dayF;
  const overcast = smooth(0.55, 1, cover) * (0.75 + 0.25 * c.dark);
  const storm = 1 - 0.55 * c.dark;
  const gz = v3scale(v3mix(GREY_NIGHT_Z, GREY_DAY_Z, dayF), storm);
  const gh = v3scale(v3mix(GREY_NIGHT_H, GREY_DAY_H, dayF), storm);
  let zenith = v3mix(P.zenith, gz, overcast);
  let horizon = v3mix(P.horizon, gh, overcast);
  if (c.fog) {
    const l = v3lum(horizon) * 1.15;
    horizon = v3mix(horizon, [l, l, l * 1.03], 0.6 * c.fog);
    zenith = v3mix(zenith, horizon, 0.55 * c.fog);
  }
  if (c.haze) {
    horizon = v3mix(horizon, v3scale(DUST, 0.15 + 0.85 * dayF), 0.55 * c.haze);
    zenith = v3mix(zenith, v3scale(DUST, 0.08 + 0.4 * dayF), 0.35 * c.haze);
  }
  const glow = v3scale(P.glow, P.glowK * (1 - 0.92 * overcast) * (1 - 0.5 * c.fog));

  const sunDir = viewDir(sun.az, sun.alt, frame);
  const moonDir = viewDir(moon.az, moon.alt, frame);

  const sunI = P.lightK;
  const moonI = smooth(-2, 10, moonAltDeg) * ill.fraction * 0.16 * nightF;
  const sunLight = v3scale(P.light, sunI);
  const moonLight = v3scale(MOONLIGHT, moonI);
  const w = sunI / (sunI + moonI + 1e-4);
  const lightDir: Vec3 = sunI + moonI > 1e-4 ? v3norm(v3mix(moonDir, sunDir, w)) : [0, 1, 0];
  const lightCol = v3scale(v3add(sunLight, moonLight), 1 - 0.6 * c.dark);

  let ambTop = v3add(v3scale(zenith, 0.9), v3scale(horizon, 0.25));
  let ambBot = v3add(v3scale(horizon, 0.5), v3scale(zenith, 0.12));
  ambTop = v3add(ambTop, [0.006, 0.008, 0.016]);
  // A little light from the ground under a night's cloud. Hearth: upstream's is a town's orange; the house's own
  // night pictures are moonlit, so here it is near grey and leans blue.
  ambBot = v3add(ambBot, v3scale([0.017, 0.019, 0.026], nightF * cover));
  ambTop = v3add(ambTop, v3scale(moonLight, 0.3));
  ambTop = v3scale(ambTop, 1 - 0.45 * c.dark);
  ambBot = v3scale(ambBot, 1 - 0.45 * c.dark);

  let ridge = v3scale(v3mix(RIDGE_NIGHT, RIDGE_DAY, dayF), 1 - 0.35 * c.dark);
  const snowGround = Math.max(c.snow, o.tempC !== undefined && o.tempC < -1 && cover > 0.6 ? 0.4 : 0);
  if (snowGround) ridge = v3mix(ridge, v3mix(SNOW_NIGHT, SNOW_DAY, dayF), 0.65 * snowGround);

  // The moon's disc is shaded by its phase, mirrored in the south.
  const phaseAngle = ill.phase * 2 * Math.PI * (o.lat >= 0 ? 1 : -1);

  const windMs = (o.windMs || 0) + c.wind * 9;
  const toward = (o.bearing === undefined ? 270 : o.bearing + 180) * RAD;
  const rel = wrapPi(toward - frame.yaw);
  // A wind straight at the camera still drifts the clouds a little sideways.
  let side = Math.sin(rel);
  side = (side < 0 ? -1 : 1) * Math.max(Math.abs(side), 0.6);
  const ahead = Math.cos(rel);
  const wl = Math.sqrt(side * side + ahead * ahead);

  return {
    sunDir, moonDir, lightDir, lightCol,
    sunCol: v3scale(P.light, (1 - 0.3 * c.dark) * (1 - 0.95 * overcast)),
    zenith, horizon, glow, ambTop, ambBot, ridge,
    sunset: P.sunsetK * (1 - 0.7 * overcast),
    sunVis: smooth(-2, 0.5, altDeg),
    moonVis: smooth(-1, 3, moonAltDeg) * (0.3 + 0.7 * nightF),
    moonPhase: phaseAngle,
    moonFrac: ill.fraction,
    night: smooth(-4, -13, altDeg) * (1 - 0.8 * c.fog),
    cover,
    dark: c.dark,
    rain, snow, hail,
    fog: c.fog,
    haze: c.haze,
    lightning: c.lightning,
    exposure: 1 + 0.7 * nightF,
    windDir: [side / wl, ahead / wl],
    windSpeed: 0.05 + Math.min(windMs, 20) * 0.014,
    slant: -Math.sin(rel) * Math.min(windMs / 14, 1) * 0.35,
    altDeg,
  };
}

/** The target's keys that are vectors and plain numbers, for the eased frame between two skies. */
export const SKY_VEC3 = ['sunDir', 'moonDir', 'lightDir', 'lightCol', 'sunCol', 'zenith', 'horizon', 'glow', 'ambTop', 'ambBot', 'ridge'] as const;
export const SKY_FLOAT = ['sunset', 'sunVis', 'moonVis', 'moonFrac', 'night', 'cover', 'dark', 'rain', 'snow', 'hail', 'fog', 'haze', 'exposure'] as const;
