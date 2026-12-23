/**
 * The curve of the coming hours (client/src/wall/outside/hours-curve.ts): the
 * line, the night, the chances of rain and what a finger on it means are plain
 * numbers, so they are checked as numbers.
 */
import { describe, expect, test } from 'bun:test';
import { comingHours, hourAt, hoursCurve, momentAt, placeOf, SAY_WET, type CurveBox, type CurveHour } from '../client/src/wall/outside/hours-curve.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 11, 22, 17, 20);
const TOP = Date.UTC(2026, 11, 22, 18);
const BOX: CurveBox = { width: 1000, top: 40, bottom: 100, floor: 140, rain: 60, inset: 20, apart: 70 };
const hour = (i: number, over: Partial<CurveHour> = {}): CurveHour => ({ at: TOP + i * HOUR, cond: 'cloudy', temp: 40 + 8 * Math.sin(i / 4), wet: null, ...over });
const day = (over: (i: number) => Partial<CurveHour> = () => ({})): CurveHour[] =>
  comingHours({ at: NOW, cond: 'sunny', temp: 41, wet: null }, Array.from({ length: 24 }, (_, i) => hour(i, over(i))));
const curveOf = (hours: CurveHour[], sun: Parameters<typeof hoursCurve>[2] = null) => hoursCurve(hours, BOX, sun, 'UTC')!;

describe('the coming hours', () => {
  test('they start with this minute’s reading and leave out the hour it already covers, the past and what is too far off', () => {
    const hours = comingHours({ at: NOW, cond: 'sunny', temp: 41, wet: null }, [hour(30), hour(1), hour(-1), hour(0), { ...hour(0), at: NOW + 10 * MIN }]);
    expect(hours.map(({ at }) => at)).toEqual([NOW, TOP, TOP + HOUR]);
    expect(hours[0]!.cond).toBe('sunny');
  });

  test('two hours are too few to draw a curve', () => {
    expect(hoursCurve(day().slice(0, 2), BOX, null, 'UTC')).toBeNull();
    expect(hoursCurve([], BOX, null, 'UTC')).toBeNull();
  });
});

