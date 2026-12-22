/**
 * What the Outside screens say (docs/LIVE-HOUSE.md): the server's answer and
 * the wall's own clock turned into one moment, a curve, seven days, the lamps
 * and the labels. Every name, place and reading here is made up.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { MapOutside, MapOutsideHour, MapWeather } from '../client/src/api.ts';
import { setHouseTimeZone } from '../client/src/wall/home/header.ts';
import type { House } from '../client/src/wall/outside/house.ts';
import {
  dateWords, daySaid, dayWord, houseOffset, litWords, outsideFacts, outsideLabels, outsideLamps, outsideNews, placedLabels, skyFor, spanWords, timeWords, unheard, warmth,
  weekOf, wetDay, whenWords, type OutsidePick,
} from '../client/src/wall/outside/outside.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Ten to five on a December afternoon in the house (America/New_York), dusk. */
const NOW = new Date('2026-12-22T21:50:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

beforeAll(() => { setHouseTimeZone('America/New_York'); });
afterAll(() => { setHouseTimeZone(null); });

const weather = (over: Partial<MapWeather> = {}, now: Partial<NonNullable<MapWeather['now']>> = {}): MapWeather => ({
  now: { condition: 'partlycloudy', temperature: 31, unit: '°F', observed_at: ago(5 * MIN), stale: false, ...now },
  forecast: [
    { day: '2026-12-21', condition: 'sunny', high: 40, low: 20 },
    ...['snowy', 'sunny', 'rainy', 'cloudy', 'cloudy', 'cloudy', 'cloudy', 'cloudy'].map((condition, i) => ({ day: `2026-12-${22 + i}`, condition, high: 33 + i, low: 17 + i })),
  ],
  forecast_at: ago(20 * MIN),
  ...over,
});
const hour = (i: number, over: Partial<MapOutsideHour> = {}): MapOutsideHour =>
  ({ at: new Date(Date.parse('2026-12-22T21:00:00Z') + i * HOUR).toISOString(), condition: 'cloudy', temperature: 30 - i, chance: 10 * i, wind: 9, bearing: 200, humidity: 70, ...over });
const outside = (over: Partial<MapOutside> = {}): MapOutside => ({
  page: true, board: false, rest: false, motion: true, quality: 'auto', sample: false, connected: true, place: { lat: 41, lon: -74 },
  sun: { up: false, rising: '2026-12-23T12:18:00Z', setting: '2026-12-23T21:34:00Z' },
  hours: Array.from({ length: 25 }, (_, i) => hour(i)), hours_at: ago(10 * MIN), chances: { '2026-12-22': 90, '2026-12-24': 0 },
  air: { feels: 24, humidity: 61, wind: 8.4, wind_unit: 'mph', bearing: 292, pressure: 30.12, pressure_unit: 'inHg', uv: 1.2, cloud: 40 },
  snow: false, house: null, lights: {}, labels: [], ...over,
});
const at = (iso: string): OutsidePick => ({ kind: 'hour', at: Date.parse(iso) });
const news = (w: MapWeather | undefined, o = outside(), pick: OutsidePick = null, now = NOW) => outsideNews(w, o, now, pick);

describe('now', () => {
  test('the reading leads, the hour it falls in lends it a chance of rain, and the curve runs a day on from it', () => {
    const { shown, hours, days, sun, isNight } = news(weather());
    expect(shown).toEqual({
      kind: 'now', at: NOW.getTime(), cond: 'partlycloudy', temp: 31, feels: 24, wet: 0, wind: 8.4, bearing: 292, humidity: 61,
      day: { day: '2026-12-22', condition: 'snowy', high: 33, low: 17, wet: 90 },
    });
    // The hour that starts in ten minutes is too near to be drawn beside now.
    expect([hours.length, hours[0]!.at, hours[0]!.temp, hours[1]!.temp]).toEqual([24, NOW.getTime(), 31, 28]);
    // Today first, seven of them, each with its chance if the source gave one.
    expect(days.map(({ day, wet }) => [day.slice(-2), wet])).toEqual([['22', 90], ['23', null], ['24', 0], ['25', null], ['26', null], ['27', null], ['28', null]]);
    expect(sun).toEqual({ up: false, events: [{ t: Date.parse('2026-12-23T12:18:00Z'), type: 'rise' }, { t: Date.parse('2026-12-23T21:34:00Z'), type: 'set' }] });
    expect([isNight(NOW.getTime()), isNight(NOW.getTime() - 5 * HOUR)]).toEqual([true, false]);
  });

  test('with no hours the day’s own chance stands in, and there is no curve', () => {
    const { shown, hours } = news(weather(), outside({ hours: [], hours_at: null }));
    expect(shown).toMatchObject({ kind: 'now', wet: 90 });
    expect(hours).toEqual([]);
  });

  test('a reading with no number says none, and the curve starts from what was forecast for this hour', () => {
    const { shown, hours } = news(weather({}, { temperature: null }));
    expect(shown).toMatchObject({ kind: 'now', cond: 'partlycloudy', temp: null });
    expect(hours[0]!.temp).toBe(30);
  });

  test('a source that says sunny at midnight is shown a clear night, and the other way round', () => {
    const sky = outside({ hours: [hour(0), hour(4, { condition: 'sunny' }), hour(18, { condition: 'clear-night' })] });
    const { shown, hours } = news(weather({}, { condition: 'sunny' }), sky);
    expect(shown).toMatchObject({ cond: 'clear-night' });
    expect(hours.map(({ cond }) => cond)).toEqual(['clear-night', 'clear-night', 'sunny']);
  });

  test('without the sun’s own times nothing is shaded or marked, and a house with no place keeps clock hours', () => {
    const { sun, isNight } = news(weather(), outside({ sun: null, place: null }));
    expect(sun).toBeNull();
    expect([isNight(Date.parse('2026-12-22T17:00:00Z')), isNight(Date.parse('2026-12-23T05:00:00Z'))]).toEqual([false, true]);
  });
});

describe('a picked moment', () => {
  test('an hour: its own sky, the temperature on the way to the next, and the day it falls in', () => {
    const picked = news(weather(), outside(), at('2026-12-23T08:30:00Z'));
    expect(picked.shown).toMatchObject({ kind: 'hour', at: Date.parse('2026-12-23T08:30:00Z'), cond: 'cloudy', temp: 18.5, feels: null, wet: 110, wind: 9, humidity: 70, day: { day: '2026-12-23' } });
    expect(whenWords(picked.shown, NOW)).toBe('Tomorrow, 3:30 AM');
    expect(whenWords(news(weather(), outside(), at('2026-12-23T02:00:00Z')).shown, NOW)).toBe('9 PM');
  });

  test('a day: its high, its low and its chance, at its noon in the house', () => {
    const picked = news(weather(), outside(), { kind: 'day', day: '2026-12-24' });
    expect(picked.shown).toMatchObject({ kind: 'day', at: Date.parse('2026-12-24T17:00:00Z'), cond: 'rainy', temp: 35, wet: 0, wind: null, day: { low: 19 } });
    expect([whenWords(picked.shown, NOW), dayWord('2026-12-24')]).toEqual(['Thursday', 'Thu']);
    expect(outsideFacts(picked, outside(), '°F')).toEqual([{ id: 'wet', name: 'Rain', value: '0%' }]);
  });

  test('a moment gone by, past the last hour, or on a day that is not forecast is now again', () => {
    for (const pick of [at('2026-12-22T21:49:00Z'), at('2026-12-24T12:00:00Z'), { kind: 'day', day: '2027-01-05' }] as OutsidePick[]) {
      expect(news(weather(), outside(), pick).shown.kind).toBe('now');
    }
  });
});

describe('when the weather is not known', () => {
  test('an old reading keeps its number and its age, and the sky is a plain one', () => {
    const old = news(weather({}, { observed_at: ago(3 * HOUR), stale: true }));
    expect(old.shown).toEqual({ kind: 'old', at: NOW.getTime(), temperature: '31°', word: 'Partly cloudy', age: '3 hours old', since: NOW.getTime() - 3 * HOUR, why: 'quiet' });
    expect(skyFor(old, outside(), '°F')).toEqual({ at: NOW.getTime(), place: { lat: 41, lon: -74 }, cond: 'clear-night' });
    expect(outsideFacts(old, outside(), '°F')).toEqual([]);
    // The hours are younger than the reading, so they are still shown, from this one on.
    expect([old.hours[0]!.temp, old.hours[0]!.cond]).toEqual([30, 'cloudy']);
    expect(news(weather({}, { observed_at: ago(10 * MIN), stale: true }), outside({ connected: false })).shown).toMatchObject({ kind: 'old', age: '10 minutes old', why: 'offline' });
  });

  test('nothing at all says why: no source, a house that does not answer, a source with nothing to say', () => {
    expect(news(undefined).shown).toEqual({ kind: 'none', at: NOW.getTime(), why: 'unset' });
    expect(news(weather({ now: null }), outside({ connected: false })).shown).toMatchObject({ kind: 'none', why: 'offline' });
    expect(news(weather({ now: null })).shown).toMatchObject({ kind: 'none', why: 'quiet' });
  });

  test('hours and days held over two hours on the wall’s own clock are not shown, nor any with no time', () => {
    const late = new Date(NOW.getTime() + 2 * HOUR);
    expect(news(weather(), outside(), null, late)).toMatchObject({ hours: [], days: [] });
    expect(news(weather({ forecast_at: null }), outside({ hours_at: null }))).toMatchObject({ hours: [], days: [] });
  });
});

describe('numbers and their units', () => {
  test('the sky is given metres a second and Celsius, and only from units it knows', () => {
    expect(skyFor(news(weather()), outside(), '°F')).toMatchObject({ cond: 'partlycloudy', bearing: 292, cloud: 40 });
    expect(skyFor(news(weather()), outside(), '°F').windMs).toBeCloseTo(3.75, 2);
    expect(skyFor(news(weather()), outside(), '°F').tempC).toBeCloseTo(-0.56, 2);
    const metric = outside({ air: { ...outside().air!, wind: 36, wind_unit: 'km/h' } });
    expect(skyFor(news(weather({}, { temperature: -4, unit: '°C' }), metric), metric, '°C')).toMatchObject({ tempC: -4 });
    expect(skyFor(news(weather(), metric), metric, '°C').windMs).toBeCloseTo(10, 1);
    const odd = outside({ air: { ...outside().air!, wind_unit: 'Bft' } });
    expect(skyFor(news(weather(), odd), odd, null)).toMatchObject({ windMs: undefined, tempC: undefined });
    // How cloudy it is was read now, so a picked hour goes by its own word.
    expect(skyFor(news(weather(), outside(), at('2026-12-23T08:00:00Z')), outside(), '°F').cloud).toBeUndefined();
    expect(skyFor(news(weather(), outside({ hours: [hour(0), hour(2, { condition: '' }), hour(3)] }), at('2026-12-22T23:20:00Z')), outside(), '°F').cond).toBe('clear-night');
  });

  test('each number the source gives is said, and nothing for what it leaves out', () => {
    const noon = new Date('2026-12-22T17:00:00Z');
    const sunny = weather({ forecast_at: noon.toISOString() }, { observed_at: noon.toISOString(), temperature: 44 });
    const facts = (o: MapOutside, w = sunny) => outsideFacts(outsideNews(w, o, noon), o, '°F').map(({ name, value }) => `${name} ${value}`);
    expect(facts(outside({ hours_at: null }))).toEqual(['Wind 8 mph W', 'Rain 90%', 'Humidity 61%', 'Pressure 30.1 inHg', 'UV index 1 low']);
    expect(facts(outside({ hours_at: null, chances: {}, air: { feels: null, humidity: null, wind: 3, wind_unit: null, bearing: null, pressure: 1013.4, pressure_unit: 'hPa', uv: 9, cloud: null } }))).toEqual(['Wind 3', 'Pressure 1013 hPa', 'UV index 9 very high']);
    expect(facts(outside({ hours_at: null, chances: {}, air: null }))).toEqual([]);
    // Near freezing it is snow that may fall; after dark nobody burns.
    expect(outsideFacts(news(weather()), outside(), '°F').map(({ name }) => name)).toEqual(['Wind', 'Snow', 'Humidity', 'Pressure']);
  });

  test('a temperature lies between its two nearest colours, in either unit', () => {
    expect(warmth(32, '°F')).toBe('color-mix(in srgb, var(--wx-t-10) 0%, var(--wx-t-32))');
    expect(warmth(21, '°F')).toBe('color-mix(in srgb, var(--wx-t-10) 50%, var(--wx-t-32))');
    expect(warmth(10, '°C')).toBe(warmth(50, '°F'));
    expect([warmth(-20, '°F'), warmth(120, '°F')]).toEqual(['var(--wx-t-10)', 'var(--wx-t-95)']);
  });

  test('times are the house’s own, whichever side of the clock change or of a half hour', () => {
    expect([timeWords(Date.parse('2026-12-22T21:34:00Z')), timeWords(Date.parse('2026-12-22T22:00:00Z'))]).toEqual(['4:34 PM', '5 PM']);
    expect([houseOffset(NOW.getTime()), houseOffset(Date.parse('2026-07-04T03:00:00Z'))]).toEqual([-300, -240]);
    setHouseTimeZone('Asia/Kolkata');
    expect(houseOffset(NOW.getTime())).toBe(330);
    setHouseTimeZone('America/New_York');
  });
});

describe('the lamps and the labels', () => {
  const house: House = {
    width: 1920, height: 1080, horizon: 300, bare: { looks: { clear: 'clear.webp' }, glows: {} },
    lights: { porch: { name: 'Porch', spot: [10, 20, 30, 40] }, attic: { name: 'Attic', spot: [1, 2, 3, 4] }, hall: { name: 'Hall', spot: [5, 6, 7, 8] } },
    places: { door: { at: [100, 200], tag: [90, 120] }, garage: { at: [300, 400], tag: [290, 320] } },
  };
  const lit = outside({
    lights: { hall: { entity: 'light.hall', on: null }, porch: { entity: 'light.porch', on: true }, cellar: { entity: 'light.cellar', on: true } },
    labels: [
      { place: 'door', name: null, light: 'porch' }, { place: 'garage', name: 'Garage door', value: 'Open', unit: null, tone: 'look' },
      { place: 'roof', name: 'Roof', value: '3', unit: 'kW', tone: 'flow' }, { place: 'garage', name: null, light: 'attic' },
    ],
  });

  test('a lamp is shown when the picture has it and the house has a light for it; one that cannot be read says so', () => {
    expect(outsideLamps(lit, house)).toEqual([
      { id: 'porch', name: 'Porch', spot: [10, 20, 30, 40], entity: 'light.porch', state: 'on' },
      { id: 'hall', name: 'Hall', spot: [5, 6, 7, 8], entity: 'light.hall', state: 'unknown' },
    ]);
  });

  test('with no picture every light the house names is still listed, by its own name, so it can be switched', () => {
    expect(outsideLamps(outside({ lights: { 'back-porch': { entity: 'light.back_porch', on: false } } }), null))
      .toEqual([{ id: 'back-porch', name: 'Back porch', spot: null, entity: 'light.back_porch', state: 'off' }]);
    expect(placedLabels(outsideLabels(lit, null))).toEqual([]);
    expect(outsideLabels(lit, null).map(({ name, value }) => `${name}: ${value}`)).toEqual(['Porch: On', 'Garage door: Open', 'Roof: 3']);
  });

  test('a label stands where the picture has its place, and is said even where it has none; a light’s label says what the lamp does', () => {
    const labels = outsideLabels(lit, house);
    expect(labels).toEqual([
      { id: 'door', name: 'Porch', value: 'On', unit: null, tone: 'on', lamp: outsideLamps(lit, house)[0]!, place: house.places.door! },
      { id: 'garage', name: 'Garage door', value: 'Open', unit: null, tone: 'look', lamp: null, place: house.places.garage! },
      { id: 'roof', name: 'Roof', value: '3', unit: 'kW', tone: 'flow', lamp: null, place: null },
    ]);
    expect(placedLabels(labels).map(({ id }) => id)).toEqual(['door', 'garage']);
  });

  test('how many are on, or that nobody can tell', () => {
    const lamps = outsideLamps(lit, house);
    expect([litWords(lamps), litWords(lamps.slice(1)), litWords([])]).toEqual(['1 on', 'can’t tell', 'can’t tell']);
  });

  test('a house that has not answered for a while keeps its forecast, and knows no lamp and no label', () => {
    const gone = unheard(lit);
    expect([gone.connected, gone.hours, gone.sun]).toEqual([false, lit.hours, lit.sun]);
    expect(outsideLamps(gone, house).map(({ state }) => state)).toEqual(['unknown', 'unknown']);
    expect(outsideLabels(gone, house).map(({ value, unit, tone }) => [value, unit, tone])).toEqual([
      ['Can’t tell', null, 'unknown'], ['Can’t tell', null, 'unknown'], ['Can’t tell', null, 'unknown'],
    ]);
    // What the house last said is not lost: hearing from it again needs nothing put back.
    expect(outsideLamps(lit, house)[0]!.state).toBe('on');
  });
});

describe('the week and the words', () => {
  test('all days hang on one scale, and the day the screen is about is marked', () => {
    const now = weekOf(news(weather()), NOW);
    expect([now.today, now.shown]).toEqual(['2026-12-22', '2026-12-22']);
    // 39 is the warmest of the seven and 17 the coldest; nothing leaves the scale.
    expect([now.down(39), now.down(28), now.down(17), now.down(50), now.down(-5)]).toEqual([0, 50, 100, 0, 100]);
    expect(weekOf(news(weather(), outside(), at('2026-12-23T08:00:00Z')), NOW).shown).toBe('2026-12-23');
    expect(weekOf(news(weather(), outside(), { kind: 'day', day: '2026-12-25' }), NOW).shown).toBe('2026-12-25');
    expect(weekOf(news(undefined), NOW).shown).toBe('2026-12-22');
  });

  test('a day is said in one line, with its chance only where it is worth a word', () => {
    const { days } = news(weather());
    expect(daySaid(days[0]!, '2026-12-22')).toBe('Today, Snow, 90 percent, high 33, low 17');
    expect(daySaid(days[2]!, '2026-12-22')).toBe('Thursday, December 24, Rain, high 35, low 19');
    expect(daySaid({ day: '2026-12-25', condition: 'odd', high: null, low: null, wet: null }, '2026-12-22')).toBe('Friday, December 25');
    expect(days.map(wetDay)).toEqual([90, null, null, null, null, null, null]);
  });

  test('the line under the temperature says as much as is known, and nothing for an old reading', () => {
    const words = (w: MapWeather | undefined, o = outside(), pick: OutsidePick = null) => spanWords(news(w, o, pick).shown).replaceAll('\u2002', ' ');
    expect(words(weather())).toBe('↑ 33° ↓ 17° · Feels like 24°');
    expect(words(weather(), outside({ air: null }))).toBe('↑ 33° ↓ 17°');
    expect(words(weather({ forecast: [] }))).toBe('Feels like 24°');
    expect(words(weather(), outside(), { kind: 'day', day: '2026-12-24' })).toBe('Low 19°');
    expect([words(weather({}, { observed_at: ago(3 * HOUR) })), words(undefined)]).toEqual(['', '']);
    expect(dateWords(NOW.getTime())).toBe('Tuesday, December 22');
  });
});
