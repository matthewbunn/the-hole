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
import { easter, thanksgivingDay } from '../../../shared/holiday-days.ts';

export { easter };

export const HOLIDAYS = ['newyear', 'valentine', 'stpatrick', 'easter', 'independence', 'halloween', 'thanksgiving', 'christmas'] as const;
export type Holiday = (typeof HOLIDAYS)[number];

/** Year, month (1-12) and day of `at` in the house's zone. */
export function houseDate(at: Date, zone = houseTimeZone()): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: n('year'), m: n('month'), d: n('day') };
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
    const thursday = thanksgivingDay(y);
    if (d >= thursday - 3 && d <= thursday + 3) return 'thanksgiving';
  }
  if (m === 12 && d <= 26) return 'christmas';
  return null;
}

/** The season hook (server/module.ts): today's holiday, unless the settings menu turned them off. */
export function holidaySeason(ctx: SeasonCtx & { db: DB }): SeasonAnswer | null {
  if (/^(off|0|false|no)$/i.test((process.env.BURROW_HOLIDAY_LOOKS ?? '').trim())) return null;
  if (readSettings(ctx.db).holiday_looks === false) return null;
  // BURROW_HOLIDAY_PREVIEW=halloween (any holiday's name) shows that holiday's look today, to try one out.
  const preview = (process.env.BURROW_HOLIDAY_PREVIEW ?? '').trim().toLowerCase();
  if ((HOLIDAYS as readonly string[]).includes(preview)) return { name: preview as Holiday };
  const { y, m, d } = houseDate(ctx.today);
  const holiday = holidayOn(y, m, d);
  return holiday ? { name: holiday } : null;
}
