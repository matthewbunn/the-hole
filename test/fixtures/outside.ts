/**
 * A made-up house in made-up weather, as the server tells Outside about it
 * (docs/LIVE-HOUSE.md): ten to five on a December afternoon in New York, dusk.
 * A test changes the one thing it is about. The house is the one that ships.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MapOutside, MapOutsideHour, MapWeather } from '../../client/src/api.ts';
import { houseAt, SAMPLE_HOUSE, type House } from '../../client/src/wall/outside/house.ts';

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const ZONE = 'America/New_York';
export const NOW = new Date('2026-12-22T21:50:00Z');
export const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString();

export const weather = (over: Partial<MapWeather> = {}, now: Partial<NonNullable<MapWeather['now']>> = {}): MapWeather => ({
  now: { condition: 'partlycloudy', temperature: 31, unit: '°F', observed_at: ago(5 * MIN), stale: false, ...now },
  forecast: [
    { day: '2026-12-21', condition: 'sunny', high: 40, low: 20 },
    ...['snowy', 'sunny', 'rainy', 'cloudy', 'cloudy', 'cloudy', 'cloudy', 'cloudy'].map((condition, i) => ({ day: `2026-12-${22 + i}`, condition, high: 33 + i, low: 17 + i })),
  ],
  forecast_at: ago(20 * MIN),
  ...over,
});

/** The `i`th hour from four o'clock on: colder and wetter by the hour. */
export const hour = (i: number, over: Partial<MapOutsideHour> = {}): MapOutsideHour =>
  ({ at: new Date(Date.parse('2026-12-22T21:00:00Z') + i * HOUR).toISOString(), condition: 'cloudy', temperature: 30 - i, chance: 4 * i, wind: 9, bearing: 200, humidity: 70, ...over });

export const outside = (over: Partial<MapOutside> = {}): MapOutside => ({
  page: true, board: false, rest: false, motion: true, quality: 'auto', sample: false, connected: true, place: { lat: 41, lon: -74 },
  sun: { up: false, rising: '2026-12-23T12:18:00Z', setting: '2026-12-23T21:34:00Z' },
  hours: Array.from({ length: 25 }, (_, i) => hour(i)), hours_at: ago(10 * MIN), chances: { '2026-12-22': 90, '2026-12-24': 0 },
  air: { feels: 24, humidity: 61, wind: 8.4, wind_unit: 'mph', bearing: 292, pressure: 30.12, pressure_unit: 'inHg', uv: 1.2, cloud: 40 },
  snow: false, house: null, lights: {}, labels: [], ...over,
});

/** The same house with a light in each state and every kind of label; its garage door stands open. */
export const lived = (over: Partial<MapOutside> = {}): MapOutside => outside({
  lights: { porch: { entity: 'light.porch', on: true }, living: { entity: 'light.living', on: true }, garage: { entity: 'light.garage', on: false }, patio: { entity: 'light.patio', on: null } },
  labels: [
    { place: 'door', name: null, light: 'porch' },
    { place: 'garage', name: 'Garage door', value: 'Open', unit: null, tone: 'look' },
    { place: 'car', name: 'Car', value: 'Charging 82%', unit: null, tone: 'flow' },
    { place: 'power', name: 'From the grid', value: '2.4', unit: 'kW', tone: 'flow' },
    { place: 'patio', name: 'Patio', light: 'patio' },
  ],
  ...over,
});

/** The made-up house that ships, with the addresses its page gives it. */
export const HOUSE: House = houseAt(
  JSON.parse(readFileSync(join(import.meta.dir, '../../client/public/house/sample/house.json'), 'utf8')) as House,
  (file) => `${SAMPLE_HOUSE}${file}`,
);

// ---------------------------------------------------------------- reading a drawn page

/** What is written on it, its tags left out. */
export const words = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/[\s\u2002]+/g, ' ').trim();
/** Every opening tag of a class, with everything set on it. */
export const tags = (html: string, name: string): string[] => [...html.matchAll(/<[a-z]+[^>]*>/g)].map(([tag]) => tag).filter((tag) => tag.includes(` class="${name}"`));
/** Every value an attribute has on the page, in order. */
export const values = (html: string, attribute: string): string[] => [...html.matchAll(new RegExp(` ${attribute}="([^"]*)"`, 'g'))].map(([, value]) => value!);
/** A box as its tag places it, in px. */
export const box = (tag: string): { left: number; top: number; width: number; height: number } => {
  const px = (name: string) => Number(new RegExp(`[;"]${name}:(-?[\\d.]+)px`).exec(tag)?.[1]);
  return { left: px('left'), top: px('top'), width: px('width'), height: px('height') };
};
