/**
 * The coming hours as one curve (docs/LIVE-HOUSE.md): where the line, the
 * night, the sun's two marks, the chances of rain and the words under them
 * go, and which moment a finger on the strip means. Pure numbers and SVG path
 * strings, so the wall, the phone and the desk draw the same curve and a test
 * can read it; it knows no React, no colours and no units.
 *
 * It starts at this moment, from the reading the house has now, and runs over
 * the forecast's own hours. Between two hours the temperature is drawn (and
 * read back) on a straight course; the sky is the hour's own, never a blend.
 */
import type { SunEvent } from './cielo/astro.ts';

export type CurveHour = {
  at: number;
  cond: string;
  temp: number;
  /** The chance of rain or snow, 0 to 100; null when the weather source gives none. */
  wet: number | null;
};

export type CurveBox = {
  width: number;
  /** Where the warmest hour and the coldest hour lie, in px from the top. */
  top: number;
  bottom: number;
  /** The floor the night and the rain stand on. */
  floor: number;
  /** The tallest rain bar: a chance of 100. */
  rain: number;
  /** Clear space at each end, so the first and last words are not cut. */
  inset: number;
  /** The least space between two words along the strip. */
  apart: number;
};

export type CurvePoint = CurveHour & { x: number; y: number };
export type HoursCurve = {
  from: number;
  to: number;
  box: CurveBox;
  points: readonly CurvePoint[];
  line: string;
  /** The same line, closed down to the floor. */
  area: string;
  /** Warmest and coldest: what the top and the bottom of the line stand for. */
  high: number;
  low: number;
  night: readonly { x: number; width: number }[];
  /** Sunrise and sunset, only when the house says where the sun is. */
  sun: readonly (SunEvent & { x: number })[];
  bars: readonly { x: number; y: number; width: number; height: number; wet: number; say: boolean }[];
  /** The hours that get a word, a mark and a number: every second one, clear of the ends and of the sun's own times. */
  ticks: readonly (CurvePoint & { now: boolean; time: boolean })[];
};

const HOUR = 3_600_000;
/** A chance of rain worth saying as a number, and one worth a bar: a day of 10 percents would only be a dashed line. */
export const SAY_WET = 30;
const DRAW_WET = 15;

const px = (n: number): string => n.toFixed(1);

