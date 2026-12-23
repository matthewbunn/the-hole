/**
 * Holiday decorations: what each holiday draws, and when its visitors come by.
 * Pure data and functions (no DOM), so the tests can read them.
 */
import { holidayGreeting } from '../../../../shared/holiday-days.ts';
import type { SeasonName } from '../../../../shared/christmas.ts';

export type Motif =
  | 'snow' | 'holly' | 'present'
  | 'bat' | 'pumpkin' | 'ghost' | 'cat'
  | 'star' | 'flag' | 'rocket'
  | 'heart' | 'letter'
  | 'shamrock' | 'clover'
  | 'egg' | 'blossom' | 'bunny'
  | 'leaf' | 'acorn' | 'turkey'
  | 'sparkle' | 'popper' | 'confetti'
  | 'web';

/** How the background pieces move: fall from the top, rise from the foot, cross the stage, or twinkle in place. */
export type Drift = 'fall' | 'rise' | 'cross' | 'twinkle';

/** A visitor that passes over the wall for a few seconds. */
export type Visitor = 'sleigh' | 'ghost' | 'turkey' | 'bunny' | 'rainbow' | 'fireworks' | 'confetti' | 'hearts' | 'dog';

export type HolidayLook = {
  /** The background pieces. */
  pieces: Motif[];
  drift: Drift;
  /** How many pieces drift at once (each is one transform-only animation). */
  count: number;
  /** Beside the house name: tap it for a burst of `burst`. */
  motif: Motif;
  burst: Motif;
  /** Card trim: snow caps along the cards' tops, or a motif tucked into their corners. */
  trim: 'snow' | 'corner' | 'bunting' | 'streamers' | null;
  corner?: Motif;
  /** The hidden find, tucked at a card's edge once a day; tapping it sets off `found`. */
  find: Motif;
  found: Visitor;
  /** Fireworks going off now and then in the background, behind the cards. */
  skyFireworks?: number;
};

export const LOOKS: Partial<Record<SeasonName, HolidayLook>> = {
  christmas: { pieces: ['snow'], drift: 'fall', count: 56, motif: 'holly', burst: 'snow', trim: 'snow', find: 'present', found: 'sleigh' },
  halloween: { pieces: ['bat'], drift: 'cross', count: 16, motif: 'pumpkin', burst: 'bat', trim: 'corner', corner: 'web', find: 'cat', found: 'ghost' },
  independence: { pieces: ['star'], drift: 'twinkle', count: 34, motif: 'flag', burst: 'star', trim: 'bunting', find: 'rocket', found: 'fireworks', skyFireworks: 6 },
  valentine: { pieces: ['heart'], drift: 'rise', count: 22, motif: 'heart', burst: 'heart', trim: 'corner', corner: 'heart', find: 'letter', found: 'hearts' },
  stpatrick: { pieces: ['shamrock'], drift: 'fall', count: 22, motif: 'shamrock', burst: 'shamrock', trim: 'corner', corner: 'shamrock', find: 'clover', found: 'rainbow' },
  easter: { pieces: ['blossom'], drift: 'fall', count: 26, motif: 'egg', burst: 'blossom', trim: 'corner', corner: 'blossom', find: 'egg', found: 'bunny' },
  thanksgiving: { pieces: ['leaf', 'acorn'], drift: 'fall', count: 26, motif: 'leaf', burst: 'leaf', trim: 'corner', corner: 'leaf', find: 'acorn', found: 'turkey' },
  newyear: { pieces: ['sparkle', 'confetti'], drift: 'twinkle', count: 34, motif: 'sparkle', burst: 'confetti', trim: 'streamers', find: 'popper', found: 'fireworks', skyFireworks: 7 },
};

export type HouseParts = { y: number; m: number; d: number; h: number; min: number };

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

/** Year, month, day, hour (0-23) and minute of `now` in the house's zone. */
export function houseParts(now: Date, zone: string): HouseParts {
  let fmt = partsFormatters.get(zone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    partsFormatters.set(zone, fmt);
  }
  const parts = fmt.formatToParts(now);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: n('year'), m: n('month'), d: n('day'), h: n('hour') % 24, min: n('minute') };
}

