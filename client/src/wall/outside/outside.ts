/**
 * What the Outside screens say (docs/LIVE-HOUSE.md), worked out from what the
 * server sent and the wall's own clock. Pure and without React, so the wall's
 * page, the resting screen, the phone and the desk say the same thing.
 *
 * - Every age is checked again here, by the rules of `sky.ts`: an old reading
 *   is called old, and hours or days held over two hours are not shown.
 * - Whatever the weather source leaves out is left out here too. A sky that is
 *   not known is a plain one by the clock, and the screen says so in words.
 * - A moment picked on the curve, or a day, changes the sky and the numbers.
 *   The lamps and the labels are always the house as it is now.
 * - A screen that has not heard from the server for a while no longer knows
 *   how the house is, and says that too (`unheard`).
 */
import type { MapOutside, MapWeather, MapWeatherDay } from '../../api.ts';
import { houseDay, houseTimeZone } from '../home/header.ts';
import { houseMinutes } from '../views/week/week.ts';
import { isSunUp, type SunEvent } from './cielo/astro.ts';
import type { House, HousePlace } from './house.ts';
import type { HouseBox } from './house-scene.ts';
import { comingHours, hourAt, SAY_WET, type CurveHour } from './hours-curve.ts';
import { clockPlace, type SkyAsk } from './sky-scene.ts';
import { currentWeather, degrees, forecastHeld, SKY, WEATHER_MAX_AGE_MS } from '../weather/sky.ts';

/** The moment someone picked: a place on the curve, or a whole day (YYYY-MM-DD). Null is now. */
export type OutsidePick = { kind: 'hour'; at: number } | { kind: 'day'; day: string } | null;

/** One moment's air, as far as the source gives it. */
type Air = { wet: number | null; wind: number | null; bearing: number | null; humidity: number | null };
export type OutsideHour = CurveHour & Air;
export type OutsideDay = MapWeatherDay & { wet: number | null };

export type OutsideShown =
  /** `temp` is a picked day's high; `cond` is '' for a sky the source does not name. */
  | ({ kind: 'now' | 'hour' | 'day'; at: number; cond: string; temp: number | null; feels: number | null; day: OutsideDay | null } & Air)
  /** The last reading there was. The sky drawn is a plain one: this one is no longer known. */
  | { kind: 'old'; at: number; temperature: string | null; word: string; age: string; since: number; why: 'offline' | 'quiet' }
  /** No reading at all: no weather source named, the house not answering, or a source that has said nothing yet. */
  | { kind: 'none'; at: number; why: 'unset' | 'offline' | 'quiet' };

export type OutsideNews = {
  shown: OutsideShown;
  /** From this minute on, for the curve; empty when the source has no hours to give. */
  hours: OutsideHour[];
  days: OutsideDay[];
  /** The night and the sun's two marks on the curve, only when the house says where the sun is. */
  sun: { up: boolean; events: SunEvent[] } | null;
  isNight: (at: number) => boolean;
};

/** A week, today included: what the seven columns hold. */
export const OUTSIDE_DAYS = 7;

// ---------------------------------------------------------------- words

const formatters = new Map<string, Intl.DateTimeFormat>();
function say(at: number, options: Intl.DateTimeFormatOptions): string {
  const zone = houseTimeZone();
  const key = zone + JSON.stringify(options);
  let formatter = formatters.get(key);
  if (!formatter) formatters.set(key, formatter = new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options }));
  return formatter.format(at);
}

/** A time of day in the house: "4:32 PM", and "5 PM" on the hour. */
export const timeWords = (at: number): string => say(at, { hour: 'numeric', minute: '2-digit' }).replace(':00', '').replace(/\s/, ' ');

/** The noon a day is told by. */
const noonOf = (day: string): number => Date.parse(`${day}T12:00:00Z`) - houseOffset(Date.parse(`${day}T12:00:00Z`)) * 60_000;