/** A smooth line that never rises above or dips below its own points (Fritsch and Carlson). */
function smoothLine(points: readonly { x: number; y: number }[]): string {
  const n = points.length;
  const slope = points.slice(1).map((p, i) => (p.y - points[i]!.y) / (p.x - points[i]!.x));
  const lean = points.map((_, i) => {
    if (i === 0) return slope[0]!;
    if (i === n - 1) return slope[n - 2]!;
    const a = slope[i - 1]!;
    const b = slope[i]!;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  let d = `M${px(points[0]!.x)} ${px(points[0]!.y)}`;
  for (let i = 1; i < n; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const third = (b.x - a.x) / 3;
    d += `C${px(a.x + third)} ${px(a.y + lean[i - 1]! * third)} ${px(b.x - third)} ${px(b.y - lean[i]! * third)} ${px(b.x)} ${px(b.y)}`;
  }
  return d;
}

/** The hours from `now` on, starting with what the house reads this minute. */
export function comingHours<H extends CurveHour>(now: H, forecast: readonly H[], span = 24): H[] {
  const later = forecast.filter((h) => h.at > now.at + HOUR / 4 && h.at <= now.at + span * HOUR).sort((a, b) => a.at - b.at);
  return [now, ...later];
}

/**
 * The curve, or null when there are too few hours to draw one.
 * `sun` holds the sunrises and sunsets of the span; with none given nothing is shaded or marked.
 */
export function hoursCurve(hours: readonly CurveHour[], box: CurveBox, sun: { up: boolean; events: readonly SunEvent[] } | null, zone: string): HoursCurve | null {
  if (hours.length < 3) return null;
  const from = hours[0]!.at;
  const to = hours[hours.length - 1]!.at;
  const wide = box.width - 2 * box.inset;
  const x = (at: number): number => box.inset + ((at - from) / (to - from)) * wide;
  const temps = hours.map((h) => h.temp);
  const high = Math.max(...temps);
  const low = Math.min(...temps);
  // A flat day is a flat line in the middle, not a jagged one blown up to fill the box.
  const room = Math.max(high - low, 6);
  const mid = (high + low) / 2;
  const y = (temp: number): number => (box.top + box.bottom) / 2 - ((temp - mid) / room) * (box.bottom - box.top);
  const points = hours.map((h) => ({ ...h, x: x(h.at), y: y(h.temp) }));
  const line = smoothLine(points);

  const events = (sun?.events ?? []).filter((e) => e.t > from && e.t < to);
  const night: { x: number; width: number }[] = [];
  if (sun) {
    let since = sun.up ? null : from;
    for (const e of events) {
      if (e.type === 'set') since = e.t;
      else if (since !== null) { night.push({ x: x(since), width: x(e.t) - x(since) }); since = null; }
    }
    if (since !== null) night.push({ x: x(since), width: x(to) - x(since) });
  }

  const each = (wide / (to - from)) * HOUR;
  const width = Math.min(each * 0.62, 30);
  // This minute's reading is what is, not a chance; the bars start at the first hour ahead.
  const wet = points.slice(1).filter((p) => p.wet !== null && p.wet >= DRAW_WET);
  // The highest chance of each wet spell is said; its neighbours are only drawn.
  const say = new Set<number>();
  for (let i = 0; i < wet.length;) {
    let end = i;
    while (end + 1 < wet.length && wet[end + 1]!.at - wet[end]!.at <= HOUR * 1.5) end++;
    const spell = wet.slice(i, end + 1);
    const top = spell.reduce((a, b) => (b.wet! > a.wet! ? b : a));
    if (top.wet! >= SAY_WET) say.add(top.at);
    i = end + 1;
  }
  const bars = wet.map((p) => {
    const height = Math.max(3, (p.wet! / 100) * box.rain);
    return { x: Math.min(Math.max(p.x - width / 2, box.inset), box.width - box.inset - width), y: box.floor - height, width, height, wet: p.wet!, say: say.has(p.at) };
  });

  const hourOf = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' });
  const marks = events.map((e) => ({ ...e, x: x(e.t) }));
  const ticks: (CurvePoint & { now: boolean; time: boolean })[] = [{ ...points[0]!, now: true, time: true }];
  for (const p of points.slice(1)) {
    if (Number(hourOf.format(p.at)) % 2 !== 0) continue;
    if (p.x - ticks[ticks.length - 1]!.x < box.apart || p.x > box.width - box.inset - 4) continue;
    // Beside sunrise or sunset the sun's own time stands under the strip, and this hour keeps its mark and number only.
    ticks.push({ ...p, now: false, time: marks.every((m) => Math.abs(m.x - p.x) >= box.apart * 1.05) });
  }
  return {
    from, to, box, points, line, area: `${line}L${px(points[points.length - 1]!.x)} ${px(box.floor)}L${px(points[0]!.x)} ${px(box.floor)}Z`,
    high, low, night, sun: marks, bars, ticks,
  };
}

/** The moment a finger at `x` means, to the nearest `step` minutes; the first few px always mean now. */
export function momentAt(curve: HoursCurve, x: number, step = 10): number {
  const { box, from, to } = curve;
  const share = Math.min(1, Math.max(0, (x - box.inset) / (box.width - 2 * box.inset)));
  const at = from + share * (to - from);
  if (at - from < HOUR / 4) return from;
  const every = step * 60_000;
  return Math.min(to, Math.round(at / every) * every);
}

/** Where a moment lies along the strip, and on the line. */
export function placeOf(curve: HoursCurve, at: number): { x: number; y: number } {
  const { points } = curve;
  const held = Math.min(curve.to, Math.max(curve.from, at));
  const i = Math.max(1, points.findIndex((p) => p.at >= held));
  const a = points[i - 1]!;
  const b = points[i]!;
  const t = (held - a.at) / (b.at - a.at);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** What the forecast says about a moment: the hour it falls in, with the temperature on the way to the next. */
export function hourAt<H extends CurveHour>(hours: readonly H[], at: number): H {
  let i = 0;
  while (i + 1 < hours.length && hours[i + 1]!.at <= at) i++;
  const here = hours[i]!;
  const next = hours[i + 1];
  if (!next || at <= here.at) return here;
  return { ...here, at, temp: here.temp + ((next.temp - here.temp) * (at - here.at)) / (next.at - here.at) };
}
