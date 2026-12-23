/**
 * Outside's small drawn marks (docs/LIVE-HOUSE.md): the weather in two flat
 * tones (tokens --wx-*), so it reads at 30 px over glass, and line marks in the
 * ink of the words beside them. Purely pictures: a word always stands with one.
 */
import type { ReactNode } from 'react';

const DRAWN = { viewBox: '0 0 48 48', fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false } as const;

const CLOUD = 'M14.5 36.5a8.3 8.3 0 0 1-.9-16.5 11.3 11.3 0 0 1 21.5-2.7A9.7 9.7 0 0 1 34 36.5z';
const RAY = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)] as const);

const sun = (x: number, y: number, r: number) => (
  <>
    <circle cx={x} cy={y} r={r} fill="var(--wx-sun)" />
    <path stroke="var(--wx-sun)" strokeWidth={3}
      d={RAY.map(([c, s]) => `M${(x + c * (r + 4)).toFixed(1)} ${(y + s * (r + 4)).toFixed(1)}L${(x + c * (r + 8)).toFixed(1)} ${(y + s * (r + 8)).toFixed(1)}`).join('')} />
  </>
);
const moon = (x: number, y: number, size: number) => <path transform={`translate(${x} ${y}) scale(${size})`} d="M4-15A15.5 15.5 0 1 0 14.5 6A12.5 12.5 0 0 1 4-15z" fill="var(--wx-moon)" />;
const cloud = (dy: number) => <path transform={`translate(0 ${dy})`} d={CLOUD} fill="var(--wx-cloud)" />;
/** A cloud in front of the sun or the moon, held apart from it by a thin dark edge. */
const over = <path transform="translate(-2 3)" d={CLOUD} fill="var(--wx-cloud)" stroke="var(--glass)" strokeWidth={3} paintOrder="stroke" />;
const drops = (d: string) => <path d={d} stroke="var(--wx-rain)" strokeWidth={3.5} />;
const flakes = (...at: [number, number][]) => at.map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r={2.6} fill="var(--wx-snow)" />);
const bolt = <path d="M25.5 28l-6 9h6l-3 8 9-11h-6l4-6z" fill="var(--wx-sun)" />;

const WINDY = <path d="M6 19h22a6 6 0 1 0-6-6M6 27h32a6 6 0 1 1-6 6M6 35h16a5 5 0 1 1-5 5" stroke="var(--wx-cloud)" strokeWidth={3.5} />;
const STORM = <>{cloud(-9)}{bolt}{drops('M13 32l-3 8M37 32l-3 8')}</>;

/** One for each of Home Assistant's fifteen skies (weather/sky.ts), and a partly cloudy one for the night. */
const SKIES: Readonly<Record<string, ReactNode>> = {
  sunny: sun(24, 24, 9),
  'clear-night': moon(23, 24, 1.05),
  partlycloudy: <>{sun(31, 17, 7)}{over}</>,
  'partlycloudy-night': <>{moon(32, 17, 0.8)}{over}</>,
  cloudy: <><path transform="translate(8 -7) scale(.86)" d={CLOUD} fill="var(--wx-cloud-2)" />{over}</>,
  fog: <>{cloud(-9)}<path d="M8 33h32M13 40h27" stroke="var(--wx-cloud-2)" strokeWidth={3.5} /></>,
  rainy: <>{cloud(-7)}{drops('M16 35l-2.5 6M25 35l-2.5 6M34 35l-2.5 6')}</>,
  pouring: <>{cloud(-9)}{drops('M14 32l-4 11M22 32l-4 11M30 32l-4 11M38 32l-4 11')}</>,
  hail: <>{cloud(-8)}{flakes([15, 36], [24, 41], [33, 36])}{drops('M20 34l-1 3M29 34l-1 3')}</>,
  lightning: <>{cloud(-7)}{bolt}</>,
  'lightning-rainy': STORM,
  snowy: <>{cloud(-8)}{flakes([14, 35], [24, 34], [34, 35], [19, 42], [29, 42])}</>,
  'snowy-rainy': <>{cloud(-8)}{flakes([14, 36], [30, 41])}{drops('M24 33l-3 7M36 33l-2 5')}</>,
  windy: WINDY,
  'windy-variant': WINDY,
  exceptional: STORM,
};

/** The sky's mark, or nothing for a sky the source does not name. */
export function SkyMark({ cond, night = false }: { cond: string; night?: boolean }) {
  const name = night && cond === 'sunny' ? 'clear-night' : night && cond === 'partlycloudy' ? 'partlycloudy-night' : cond;
  return Object.hasOwn(SKIES, name) ? <svg {...DRAWN}>{SKIES[name]}</svg> : null;
}

const MARKS = {
  wind: <path d="M5 18h23a6 6 0 1 0-6-6M5 27h33a6 6 0 1 1-6 6M5 36h13" />,
  humidity: <path d="M24 6c7 9 12 15 12 22a12 12 0 0 1-24 0c0-7 5-13 12-22z" />,
  wet: <path d="M5 25a19 19 0 0 1 38 0zM24 25v13a5 5 0 0 1-10 0M24 6V3" />,
  uv: <><circle cx={24} cy={24} r={8} /><path d="M24 5v5M24 38v5M5 24h5M38 24h5M10.5 10.5l3.5 3.5M34 34l3.5 3.5M37.5 10.5L34 14M14 34l-3.5 3.5" /></>,
  pressure: <><path d="M9 36a18 18 0 1 1 30 0M24 27l8-9" /><circle cx={24} cy={28} r={2.5} /></>,
  clock: <><circle cx={24} cy={24} r={17} /><path d="M24 14v11l7 4" /></>,
  timer: <><circle cx={24} cy={27} r={15} /><path d="M24 18v9M19 5h10M24 5v7M36 13l3-3" /></>,
  back: <path d="M20 10L8 22l12 12M8 22h20a10 10 0 0 1 0 20h-6" />,
  house: <path d="M6 23L24 8l18 15M11 20v20h26V20M20 40V29h8v11" />,
  home: <path d="M30 10L16 24l14 14M17 24h24" />,
  curve: <path d="M5 33c6 0 8-18 15-18s7 12 13 12 5-7 10-7M5 42h38" />,
  on: <><path d="M17 9h14l6 17H11z" fill="currentColor" /><path d="M24 26v13M16 40h16M7 32l-3 4M41 32l3 4M14 33l-1 4M34 33l1 4" /></>,
  off: <path d="M17 9h14l6 17H11zM24 26v13M16 40h16" />,
  unknown: <><circle cx={24} cy={24} r={17} strokeDasharray="5 6" /><path d="M19 19a5 5 0 1 1 7 5c-2 1-2 2-2 4M24 34v.2" /></>,
} as const;

/** A line mark in the ink of the words beside it. `on`, `off` and `unknown` are a lamp's three states. */
export function Mark({ name }: { name: keyof typeof MARKS }) {
  return <svg {...DRAWN} stroke="currentColor" strokeWidth={3}>{MARKS[name]}</svg>;
}
