/**
 * The holidays' own days, shared by the server's season hook
 * (server/modules/map/holidays.ts) and the wall's decorations
 * (client/src/wall/holidays/).
 */
import type { SeasonName } from './christmas.ts';

/** Easter Sunday (Gregorian), as [month, day]. */
export function easter(y: number): [number, number] {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month, day];
}

/** Thanksgiving (US): the 4th Thursday of November, as the day of the month. */
export function thanksgivingDay(y: number): number {
  const firstDow = new Date(Date.UTC(y, 10, 1)).getUTCDay();
  return 1 + ((4 - firstDow + 7) % 7) + 21;
}

/** Restrict the greeting to the displayed season when previewing another holiday. */
export function holidayGreeting(y: number, m: number, d: number, season?: SeasonName): string | null {
  const greet = (holiday: SeasonName, text: string) => season === undefined || season === holiday ? text : null;
  if (m === 1 && d === 1) return greet('newyear', 'Happy New Year');
  if (m === 2 && d === 14) return greet('valentine', "Happy Valentine's Day");
  if (m === 3 && d === 17) return greet('stpatrick', "Happy St. Patrick's Day");
  const [em, ed] = easter(y);
  if (m === em && d === ed) return greet('easter', 'Happy Easter');
  if (m === 7 && d === 4) return greet('independence', 'Happy Fourth of July');
  if (m === 10 && d === 31) return greet('halloween', 'Happy Halloween');
  if (m === 11 && d === thanksgivingDay(y)) return greet('thanksgiving', 'Happy Thanksgiving');
  if (m === 12 && d === 24) return greet('christmas', 'Merry Christmas Eve');
  if (m === 12 && d === 25) return greet('christmas', 'Merry Christmas');
  if (m === 12 && d === 31) return greet('newyear', "Happy New Year's Eve");
  return null;
}