/** The greeting ribbon's words today, or null (only on the holiday's own day, and only in its season). */
export function greetingFor(season: SeasonName, p: HouseParts): string | null {
  if (!LOOKS[season]) return null;
  return holidayGreeting(p.y, p.m, p.d, season);
}

/** More pieces on the big day itself (Christmas morning snow, Fourth of July stars). */
export function pieceCount(season: SeasonName, p: HouseParts): number {
  const look = LOOKS[season];
  if (!look) return 0;
  return greetingFor(season, p) ? Math.round(look.count * 1.5) : look.count;
}

/**
 * The visitor due this minute, or null. The wall asks once a minute.
 *
 *   Christmas      the sleigh: 7:30 PM nightly; every 20 minutes from 6 PM on Christmas Eve; on the hour on Christmas Day
 *   Halloween      a ghost: at a quarter past each hour after 6 PM; every 10 minutes after dark on the 31st
 *   Fourth of July fireworks: every 10 minutes from 9 to 11 PM (every 5 on the 4th); smaller ones behind the cards all day
 *   New Year       (smaller fireworks behind the cards all day) fireworks and confetti each minute from midnight to 12:10 AM on Jan 1; confetti on the hour on New Year's Eve evening
 *   Valentine's    hearts on the hour
 *   St. Patrick's  a rainbow on the hour
 *   Easter         the bunny hops by on the hour
 *   Thanksgiving   the turkey runs across the top every 15 minutes
 */
export function visitorDue(season: SeasonName, p: HouseParts): Visitor[] {
  const { m, d, h, min } = p;
  switch (season) {
    case 'christmas':
      if (m === 12 && d === 24 && h >= 18) return min % 20 === 0 ? ['sleigh'] : [];
      if (m === 12 && d === 25) return min === 0 ? ['sleigh'] : [];
      return h === 19 && min === 30 ? ['sleigh'] : [];
    case 'halloween':
      if (d === 31 && (h >= 18 || h < 1)) return min % 5 === 0 ? ['ghost'] : [];
      return min % 10 === 5 ? ['ghost'] : [];
    case 'independence':
      if (h >= 21 && h < 23) return min % (d === 4 ? 5 : 10) === 0 ? ['fireworks'] : [];
      return [];
    case 'newyear':
      if (m === 1 && d === 1 && h === 0 && min < 10) return ['fireworks', 'confetti'];
      if (m === 12 && d === 31 && h >= 18 && min === 0) return ['confetti'];
      return [];
    case 'valentine': return min === 0 ? ['hearts'] : [];
    case 'stpatrick': return min === 0 ? ['rainbow'] : [];
    case 'easter': return min === 0 ? ['bunny'] : [];
    case 'thanksgiving': return min % 15 === 0 ? ['turkey'] : [];
    default: return [];
  }
}

/** Where the day's hidden find may sit: on a card's corner or edge, clear of the cards' controls (stage px, 64x64 box). */
export const FIND_SPOTS: readonly { left: number; top: number; tilt: number }[] = [
  { left: 712, top: 518, tilt: -12 },
  { left: 1282, top: 122, tilt: 10 },
  { left: 470, top: 822, tilt: -6 },
  { left: 1160, top: 104, tilt: 8 },
  { left: 1826, top: 806, tilt: 14 },
  { left: 1300, top: 804, tilt: -10 },
];

/** The find's spot for a house day: the same all day, a different one tomorrow. */
export function findSpot(p: Pick<HouseParts, 'y' | 'm' | 'd'>): (typeof FIND_SPOTS)[number] {
  const n = (p.y * 372 + p.m * 31 + p.d) * 2654435761;
  return FIND_SPOTS[(n >>> 0) % FIND_SPOTS.length]!;
}

/** Small seeded random numbers, so the pieces lie the same way on every draw. */
export function seeded(seed: number): () => number {
  let s = seed % 233280;
  return () => (s = (s * 9301 + 49297) % 233280) / 233280;
}
