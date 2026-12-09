/**
 * Holiday looks: the wall and the portal change palette by the calendar and
 * nothing else changes (design/tokens.css: one [data-theme] block each).
 *
 * The windows, in the house's own time zone (BURROW_TZ):
 *
 *   New Year        Dec 31 to Jan 2
 *   Valentine's     Feb 7 to Feb 14
 *   St. Patrick's   Mar 14 to Mar 17
 *   Easter          Palm Sunday to Easter Monday
 *   Fourth of July  Jul 1 to Jul 5
 *   Halloween       Oct 1 to Oct 31
 *   Thanksgiving    the Monday to the Sunday around the 4th Thursday of November
 *   Christmas       Dec 1 to Dec 26
 *
 * The settings menu's "Holiday looks" switch turns them all off, and so does
 * BURROW_HOLIDAY_LOOKS=off in .env.
 */
import type { DB } from '../../db.ts';
import type { SeasonAnswer, SeasonCtx } from '../../module.ts';
import { houseTimeZone } from '../calendar/time.ts';
import { readSettings } from './settings.ts';

export type Holiday = 'newyear' | 'valentine' | 'stpatrick' | 'easter' | 'independence' | 'halloween' | 'thanksgiving' | 'christmas';

/** Year, month (1-12) and day of `at` in the house's zone. */
export function houseDate(at: Date, zone = houseTimeZone()): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: n('year'), m: n('month'), d: n('day') };
}

/** Easter Sunday (Gregorian), as [month, day]. */
export function easter(y: number): [number, number] {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month, day];
}

const dayNo = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86_400_000;

/** The holiday whose window holds this date, or null. */
export function holidayOn(y: number, m: number, d: number): Holiday | null {
  const md = m * 100 + d;
  if (md >= 1231 || md <= 102) return 'newyear';
  if (md >= 207 && md <= 214) return 'valentine';
  if (md >= 314 && md <= 317) return 'stpatrick';
  const [em, ed] = easter(y);
  const today = dayNo(y, m, d), sunday = dayNo(y, em, ed);
  if (today >= sunday - 7 && today <= sunday + 1) return 'easter';
  if (md >= 701 && md <= 705) return 'independence';
  if (m === 10) return 'halloween';
  if (m === 11) {
    const firstDow = new Date(Date.UTC(y, 10, 1)).getUTCDay();
    const thursday = 1 + ((4 - firstDow + 7) % 7) + 21;
    if (d >= thursday - 3 && d <= thursday + 3) return 'thanksgiving';
  }
  if (m === 12 && d <= 26) return 'christmas';
  return null;
}

/** The season hook (server/module.ts): today's holiday, unless the settings menu turned them off. */
export function holidaySeason(ctx: SeasonCtx & { db: DB }): SeasonAnswer | null {
  if (/^(off|0|false|no)$/i.test((process.env.BURROW_HOLIDAY_LOOKS ?? '').trim())) return null;
  if (readSettings(ctx.db).holiday_looks === false) return null;
  const { y, m, d } = houseDate(ctx.today);
  const holiday = holidayOn(y, m, d);
  return holiday ? { name: holiday } : null;
}