/** "Wed", or "Wednesday". */
export const dayWord = (day: string, length: 'short' | 'long' = 'short'): string => say(noonOf(day), { weekday: length });

/** "Tuesday, December 22". */
export const dateWords = (at: number): string => say(at, { weekday: 'long', month: 'long', day: 'numeric' });

/** When a picked moment is: "9:30 PM", "Tomorrow, 3 AM", "Thursday". */
export function whenWords({ kind, at }: OutsideShown, now: Date): string {
  if (kind === 'day') return say(at, { weekday: 'long' });
  if (kind !== 'hour') return 'Now';
  return houseDay(new Date(at)) === houseDay(now) ? timeWords(at) : `Tomorrow, ${timeWords(at)}`;
}

/** "↑ 33°  ↓ 17°  ·  Feels like 25°", or a picked day's low: as far as they are known. */
export function spanWords(shown: OutsideShown): string {
  if (shown.kind === 'old' || shown.kind === 'none') return '';
  const { kind, day, feels } = shown;
  const [high, low] = [degrees(day?.high ?? null), degrees(day?.low ?? null)];
  if (kind === 'day') return low ? `Low ${low}` : '';
  const range = [high && `↑ ${high}`, low && `↓ ${low}`].filter(Boolean).join('\u2002');
  return [range, feels === null ? '' : `Feels like ${degrees(feels)}`].filter(Boolean).join('\u2002·\u2002');
}

/** Why there is no weather to show: the word in its place, and a line under it. */
export const NO_NEWS = {
  unset: { word: 'No weather yet', why: 'The sky follows the clock until a weather source is named.' },
  offline: { word: 'The house is not answering', why: 'The sky follows the clock. Weather and lights come back on their own.' },
  quiet: { word: 'No weather yet', why: 'The weather source has not said anything yet. The sky follows the clock.' },
} as const;

/** What a screen says when the source has no hours for the curve, and when it has no days either. */
export const NO_HOURS = 'No hours to show from this weather source.';
export const NO_FORECAST = 'No forecast from the last two hours. It is asked for again every few minutes.';

/** What a screen says in place of the house when not one of its pictures would load. */
export const NO_PICTURE = 'The picture of the house did not load. It is asked for again every minute.';

/** How many minutes the house's clock is ahead of UTC at a moment. */
export function houseOffset(at: number): number {
  const { day, minutes } = houseMinutes(new Date(at).toISOString(), houseTimeZone())!;
  return Math.round((Date.parse(`${day}T00:00:00Z`) - at) / 60_000 + minutes);
}

// ---------------------------------------------------------------- the news

const heldSince = (given: string | null, at: number): boolean => {
  const age = given === null ? NaN : at - Date.parse(given);
  return age <= WEATHER_MAX_AGE_MS && age >= -60_000;
};