describe('where things lie', () => {
  test('the line fills the box from its warmest hour to its coldest, and never leaves it between two hours', () => {
    const curve = curveOf(day());
    const ys = curve.points.map(({ y }) => y);
    expect(Math.min(...ys)).toBeCloseTo(BOX.top, 6);
    expect(Math.max(...ys)).toBeCloseTo(BOX.bottom, 6);
    expect([curve.points[0]!.x, curve.points.at(-1)!.x]).toEqual([BOX.inset, BOX.width - BOX.inset]);
    // Every number of the smooth line, its handles too, stays between the two.
    const heights = [...curve.line.matchAll(/-?[\d.]+ (-?[\d.]+)/g)].map(([, y]) => Number(y));
    expect(heights.length).toBe(1 + 3 * (curve.points.length - 1));
    for (const y of heights) { expect(y).toBeGreaterThanOrEqual(BOX.top - 0.1); expect(y).toBeLessThanOrEqual(BOX.bottom + 0.1); }
    expect(curve.area.startsWith(curve.line)).toBe(true);
    expect(curve.area.endsWith(`L${BOX.inset.toFixed(1)} ${BOX.floor.toFixed(1)}Z`)).toBe(true);
  });

  test('a day with one temperature is a flat line in the middle', () => {
    const curve = curveOf(day(() => ({ temp: 41 })));
    expect(new Set(curve.points.map(({ y }) => y))).toEqual(new Set([(BOX.top + BOX.bottom) / 2]));
  });

  test('the night is shaded from sunset to sunrise, whichever comes first, and not at all when nobody knows the sun', () => {
    const set = { t: Date.UTC(2026, 11, 22, 21, 34), type: 'set' as const };
    const rise = { t: Date.UTC(2026, 11, 23, 12, 18), type: 'rise' as const };
    const byDay = curveOf(day(), { up: true, events: [set, rise] });
    expect(byDay.night.length).toBe(1);
    expect(byDay.night[0]!.x).toBeCloseTo(byDay.sun[0]!.x, 6);
    expect(byDay.night[0]!.x + byDay.night[0]!.width).toBeCloseTo(byDay.sun[1]!.x, 6);
    const byNight = curveOf(day(), { up: false, events: [rise] });
    expect(byNight.night[0]!.x).toBe(BOX.inset);
    const allNight = curveOf(day(), { up: false, events: [] });
    expect(allNight.night).toEqual([{ x: BOX.inset, width: BOX.width - 2 * BOX.inset }]);
    expect(curveOf(day())).toMatchObject({ night: [], sun: [] });
  });

  test('a chance of rain is a bar as tall as it is likely, a slight one is none, and each wet spell says its highest number once', () => {
    const wet: Record<number, number> = { 2: 20, 3: 55, 4: 80, 5: 40, 12: SAY_WET - 1, 18: SAY_WET, 20: 0, 21: 14, 22: 15 };
    const curve = curveOf(day((i) => ({ wet: wet[i] ?? null })));
    expect(curve.bars.map(({ wet: chance, say }) => [chance, say])).toEqual([[20, false], [55, false], [80, true], [40, false], [29, false], [30, true], [15, false]]);
    for (const bar of curve.bars) {
      expect(bar.y + bar.height).toBe(BOX.floor);
      expect(bar.height).toBeCloseTo((bar.wet / 100) * BOX.rain, 6);
    }
  });

  test('this minute’s reading is no forecast: it gets no bar', () => {
    const hours = day();
    hours[0]!.wet = 100;
    expect(curveOf(hours).bars).toEqual([]);
  });

  test('the words along the strip keep their distance, and give way to the sun’s own times', () => {
    const set = { t: Date.UTC(2026, 11, 22, 22, 5), type: 'set' as const };
    const { ticks } = curveOf(day(), { up: true, events: [set] });
    expect(ticks[0]).toMatchObject({ now: true, at: NOW });
    for (let i = 1; i < ticks.length; i++) {
      expect(ticks[i]!.x - ticks[i - 1]!.x).toBeGreaterThanOrEqual(BOX.apart);
      expect(new Date(ticks[i]!.at).getUTCHours() % 2).toBe(0);
    }
    expect(ticks.find(({ at }) => at === Date.UTC(2026, 11, 22, 22))!.time).toBe(false);
    expect(ticks.filter(({ time }) => !time).length).toBe(1);
  });

  test('the even hours are the house’s own, also where the clock is half an hour off', () => {
    const { ticks } = hoursCurve(day(), BOX, null, 'America/New_York')!;
    for (const { at } of ticks.slice(1)) expect((new Date(at).getUTCHours() + 19) % 24 % 2).toBe(0);
    expect(hoursCurve(day(), BOX, null, 'Asia/Kolkata')!.ticks.length).toBeGreaterThan(5);
  });
});

describe('a finger on the curve', () => {
  const curve = curveOf(day());

  test('the left end is now, the right end is the last hour, and past either end stays there', () => {
    expect([momentAt(curve, BOX.inset), momentAt(curve, -500), momentAt(curve, BOX.inset + 5)]).toEqual([NOW, NOW, NOW]);
    expect([momentAt(curve, BOX.width - BOX.inset), momentAt(curve, 5_000)]).toEqual([curve.to, curve.to]);
  });

  test('between them it is the nearest ten minutes, and the mark goes back to where the finger is', () => {
    for (const x of [120, 333, 500, 777, 941]) {
      const at = momentAt(curve, x);
      expect(at % (10 * MIN)).toBe(0);
      expect(Math.abs(placeOf(curve, at).x - x)).toBeLessThan((BOX.width / 24) * (5 / 60) + 0.5);
    }
  });

  test('the mark stands on the line’s own points at the hours', () => {
    for (const point of curve.points) expect(placeOf(curve, point.at)).toEqual({ x: point.x, y: point.y });
  });

  test('the sky is the hour’s own, and the temperature is on its way to the next', () => {
    const hours = [hour(0, { cond: 'cloudy', temp: 40 }), hour(1, { cond: 'rainy', temp: 46 }), hour(2, { cond: 'sunny', temp: 46 })];
    expect(hourAt(hours, TOP + 30 * MIN)).toMatchObject({ cond: 'cloudy', temp: 43, at: TOP + 30 * MIN });
    expect(hourAt(hours, TOP + HOUR)).toMatchObject({ cond: 'rainy', temp: 46 });
    expect(hourAt(hours, TOP - HOUR)).toMatchObject({ cond: 'cloudy', temp: 40 });
    expect(hourAt(hours, TOP + 9 * HOUR)).toMatchObject({ cond: 'sunny', temp: 46 });
  });
});
