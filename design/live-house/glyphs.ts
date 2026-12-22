/**
 * The page's small drawn marks, as plain SVG text: the weather in two flat tones (tokens --wx-*), so it reads
 * at 42 px over glass, and line marks for the numbers beside it. Purely pictures: every one stands beside its word.
 */
const svg = (body: string, more = ''): string => `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${more}>${body}</svg>`;
export const line = (body: string): string => svg(body, ' stroke="currentColor" stroke-width="3"');

const rays = (x: number, y: number, r: number, reach: number): string => Array.from({ length: 8 }, (_, i) => {
  const [c, s] = [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)];
  return `M${(x + c * r).toFixed(1)} ${(y + s * r).toFixed(1)}L${(x + c * reach).toFixed(1)} ${(y + s * reach).toFixed(1)}`;
}).join('');
const sun = (x: number, y: number, r: number): string => `<circle cx="${x}" cy="${y}" r="${r}" fill="var(--wx-sun)"/><path d="${rays(x, y, r + 4, r + 8)}" stroke="var(--wx-sun)" stroke-width="3"/>`;
const moon = (x: number, y: number, k: number): string => `<path transform="translate(${x} ${y}) scale(${k})" d="M4-15A15.5 15.5 0 1 0 14.5 6A12.5 12.5 0 0 1 4-15z" fill="var(--wx-moon)"/>`;
const CLOUD = 'M14.5 36.5a8.3 8.3 0 0 1-.9-16.5 11.3 11.3 0 0 1 21.5-2.7A9.7 9.7 0 0 1 34 36.5z';
const cloud = (dy = 0, tone = '--wx-cloud'): string => `<path transform="translate(0 ${dy})" d="${CLOUD}" fill="var(${tone})"/>`;
/** A cloud in front of the sun or the moon, held apart from it by a thin dark edge. */
const over = (dy = 0): string => `<path transform="translate(-2 ${dy})" d="${CLOUD}" fill="var(--wx-cloud)" stroke="var(--glass)" stroke-width="3" paint-order="stroke"/>`;
const drops = (d: string): string => `<path d="${d}" stroke="var(--wx-rain)" stroke-width="3.5"/>`;
const flakes = (at: [number, number][]): string => at.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="var(--wx-snow)"/>`).join('');
const bolt = '<path d="M25.5 28l-6 9h6l-3 8 9-11h-6l4-6z" fill="var(--wx-sun)"/>';

const MARKS: Record<string, string> = {
  sunny: sun(24, 24, 9),
  'clear-night': moon(23, 24, 1.05),
  partlycloudy: `${sun(31, 17, 7)}${over(3)}`,
  'partlycloudy-night': `${moon(32, 17, 0.8)}${over(3)}`,
  cloudy: `<path transform="translate(8 -7) scale(.86)" d="${CLOUD}" fill="var(--wx-cloud-2)"/>${over(3)}`,
  fog: `${cloud(-9)}<path d="M8 33h32M13 40h27" stroke="var(--wx-cloud-2)" stroke-width="3.5"/>`,
  rainy: `${cloud(-7)}${drops('M16 35l-2.5 6M25 35l-2.5 6M34 35l-2.5 6')}`,
  pouring: `${cloud(-9)}${drops('M14 32l-4 11M22 32l-4 11M30 32l-4 11M38 32l-4 11')}`,
  hail: `${cloud(-8)}${flakes([[15, 36], [24, 41], [33, 36]])}${drops('M20 34l-1 3M29 34l-1 3')}`,
  lightning: `${cloud(-7)}${bolt}`,
  'lightning-rainy': `${cloud(-9)}${bolt}${drops('M13 32l-3 8M37 32l-3 8')}`,
  snowy: `${cloud(-8)}${flakes([[14, 35], [24, 34], [34, 35], [19, 42], [29, 42]])}`,
  'snowy-rainy': `${cloud(-8)}${flakes([[14, 36], [30, 41]])}${drops('M24 33l-3 7M36 33l-2 5')}`,
  windy: '<path d="M6 19h22a6 6 0 1 0-6-6M6 27h32a6 6 0 1 1-6 6M6 35h16a5 5 0 1 1-5 5" stroke="var(--wx-cloud)" stroke-width="3.5"/>',
};
MARKS['windy-variant'] = MARKS.windy!;
MARKS.exceptional = MARKS['lightning-rainy']!;

export const glyph = (cond: string, night = false): string => {
  const mark = (night && MARKS[`${cond}-night`]) || (night && cond === 'sunny' ? MARKS['clear-night'] : MARKS[cond]);
  return mark ? svg(mark) : '';
};

export const ICON = {
  wind: line('<path d="M5 18h23a6 6 0 1 0-6-6M5 27h33a6 6 0 1 1-6 6M5 36h13"/>'),
  drop: line('<path d="M24 6c7 9 12 15 12 22a12 12 0 0 1-24 0c0-7 5-13 12-22z"/>'),
  umbrella: line('<path d="M5 25a19 19 0 0 1 38 0zM24 25v13a5 5 0 0 1-10 0M24 6V3"/>'),
  uv: line('<circle cx="24" cy="24" r="8"/><path d="M24 5v5M24 38v5M5 24h5M38 24h5M10.5 10.5l3.5 3.5M34 34l3.5 3.5M37.5 10.5L34 14M14 34l-3.5 3.5"/>'),
  gauge: line('<path d="M9 36a18 18 0 1 1 30 0M24 27l8-9"/><circle cx="24" cy="28" r="2.5"/>'),
  clock: line('<circle cx="24" cy="24" r="17"/><path d="M24 14v11l7 4"/>'),
  back: line('<path d="M20 10L8 22l12 12M8 22h20a10 10 0 0 1 0 20h-6"/>'),
  house: line('<path d="M6 23L24 8l18 15M11 20v20h26V20M20 40V29h8v11"/>'),
  home: line('<path d="M30 10L16 24l14 14M17 24h24"/>'),
  curve: line('<path d="M5 33c6 0 8-18 15-18s7 12 13 12 5-7 10-7"/><path d="M5 42h38"/>'),
  lampOn: line('<path d="M17 9h14l6 17H11z" fill="currentColor"/><path d="M24 26v13M16 40h16M7 32l-3 4M41 32l3 4M14 33l-1 4M34 33l1 4"/>'),
  lampOff: line('<path d="M17 9h14l6 17H11zM24 26v13M16 40h16"/>'),
  lampUnknown: line('<circle cx="24" cy="24" r="17" stroke-dasharray="5 6"/><path d="M19 19a5 5 0 1 1 7 5c-2 1-2 2-2 4M24 34v.2"/>'),
} as const;