/** Everything the screens show for one read of the server, at `now`, with `pick` picked. */
export function outsideNews(weather: MapWeather | undefined, outside: MapOutside, now: Date, pick: OutsidePick = null): OutsideNews {
  const at = now.getTime();
  const place = outside.place ?? clockPlace(houseOffset(at));
  const isNight = (moment: number): boolean => !isSunUp(moment, place.lat, place.lon);
  /** Some sources say sunny at midnight; the sun decides. */
  const facing = (cond: string, moment: number): string => (cond === 'sunny' && isNight(moment) ? 'clear-night' : cond === 'clear-night' && !isNight(moment) ? 'sunny' : cond);

  const days = !forecastHeld(weather, now) ? [] : weather!.forecast
    .filter(({ day }) => day >= houseDay(now))
    .slice(0, OUTSIDE_DAYS)
    .map((day): OutsideDay => ({ ...day, wet: outside.chances[day.day] ?? null }));
  const dayOf = (moment: number): OutsideDay | null => days.find(({ day }) => day === houseDay(new Date(moment))) ?? null;

  const forecast = !heldSince(outside.hours_at, at) ? [] : outside.hours.map((hour): OutsideHour => {
    const moment = Date.parse(hour.at);
    return { at: moment, cond: facing(hour.condition, moment), temp: hour.temperature, wet: hour.chance, wind: hour.wind, bearing: hour.bearing, humidity: hour.humidity };
  });
  /** What was forecast for the hour that runs now: the chance of rain has no other source, and it stands in where the reading has no number. */
  const thisHour = forecast.findLast((hour) => hour.at <= at) ?? null;

  const reading = currentWeather(weather, now);
  const air = outside.air;
  const read = reading?.kind !== 'current' ? null : {
    cond: facing(weather!.now!.condition, at), temp: weather!.now!.temperature, feels: air?.feels ?? null,
    wet: thisHour?.wet ?? dayOf(at)?.wet ?? null, wind: air?.wind ?? null, bearing: air?.bearing ?? null, humidity: air?.humidity ?? null,
  };
  const start = read?.temp ?? thisHour?.temp;
  const hours = forecast.length < 3 || start === undefined || start === null ? [] : comingHours({ ...(read ?? thisHour!), at, temp: start }, forecast);

  let shown: OutsideShown;
  const day = pick?.kind === 'day' ? days.find((one) => one.day === pick.day) : undefined;
  if (pick?.kind === 'hour' && hours.length && pick.at > at && pick.at <= hours[hours.length - 1]!.at) {
    shown = { kind: 'hour', ...hourAt(hours, pick.at), at: pick.at, feels: null, day: dayOf(pick.at) };
  } else if (day) {
    shown = { kind: 'day', at: noonOf(day.day), cond: day.condition, temp: day.high, feels: null, wet: day.wet, wind: null, bearing: null, humidity: null, day };
  } else if (read) {
    shown = { kind: 'now', at, ...read, day: dayOf(at) };
  } else if (reading?.kind === 'old') {
    const { temperature, word, age } = reading;
    shown = { kind: 'old', at, temperature, word, age, since: Date.parse(weather!.now!.observed_at!), why: outside.connected ? 'quiet' : 'offline' };
  } else {
    shown = { kind: 'none', at, why: !weather ? 'unset' : outside.connected ? 'quiet' : 'offline' };
  }

  const events = outside.sun && ([['rise', outside.sun.rising], ['set', outside.sun.setting]] as const)
    .flatMap(([type, time]): SunEvent[] => (time ? [{ t: Date.parse(time), type }] : []))
    .sort((a, b) => a.t - b.t);
  return { shown, hours, days, sun: events && { up: outside.sun!.up, events }, isNight };
}

/** The sky to draw for it: a plain one by the clock when the weather is not known. */
export function skyFor({ shown, isNight }: OutsideNews, outside: MapOutside, unit: string | null): SkyAsk {
  const plain = isNight(shown.at) ? 'clear-night' : 'sunny';
  if (shown.kind === 'old' || shown.kind === 'none') return { at: shown.at, place: outside.place, cond: plain };
  return {
    at: shown.at, place: outside.place, cond: shown.cond || plain,
    windMs: inMetres(shown.wind, outside.air?.wind_unit ?? null),
    bearing: shown.bearing ?? undefined,
    tempC: shown.temp === null ? undefined : inCelsius(shown.temp, unit),
    cloud: (shown.kind === 'now' ? outside.air?.cloud : null) ?? undefined,
  };
}

const inCelsius = (temp: number, unit: string | null): number | undefined => (unit === '°C' ? temp : unit === '°F' ? (temp - 32) / 1.8 : undefined);
const METRES: Readonly<Record<string, number>> = { 'm/s': 1, 'km/h': 0.2778, mph: 0.447, kn: 0.5144, 'ft/s': 0.3048 };
const inMetres = (speed: number | null, unit: string | null): number | undefined => (speed === null || unit === null || !Object.hasOwn(METRES, unit) ? undefined : speed * METRES[unit]!);

// ---------------------------------------------------------------- the numbers beside the temperature

export type OutsideFact = { id: 'wind' | 'wet' | 'humidity' | 'pressure' | 'uv'; name: string; value: string };
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/** Each number the source gives for the moment shown; pressure and sunburn only for now, and sunburn only by day. */
export function outsideFacts({ shown, isNight }: OutsideNews, outside: MapOutside, unit: string | null): OutsideFact[] {
  if (shown.kind === 'old' || shown.kind === 'none') return [];
  const { wind, bearing, wet, humidity, cond, temp } = shown;
  const air = shown.kind === 'now' ? outside.air : null;
  const words = (...parts: (string | number | null)[]): string => parts.filter((part) => part !== null).join(' ');
  const celsius = temp === null ? undefined : inCelsius(temp, unit);
  const facts: OutsideFact[] = [];
  if (wind !== null) facts.push({ id: 'wind', name: 'Wind', value: words(Math.round(wind), outside.air?.wind_unit ?? null, bearing === null ? null : COMPASS[Math.round(bearing / 45) % 8]!) });
  if (wet !== null) facts.push({ id: 'wet', name: cond.startsWith('snowy') || (celsius !== undefined && celsius < 1) ? 'Snow' : 'Rain', value: `${Math.round(wet)}%` });
  if (humidity !== null) facts.push({ id: 'humidity', name: 'Humidity', value: `${Math.round(humidity)}%` });
  if (air?.pressure) facts.push({ id: 'pressure', name: 'Pressure', value: words(air.pressure < 100 ? air.pressure.toFixed(1) : Math.round(air.pressure), air.pressure_unit) });
  if (air?.uv !== null && air?.uv !== undefined && !isNight(shown.at)) {
    const uv = Math.round(air.uv);
    facts.push({ id: 'uv', name: 'UV index', value: `${uv} ${uv < 3 ? 'low' : uv < 6 ? 'moderate' : uv < 8 ? 'high' : uv < 11 ? 'very high' : 'extreme'}` });
  }
  return facts;
}

/** The colour a temperature has on the curve and in the days' bars, between the two nearest `--wx-t-*` tokens (in °F). */
export function warmth(temp: number, unit: string | null): string {
  const steps = [10, 32, 50, 65, 80, 95] as const;
  const f = unit === '°C' ? temp * 1.8 + 32 : temp;
  const next = steps.findIndex((step) => step >= f);
  if (next <= 0) return `var(--wx-t-${next === 0 ? steps[0] : steps[steps.length - 1]})`;
  const [low, high] = [steps[next - 1]!, steps[next]!];
  return `color-mix(in srgb, var(--wx-t-${low}) ${Math.round(((high - f) / (high - low)) * 100)}%, var(--wx-t-${high}))`;
}

/** The days to one scale, so a cold day hangs lower than a mild one, and which of them the screen is about. */
export function weekOf({ days, shown }: Pick<OutsideNews, 'days' | 'shown'>, now: Date): { today: string; shown: string; down: (temp: number) => number } {
  const top = Math.max(...days.flatMap(({ high }) => high ?? []));
  const low = Math.min(...days.flatMap((day) => day.low ?? []));
  const today = houseDay(now);
  return {
    today,
    shown: shown.kind === 'old' || shown.kind === 'none' ? today : shown.day?.day ?? today,
    /** How far from the week's warmest to its coldest, in percent. */
    down: (temp) => Math.min(100, Math.max(0, ((top - temp) / Math.max(1, top - low)) * 100)),
  };
}

/** The chance of rain worth saying beside a day, or null. */
export const wetDay = ({ wet }: OutsideDay): number | null => (wet !== null && wet >= SAY_WET ? wet : null);

/** One day in words: "Thursday, December 24, Snow, 80 percent, high 30, low 22". */
export function daySaid(day: OutsideDay, today: string): string {
  const wet = wetDay(day);
  return [
    day.day === today ? 'Today' : dateWords(noonOf(day.day)), condWord(day.condition), wet === null ? null : `${wet} percent`,
    day.high === null ? null : `high ${Math.round(day.high)}`, day.low === null ? null : `low ${Math.round(day.low)}`,
  ].filter(Boolean).join(', ');
}

/** The sky's word, or null for one the source does not name. */
export const condWord = (cond: string): string | null => (Object.hasOwn(SKY, cond) ? SKY[cond]!.word : null);

// ---------------------------------------------------------------- the lamps and the labels, as they are now

export type LampState = 'on' | 'off' | 'unknown';
/** `spot` is null while the picture, and so the place of the lamp in it, is not known. */
export type OutsideLamp = { id: string; name: string; spot: HouseBox | null; entity: string; state: LampState };
/** What one label says. `place` is null for a label the picture has no place for. */
export type OutsideLabel = {
  id: string;
  name: string;
  value: string;
  unit: string | null;
  tone: 'on' | 'off' | 'plain' | 'flow' | 'look' | 'unknown';
  /** The lamp a touch switches, for a light's label. */
  lamp: OutsideLamp | null;
  place: HousePlace | null;
};
export type OutsidePin = OutsideLabel & { place: HousePlace };

const LAMP_WORDS: Readonly<Record<LampState, string>> = { on: 'On', off: 'Off', unknown: 'Can’t tell' };
export const lampWord = (state: LampState): string => LAMP_WORDS[state];
/** "3 on", or that nobody can tell. */
export const litWords = (lamps: readonly OutsideLamp[]): string => (
  lamps.every(({ state }) => state === 'unknown') ? 'can’t tell' : `${lamps.filter(({ state }) => state === 'on').length} on`
);

/** The house as a screen that no longer hears from it knows it: what was forecast still stands, the lights and the labels do not. */
export const unheard = (outside: MapOutside): MapOutside => ({
  ...outside,
  connected: false,
  lights: Object.fromEntries(Object.entries(outside.lights).map(([id, light]) => [id, { ...light, on: null }])),
  labels: outside.labels.map((label) => ('light' in label ? label : { ...label, value: LAMP_WORDS.unknown, unit: null, tone: 'unknown' })),
});

/**
 * The picture's lamps that are a real light of the house, in the picture's own
 * order. With no picture every light the house names is still listed, by the
 * name it has there, so it can be switched.
 */
export function outsideLamps(outside: MapOutside, house: House | null): OutsideLamp[] {
  const known = house?.lights ?? Object.fromEntries(Object.keys(outside.lights).map((id) => [id, { name: id[0]!.toUpperCase() + id.slice(1).replaceAll(/[-_]/g, ' '), spot: null }]));
  return Object.entries(known).flatMap(([id, { name, spot }]) => {
    const light = Object.hasOwn(outside.lights, id) ? outside.lights[id]! : null;
    return light ? [{ id, name, spot, entity: light.entity, state: light.on === null ? 'unknown' : light.on ? 'on' : 'off' }] : [];
  });
}

/** Every label with its words, and its place where the picture has one. */
export function outsideLabels(outside: MapOutside, house: House | null): OutsideLabel[] {
  const lamps = new Map(outsideLamps(outside, house).map((lamp) => [lamp.id, lamp]));
  return outside.labels.flatMap((label): OutsideLabel[] => {
    const place = house && Object.hasOwn(house.places, label.place) ? house.places[label.place]! : null;
    if (!('light' in label)) return [{ id: label.place, name: label.name, value: label.value, unit: label.unit, tone: label.tone, lamp: null, place }];
    const lamp = lamps.get(label.light);
    return lamp ? [{ id: label.place, name: label.name ?? lamp.name, value: lampWord(lamp.state), unit: null, tone: lamp.state, lamp, place }] : [];
  });
}

/** The labels that can stand beside the house. */
export const placedLabels = (labels: readonly OutsideLabel[]): OutsidePin[] => labels.filter((label): label is OutsidePin => label.place !== null);
