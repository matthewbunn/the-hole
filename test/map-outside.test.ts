/**
 * Outside, server side (docs/LIVE-HOUSE.md): off until someone turns it on, one
 * door to the house's forecast, nothing made up where the house says nothing,
 * and the real house told only to the wall's own network and to people signed in.
 *
 * Every house, entity and picture here is made up.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { resetDemoState } from '../server/demo/index.ts';
import { configureHomeAssistant, HomeAssistantClient, type HAForecastHour, type HAState } from '../server/ha.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { outsideDefaults } from '../server/lib/wall-options.ts';
import * as house from '../server/modules/map/outside-house.ts';
import * as outside from '../server/modules/map/outside.ts';
import { saveSettings } from '../server/modules/map/settings.ts';
import * as weather from '../server/modules/map/weather.ts';
import { seedUsers } from '../server/seed.ts';

const SAMPLE = join(import.meta.dir, '../client/public/house/sample');
const ENTITY = 'weather.forecast_home';
const MIN = 60_000;
const HOUR = 60 * MIN;
const AT = new Date('2026-12-22T17:20:00Z');
const PICTURE = readFileSync(join(SAMPLE, 'snow-kitchen-glow.webp'));

const state = (entity_id: string, value: string, attributes: Record<string, unknown> = {}, last_updated = new Date(AT.getTime() - 5 * MIN).toISOString()): HAState =>
  ({ entity_id, state: value, attributes, last_updated });
const words = (entity_id: string, value: string, attributes: Record<string, unknown> = {}) => {
  const { value: said, unit, tone } = house.houseWords(state(entity_id, value, attributes));
  return [unit ? `${said} ${unit}` : said, tone];
};

/** A house client over a made-up house: its states, its hours, its settings, and everything it was asked. */
function home(states: HAState[], answers: { hours?: () => Response; days?: unknown[]; config?: () => Response } = {}) {
  const asked: string[] = [];
  class Socket {
    readyState = 1;
    onmessage: ((e: { data: string }) => void) | null = null;
    onopen = null; onerror = null; onclose = null;
    constructor() { queueMicrotask(() => this.emit({ type: 'auth_required' })); }
    emit(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
    send(raw: string) {
      const m = JSON.parse(raw);
      queueMicrotask(() => {
        if (m.type === 'auth') this.emit({ type: 'auth_ok' });
        else if (m.type === 'ping') this.emit({ type: 'pong', id: m.id });
        else this.emit({ id: m.id, type: 'result', success: true, result: null });
      });
    }
    close() { this.readyState = 3; }
  }
  const client = new HomeAssistantClient('http://ha.fixture.invalid', 'fixture-only', {
    WebSocket: Socket as unknown as typeof WebSocket,
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    fetch: (async (input: unknown, init: RequestInit = {}) => {
      const path = new URL(String(input)).pathname;
      if (path === '/api/states') return Response.json(states);
      if (path === '/api/config') { asked.push('place'); return answers.config?.() ?? Response.json({ latitude: 51.4778, longitude: -0.0015 }); }
      if (path === '/api/services/weather/get_forecasts') {
        const { type } = JSON.parse(String(init.body)); asked.push(type);
        if (type === 'hourly') return answers.hours?.() ?? hourly(AT.getTime());
        return Response.json({ changed_states: [], service_response: { [ENTITY]: { forecast: answers.days ?? [] } } });
      }
      return Response.json([]);
    }) as typeof fetch,
  });
  return { client, asked, answers };
}
const hourly = (from: number, count = 30) => Response.json({ changed_states: [], service_response: { [ENTITY]: { forecast:
  Array.from({ length: count }, (_, i) => ({ datetime: new Date(Math.floor(from / HOUR) * HOUR + i * HOUR).toISOString(), condition: 'cloudy', temperature: 30 + i, precipitation_probability: 10 })),
} } });
const SKY = (over: Record<string, unknown> = {}, value = 'cloudy') => state(ENTITY, value, { temperature: 31, temperature_unit: '°F', supported_features: 3, ...over });
const VIEWER = { known: true };
const DEVICES = [{ entity_id: 'light.porch', kind: 'light' }, { entity_id: 'switch.string_lights', kind: 'switch' }, { entity_id: 'binary_sensor.garage', kind: 'door' }];

let tmp: string;
const KEYS = ['BURROW_OUTSIDE', 'BURROW_WEATHER_ENTITY', 'BURROW_HOUSE_CONFIG', 'BURROW_HOUSE_DIR', 'BURROW_WALL_NETS', 'BURROW_DEMO_MODE'] as const;
const before = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'hearth-outside-')); });
beforeEach(() => {
  process.env.BURROW_WEATHER_ENTITY = ENTITY;
  process.env.BURROW_HOUSE_CONFIG = join(tmp, 'none.json');
  process.env.BURROW_HOUSE_DIR = join(tmp, 'none');
  delete process.env.BURROW_OUTSIDE;
});
afterEach(() => {
  configureHomeAssistant(null);
  for (const key of KEYS) { if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key]; }
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** Write the household's file and use it. */
function named(config: unknown): void {
  const path = join(tmp, `${rid('house')}.json`);
  writeFileSync(path, JSON.stringify(config));
  process.env.BURROW_HOUSE_CONFIG = path;
}

/** Write a file as if `minutes` had gone by since the last one. */
function changed(path: string, content: string | Uint8Array, minutes: number): void {
  writeFileSync(path, content);
  const at = new Date(Date.now() + minutes * MIN);
  utimesSync(path, at, at);
}

describe('which lamp is which light, and what a label reads', () => {
  test('a good file is taken as written; every broken entry is left out and the rest stands', () => {
    const config = house.parseHouseConfig({
      lights: { porch: 'light.porch', holiday: 'switch.string_lights', Kitchen: 'light.kitchen', 'a/b': 'light.x', living: 'camera.living', path: 'light.path; drop', garage: 7 },
      labels: [
        { place: 'garage', name: ' Garage door ', entity: 'cover.garage_door' },
        { place: 'car', name: 'Car', entity: 'binary_sensor.car_charging', also: 'sensor.car_battery' },
        { place: 'porch', light: 'porch' },
        { place: 'garage', name: 'Twice', entity: 'lock.back' },
        { place: 'hall', light: 'nobody' },
        { place: 'door', entity: 'lock.front_door' },
        { place: 'person', name: 'Alex', entity: 'person.alex' },
        { place: 'cam', name: 'Camera', entity: 'camera.porch' },
        { place: 'run', name: 'Run', entity: 'script.goodnight' },
        'nonsense', null,
      ],
    });
    expect(config).toEqual({
      lights: { porch: 'light.porch', holiday: 'switch.string_lights' },
      labels: [
        { place: 'garage', name: 'Garage door', entity: 'cover.garage_door', also: null },
        { place: 'car', name: 'Car', entity: 'binary_sensor.car_charging', also: 'sensor.car_battery' },
        { place: 'porch', name: null, light: 'porch' },
      ],
    });
    for (const nothing of [null, 7, 'x', [], {}, { lights: [], labels: {} }]) expect(house.parseHouseConfig(nothing)).toEqual({ lights: {}, labels: [] });
    const many = Array.from({ length: 20 }, (_, i) => ({ place: `p${i}`, name: 'x', entity: 'sensor.x' }));
    expect(house.parseHouseConfig({ labels: many }).labels.length).toBe(8);
  });

  test('the example file is taken whole, and names only what the made-up house has', () => {
    const example = JSON.parse(readFileSync(join(import.meta.dir, '../data/house.example.json'), 'utf8'));
    const sample = JSON.parse(readFileSync(join(SAMPLE, 'house.json'), 'utf8'));
    const { lights, labels } = house.parseHouseConfig(example);
    expect([lights, labels.length]).toEqual([example.lights, example.labels.length]);
    expect(Object.keys(sample.lights)).toEqual(expect.arrayContaining(Object.keys(lights)));
    expect(Object.keys(sample.places)).toEqual(expect.arrayContaining(labels.map(({ place }) => place)));
  });

  test('the file is read again when it changes, and a missing or broken one is an empty house', () => {
    named({ lights: { porch: 'light.porch' } });
    expect(house.readHouseConfig().lights).toEqual({ porch: 'light.porch' });
    changed(process.env.BURROW_HOUSE_CONFIG!, JSON.stringify({ lights: { path: 'light.path' } }), 1);
    expect(house.readHouseConfig().lights).toEqual({ path: 'light.path' });
    changed(process.env.BURROW_HOUSE_CONFIG!, '{ "lights": ', 2);
    expect(house.readHouseConfig()).toEqual({ lights: {}, labels: [] });
    process.env.BURROW_HOUSE_CONFIG = join(tmp, 'nowhere.json');
    expect(house.readHouseConfig()).toEqual({ lights: {}, labels: [] });
  });

  test('each kind of thing says its state in a plain word, and what is worth a look stands out', () => {
    expect(words('cover.garage_door', 'closed', { device_class: 'garage' })).toEqual(['Closed', 'plain']);
    expect(words('cover.garage_door', 'open', { device_class: 'garage' })).toEqual(['Open', 'look']);
    expect(words('cover.garage_door', 'opening', { device_class: 'garage' })).toEqual(['Opening', 'plain']);
    expect(words('cover.blind', 'open', { device_class: 'blind' })).toEqual(['Open', 'plain']);
    expect(words('lock.front_door', 'locked')).toEqual(['Locked', 'plain']);
    expect(words('lock.front_door', 'unlocked')).toEqual(['Unlocked', 'look']);
    expect(words('lock.front_door', 'jammed')).toEqual(['Jammed', 'look']);
    expect(words('binary_sensor.front', 'on', { device_class: 'door' })).toEqual(['Open', 'look']);
    expect(words('binary_sensor.front', 'off', { device_class: 'door' })).toEqual(['Closed', 'plain']);
    expect(words('binary_sensor.cellar', 'on', { device_class: 'moisture' })).toEqual(['Wet', 'look']);
    expect(words('binary_sensor.smoke', 'on', { device_class: 'smoke' })).toEqual(['Check it', 'look']);
    expect(words('binary_sensor.car', 'on', { device_class: 'battery_charging' })).toEqual(['Charging', 'flow']);
    expect(words('binary_sensor.car', 'off', { device_class: 'plug' })).toEqual(['Unplugged', 'plain']);
    expect(words('device_tracker.car', 'home')).toEqual(['Home', 'plain']);
    expect(words('device_tracker.car', 'Work')).toEqual(['Away', 'plain']);
    expect(words('light.porch', 'on')).toEqual(['On', 'on']);
    expect(words('switch.pump', 'off')).toEqual(['Off', 'off']);
    expect(words('climate.hall', 'heat', { current_temperature: 68.6 })).toEqual(['69°', 'plain']);
    expect(words('sensor.power', '870', { device_class: 'power', unit_of_measurement: 'W' })).toEqual(['0.87 kW', 'flow']);
    expect(words('sensor.power', '42.4', { device_class: 'power', unit_of_measurement: 'W' })).toEqual(['42 W', 'flow']);
    expect(words('sensor.power', '-1.25', { device_class: 'power', unit_of_measurement: 'kW' })).toEqual(['-1.25 kW', 'plain']);
    expect(words('sensor.battery', '81.6', { unit_of_measurement: '%' })).toEqual(['82%', 'plain']);
    expect(words('sensor.sauna', '180.4', { unit_of_measurement: '°F' })).toEqual(['180°', 'plain']);
    expect(words('sensor.rain', '1.24', { unit_of_measurement: 'mm' })).toEqual(['1.2 mm', 'plain']);
    expect(words('sensor.bins', 'garden_waste')).toEqual(['Garden waste', 'plain']);
  });

  test('no answer is "Can’t tell", never a guess', () => {
    for (const [entity, value] of [['lock.x', 'unavailable'], ['cover.x', 'unknown'], ['light.x', 'unavailable'], ['cover.x', 'ajar'], ['binary_sensor.x', 'maybe'], ['climate.x', 'heat'], ['sensor.x', ' ']]) {
      expect(words(entity!, value!), `${entity} ${value}`).toEqual(['Can’t tell', 'unknown']);
    }
    expect(house.houseWords(undefined).tone).toBe('unknown');
  });

  test('a second reading goes beside the first, and is left out when it cannot be told', () => {
    const car = state('binary_sensor.car', 'on', { device_class: 'battery_charging' });
    const battery = (value: string) => state('sensor.car', value, { unit_of_measurement: '%' });
    expect(house.labelWords(car, battery('82'))).toEqual({ value: 'Charging', unit: '82%', tone: 'flow' });
    expect(house.labelWords(car, battery('unavailable'))).toEqual({ value: 'Charging', unit: null, tone: 'flow' });
    expect(house.labelWords(undefined, battery('82'))).toEqual({ value: 'Can’t tell', unit: null, tone: 'unknown' });
  });
});

describe('the household’s own pictures', () => {
  test('house.json is checked: a wrong name, box or number is left out, and with no look it is no house', () => {
    const glow = { src: 'porch-glow.webp', box: [1, 2, 3, 4] };
    const parsed = house.parseHouseManifest({
      width: 1920, height: 1080, horizon: 265, far: 'far.webp', secret: 'x',
      bare: { looks: { clear: 'clear.webp', night: '../night.webp', dusk: '/etc/passwd', noon: 'noon.webp' }, glows: { porch: glow, Kitchen: glow, path: { src: 'a.svg', box: [1, 2, 3, 4] }, hall: { src: 'hall.webp', box: [1, 2, 3] } } },
      snow: { looks: {} },
      lights: { porch: { name: 'Porch', spot: [10, 20, 30, 40] }, path: { name: '', spot: [1, 1, 1, 1] } },
      places: { garage: { at: [1, 2], tag: [3, 4] }, power: { at: [1, 2], tag: [3, 4], path: 'M1 2 C3 4 5 6 7 8' }, odd: { at: [1], tag: [2, 3] }, bad: { at: [1, 2], tag: [3, 4], path: 'M1 2"/><script>' } },
    });
    expect(parsed).toEqual({
      width: 1920, height: 1080, horizon: 265, far: 'far.webp',
      bare: { looks: { clear: 'clear.webp' }, glows: { porch: glow } },
      lights: { porch: { name: 'Porch', spot: [10, 20, 30, 40] } },
      places: { garage: { at: [1, 2], tag: [3, 4] }, power: { at: [1, 2], tag: [3, 4], path: 'M1 2 C3 4 5 6 7 8' }, bad: { at: [1, 2], tag: [3, 4] } },
    } as never);
    for (const none of [null, [], {}, { width: 1920, height: 1080 }, { width: 1920, height: 1080, bare: { looks: { clear: 'c.gif' } } }, { width: 9e9, height: 1080, bare: { looks: { clear: 'c.webp' } } }]) {
      expect(house.parseHouseManifest(none)).toBeNull();
    }
  });

  test('only a picture the file names is handed out, as itself, and never through a link or a wrong name', () => {
    const dir = join(tmp, rid('pictures'));
    mkdirSync(dir);
    writeFileSync(join(tmp, 'private.webp'), PICTURE);
    writeFileSync(join(dir, 'clear.webp'), PICTURE);
    writeFileSync(join(dir, 'spare.webp'), PICTURE);
    writeFileSync(join(dir, 'night.webp'), 'not a picture');
    symlinkSync(join(tmp, 'private.webp'), join(dir, 'dusk.webp'));
    writeFileSync(join(dir, 'house.json'), JSON.stringify({ width: 1920, height: 1080, bare: { looks: { clear: 'clear.webp', night: 'night.webp', dusk: 'dusk.webp', overcast: 'gone.webp' } } }));
    process.env.BURROW_HOUSE_DIR = dir;
    const picture = house.housePicture('clear.webp')!;
    expect([picture.mime, Buffer.from(picture.bytes).equals(PICTURE)]).toEqual(['image/webp', true]);
    for (const name of ['spare.webp', 'night.webp', 'dusk.webp', 'gone.webp', 'house.json', '../private.webp', '', 'clear.webp/', 'CLEAR.webp']) {
      expect(house.housePicture(name), name).toBeNull();
    }
  });

  test('the version changes when a picture does, so a browser asks again', () => {
    const dir = join(tmp, rid('pictures'));
    mkdirSync(dir);
    process.env.BURROW_HOUSE_DIR = dir;
    expect([house.ownHouse(), house.houseVersion()]).toEqual([null, '0']);
    writeFileSync(join(dir, 'clear.webp'), PICTURE);
    writeFileSync(join(dir, 'house.json'), JSON.stringify({ width: 1920, height: 1080, bare: { looks: { clear: 'clear.webp' } } }));
    const first = house.houseVersion();
    changed(join(dir, 'clear.webp'), PICTURE, 1);
    expect(house.houseVersion()).not.toBe(first);
  });

  test('the made-up house passes the same check, with a lamp for every glow and a place for every label', () => {
    const sample = house.parseHouseManifest(JSON.parse(readFileSync(join(SAMPLE, 'house.json'), 'utf8')))!;
    expect(sample).not.toBeNull();
    expect([...house.houseFiles(sample)].sort()).toEqual(readdirSync(SAMPLE).filter((name) => name !== 'house.json').sort());
  });
});

describe('the numbers handed on', () => {
  const hour = (offset: number, over: Partial<HAForecastHour> = {}): HAForecastHour =>
    ({ datetime: new Date(Date.UTC(2026, 11, 22, 17 + offset)).toISOString(), condition: 'rainy', temperature: 40 + offset, chance: 60, wind: 9, bearing: 200, humidity: 80, ...over });

  test('the hours start with this one, in order, once each, and one with no temperature is left out', () => {
    const hours = outside.hoursAhead([hour(2), hour(-1), hour(0), hour(1, { condition: null }), hour(2, { temperature: 99 }), hour(3, { temperature: null }), hour(4)], AT.getTime(), AT.getTime());
    expect(hours.map(({ at, temperature }) => [at.slice(11, 16), temperature])).toEqual([['17:00', 40], ['18:00', 41], ['19:00', 42], ['21:00', 44]]);
    expect(hours[1]).toEqual({ at: '2026-12-22T18:00:00.000Z', condition: '', temperature: 41, chance: 60, wind: 9, bearing: 200, humidity: 80 });
    expect(outside.hoursAhead(Array.from({ length: 48 }, (_, i) => hour(i)), AT.getTime(), AT.getTime()).length).toBe(outside.OUTSIDE_HOURS);
  });

  test('hours never read, read over two hours ago, or from the future, are no hours', () => {
    const at = AT.getTime();
    expect(outside.hoursAhead([hour(0)], null, at)).toEqual([]);
    expect(outside.hoursAhead([hour(0)], at - 2 * HOUR - 1, at)).toEqual([]);
    expect(outside.hoursAhead([hour(0)], at + 2 * MIN, at)).toEqual([]);
  });

  test('the sun is only what the house says', () => {
    expect(outside.sunNow(state('sun.sun', 'below_horizon', { next_rising: '2026-12-23T12:18:00+00:00', next_setting: '2026-12-23T21:35:00+00:00' })))
      .toEqual({ up: false, rising: '2026-12-23T12:18:00.000Z', setting: '2026-12-23T21:35:00.000Z' });
    expect(outside.sunNow(state('sun.sun', 'above_horizon', { next_rising: 'soon' }))).toEqual({ up: true, rising: null, setting: null });
    expect(outside.sunNow(state('sun.sun', 'unavailable'))).toBeNull();
    expect(outside.sunNow(undefined)).toBeNull();
  });

  test('a number the weather entity does not give is null, never nought', () => {
    expect(outside.airNow(state(ENTITY, 'sunny', { humidity: 45, wind_speed: 6, wind_speed_unit: 'mph', pressure: '30', uv_index: -1, wind_bearing: 'NW' })))
      .toEqual({ feels: null, humidity: 45, wind: 6, wind_unit: 'mph', bearing: null, pressure: null, pressure_unit: null, uv: null, cloud: null });
  });

  test('snow lies after the last of it until it turns mild, in either unit', () => {
    const now = (condition: string, temperature: number | null, unit = '°F', stale = false) => ({ condition, temperature, unit, observed_at: AT.toISOString(), stale });
    const at = AT.getTime();
    expect(outside.snowedAt(null, now('snowy', 30), at)).toBe(at);
    expect(outside.snowedAt(null, now('snowy-rainy', 34), at)).toBe(at);
    expect(outside.snowedAt(5, now('sunny', 33), at)).toBe(5);
    expect(outside.snowedAt(5, now('sunny', 41), at)).toBeNull();
    expect(outside.snowedAt(5, now('sunny', 2, '°C'), at)).toBe(5);
    expect(outside.snowedAt(5, now('sunny', 5, '°C'), at)).toBeNull();
    expect(outside.snowedAt(5, now('sunny', null), at)).toBe(5);
    // An old reading, or none, says nothing about the ground.
    expect(outside.snowedAt(5, now('sunny', 60, '°F', true), at)).toBe(5);
    expect(outside.snowedAt(5, null, at)).toBe(5);
  });
});

describe('what a screen is told', () => {
  const later = (ms: number) => new Date(AT.getTime() + ms);
  const view = (client: HomeAssistantClient | undefined, at = AT, settings = {}, viewer = VIEWER) =>
    outside.outsideView({ outside_page: true, ...settings }, client, DEVICES, viewer, at);

  test('off everywhere: no key, and the house is asked nothing', async () => {
    const f = home([SKY()]);
    await f.client.start();
    try {
      expect(outside.outsideView({}, f.client, DEVICES, VIEWER, AT)).toBeUndefined();
      expect(outsideDefaults({})).toEqual({ outside_page: false, outside_board: false, outside_rest: false, outside_motion: true, outside_quality: 'auto' });
      expect(f.asked).toEqual([]);
    } finally { f.client.stop(); }
  });

  test('BURROW_OUTSIDE names the places, and a saved switch wins over it', () => {
    process.env.BURROW_OUTSIDE = 'page, Rest';
    expect(outside.outsideView({}, undefined, [], VIEWER, AT)).toMatchObject({ page: true, board: false, rest: true });
    expect(outside.outsideView({ outside_rest: false, outside_quality: 'low', outside_motion: false }, undefined, [], VIEWER, AT)).toMatchObject({ page: true, rest: false, quality: 'low', motion: false });
    expect(outside.outsideView({ outside_page: false, outside_rest: false }, undefined, [], VIEWER, AT)).toBeUndefined();
    expect([outside.pageIsOn({}), outside.pageIsOn({ outside_page: false })]).toEqual([true, false]);
  });

  test('the first answer waits for nothing; the next carries the hours and the rounded place', async () => {
    const f = home([SKY(), state('sun.sun', 'above_horizon', { next_rising: '2026-12-23T12:18:00Z', next_setting: '2026-12-22T21:34:00Z' })]);
    await f.client.start();
    try {
      expect(view(f.client)).toMatchObject({ sample: false, connected: true, hours: [], hours_at: null, place: null, sun: { up: true }, snow: false });
      await outside.outsideSettled(f.client);
      const next = view(f.client, later(MIN))!;
      expect(next.place).toEqual({ lat: 51, lon: 0 });
      expect([next.hours.length, next.hours_at, next.hours[0]!.at]).toEqual([25, AT.toISOString(), '2026-12-22T17:00:00.000Z']);
      // Nothing about where the house is, past whole degrees, and no entity but the lamps' own.
      expect(JSON.stringify(next)).not.toContain('51.4');
      expect(f.asked).toEqual(['place', 'hourly']);
    } finally { f.client.stop(); }
  });

  test('the hours are asked every thirty minutes, five after a failure, and are gone two hours after the last good read', async () => {
    const f = home([SKY()]);
    await f.client.start();
    const hourlies = () => f.asked.filter((type) => type === 'hourly').length;
    const ask = async (ms: number) => { view(f.client, later(ms)); await outside.outsideSettled(f.client); };
    try {
      await ask(0); await ask(weather.FORECAST_EVERY_MS - 1);
      expect(hourlies()).toBe(1);
      f.answers.hours = () => new Response('no', { status: 500 });
      await ask(weather.FORECAST_EVERY_MS); await ask(weather.FORECAST_EVERY_MS + weather.FORECAST_RETRY_MS - 1);
      expect(hourlies()).toBe(2);
      expect(view(f.client, later(weather.FORECAST_EVERY_MS + MIN))!.hours_at).toBe(AT.toISOString());
      await ask(weather.FORECAST_EVERY_MS + weather.FORECAST_RETRY_MS);
      expect(hourlies()).toBe(3);
      expect(view(f.client, later(2 * HOUR + 1))).toMatchObject({ hours: [], hours_at: null });
      // The place is asked once a day, not with every forecast.
      expect(f.asked.filter((type) => type === 'place').length).toBe(1);
    } finally { f.client.stop(); }
  });

  test('the chance of rain by day comes with the days the wall already reads, and goes with them', async () => {
    const day = (date: string, precipitation_probability?: number) => ({ datetime: `${date}T17:00:00Z`, condition: 'rainy', temperature: 40, templow: 30, precipitation_probability });
    const f = home([SKY()], { days: [day('2026-12-21', 90), day('2026-12-22', 70), day('2026-12-23'), day('2026-12-24', 0)] });
    await f.client.start();
    try {
      expect(view(f.client)!.chances).toEqual({});
      await weather.readForecast(f.client, ENTITY, () => AT.getTime());
      expect(view(f.client, later(MIN))!.chances).toEqual({ '2026-12-22': 70, '2026-12-24': 0 });
      expect(view(f.client, AT, { outside_page: false, outside_board: true })!.chances).toEqual({});
      expect(view(f.client, later(2 * HOUR + MIN))!.chances).toEqual({});
    } finally { f.client.stop(); }
  });

  test('a source with no hours, or a sky shown only behind the board, is never asked for them', async () => {
    for (const [sky, settings] of [[SKY({ supported_features: 1 }), {}], [SKY({ supported_features: undefined }), {}], [SKY(), { outside_page: false, outside_board: true }]] as const) {
      const f = home([sky]);
      await f.client.start();
      try {
        expect(view(f.client, AT, settings)).toBeDefined();
        await outside.outsideSettled(f.client);
        expect(f.asked).toEqual(['place']);
      } finally { f.client.stop(); }
    }
  });

  test('a house that has not been told where it is, or refuses to say, has no place, and nothing is guessed', async () => {
    for (const config of [() => Response.json({ latitude: 0, longitude: 0 }), () => Response.json({}), () => new Response('no', { status: 401 })]) {
      const f = home([SKY()], { config });
      await f.client.start();
      try {
        view(f.client); await outside.outsideSettled(f.client);
        expect(view(f.client, later(MIN))).toMatchObject({ place: null, sun: null });
      } finally { f.client.stop(); }
    }
  });

  test('lamps are the Map’s own devices, on, off or not known; a label for a lamp needs that lamp', async () => {
    named({
      lights: { porch: 'light.porch', holiday: 'switch.string_lights', garage: 'binary_sensor.garage', path: 'light.not_on_the_map' },
      labels: [{ place: 'porch', light: 'porch' }, { place: 'path', light: 'path' }, { place: 'garage', name: 'Garage door', entity: 'binary_sensor.garage' }],
    });
    const f = home([SKY(), state('light.porch', 'on'), state('switch.string_lights', 'unavailable'), state('binary_sensor.garage', 'on', { device_class: 'garage_door' })]);
    await f.client.start();
    try {
      expect(view(f.client)).toMatchObject({
        lights: { porch: { entity: 'light.porch', on: true }, holiday: { entity: 'switch.string_lights', on: null } },
        labels: [{ place: 'porch', name: null, light: 'porch' }, { place: 'garage', name: 'Garage door', value: 'Open', unit: null, tone: 'look' }],
      });
      expect(Object.keys(view(f.client)!.lights)).toEqual(['porch', 'holiday']);
    } finally { f.client.stop(); }
    // The same house, out of reach: nothing it said before is told as if it were now.
    const gone = view(f.client)!;
    expect(gone).toMatchObject({ connected: false, air: null, sun: null, lights: { porch: { on: null } } });
    expect(gone.labels.at(-1)).toMatchObject({ value: 'Can’t tell', tone: 'unknown' });
  });

  test('a viewer off the wall’s network is told of no label and no real picture', async () => {
    named({ lights: { porch: 'light.porch' }, labels: [{ place: 'garage', name: 'Garage door', entity: 'binary_sensor.garage' }] });
    process.env.BURROW_HOUSE_DIR = SAMPLE;
    const f = home([SKY(), state('light.porch', 'on'), state('binary_sensor.garage', 'on')]);
    await f.client.start();
    try {
      expect(view(f.client, AT, {}, { known: false })).toMatchObject({ labels: [], house: null, lights: { porch: { on: true } } });
      expect(view(f.client)!.house).toMatch(/^[0-9a-z]{6,}$/);
    } finally { f.client.stop(); }
  });

  test('it remembers that it snowed, for a day', async () => {
    const states = [SKY({ temperature: 28 }, 'snowy')];
    const f = home(states);
    await f.client.start();
    try {
      expect(view(f.client)!.snow).toBe(true);
      // The reading grows old with nobody to update it; the snow lies on, and a day later it is no longer claimed.
      expect(view(f.client, later(3 * HOUR))!.snow).toBe(true);
      expect(view(f.client, later(25 * HOUR))!.snow).toBe(false);
    } finally { f.client.stop(); }
  });
});

describe('at the wall and signed in', () => {
  type App = ReturnType<typeof createApp>;
  const WALL = '192.0.2.42';
  const app = (): App => { const a = createApp(join(tmp, `${rid('outside')}.sqlite`)); seedUsers(a.db); return a; };
  const get = (a: App, path: string, init: { ip?: string; cookie?: string; headers?: Record<string, string> } = {}) =>
    a.fetch(new Request(`http://hearth.local${path}`, { headers: { host: 'hearth.local', ...(init.cookie ? { cookie: init.cookie } : {}), ...init.headers } }), init.ip ?? WALL);
  const signedIn = (a: App): string => {
    const raw = rid('outside-session') + crypto.randomUUID();
    const user = a.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()!.id;
    a.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
      .run(sha256(raw), user, new Date().toISOString(), new Date(Date.now() + HOUR).toISOString(), 'test');
    return `${COOKIE}=${raw}`;
  };
  beforeEach(() => { process.env.BURROW_WALL_NETS = WALL; });

  test('the Map block has no such key until a switch is on; then it does, with the labels only for the wall', async () => {
    named({ labels: [{ place: 'garage', name: 'Garage door', entity: 'cover.garage_door' }] });
    const a = app();
    const block = async (ip?: string) => (await (await get(a, '/api/panel', { ip })).json()).blocks.map;
    try {
      expect(Object.keys(await block())).not.toContain('outside');
      saveSettings(a.db, { outside_rest: true });
      expect((await block()).outside).toMatchObject({ page: false, rest: true, connected: false, labels: [{ name: 'Garage door', tone: 'unknown' }] });
      expect((await block('192.0.2.99')).outside.labels).toEqual([]);
      saveSettings(a.db, { outside_rest: null });
      expect(Object.keys(await block())).not.toContain('outside');
    } finally { a.db.close(); }
  });

  test('the real pictures answer the wall’s own network and people signed in, and nobody else', async () => {
    const dir = join(tmp, rid('pictures'));
    cpSync(SAMPLE, dir, { recursive: true });
    process.env.BURROW_HOUSE_DIR = dir;
    const a = app();
    try {
      for (const [base, init] of [['/api/panel/m/map/house', {}], ['/api/m/map/house', { cookie: signedIn(a), ip: '192.0.2.99' }]] as const) {
        const listed = await get(a, `${base}/house.json`, init);
        expect([listed.status, (await listed.json()).width]).toEqual([200, 1920]);
        const picture = await get(a, `${base}/snow-kitchen-glow.webp`, init);
        expect([picture.status, picture.headers.get('content-type'), picture.headers.get('x-content-type-options')]).toEqual([200, 'image/webp', 'nosniff']);
        expect(picture.headers.get('cache-control')).toContain('private');
        for (const name of ['nothing.webp', '..%2Fhouse.json', '%2e%2e/%2e%2e/package.json', 'house.json%00.webp']) {
          expect((await get(a, `${base}/${name}`, init)).status, name).toBe(404);
        }
      }
      expect((await get(a, '/api/panel/m/map/house/house.json', { ip: '192.0.2.99' })).status).toBe(404);
      expect((await get(a, '/api/panel/m/map/house/house.json', { headers: { 'x-forwarded-for': WALL } })).status).toBe(404);
      expect((await get(a, '/api/m/map/house/house.json')).status).toBe(401);
    } finally { a.db.close(); }
  });

  test('signed in, the page answers only while it is on, and the Map says whether it is', async () => {
    const a = app();
    const cookie = signedIn(a);
    try {
      expect((await get(a, '/api/m/map/outside', { cookie })).status).toBe(404);
      expect(Object.keys(await (await get(a, '/api/m/map/state', { cookie })).json())).not.toContain('outside');
      saveSettings(a.db, { outside_page: true });
      const answer = await (await get(a, '/api/m/map/outside', { cookie, ip: '192.0.2.99' })).json();
      expect(answer.outside).toMatchObject({ page: true, connected: false });
      expect((await (await get(a, '/api/m/map/state', { cookie })).json()).outside).toBe(true);
      expect((await get(a, '/api/m/map/outside')).status).toBe(401);
    } finally { a.db.close(); }
  });

  test('the wall reads its open page by a route of its own: the same house, and labels only for its own network', async () => {
    named({ labels: [{ place: 'garage', name: 'Garage door', entity: 'cover.garage_door' }] });
    const a = app();
    const read = (init: Parameters<typeof get>[2] = {}) => get(a, '/api/panel/m/map/outside', init);
    try {
      expect((await read()).status).toBe(404);
      // The resting screen alone has no page to read.
      saveSettings(a.db, { outside_rest: true });
      expect((await read()).status).toBe(404);
      saveSettings(a.db, { outside_page: true });
      const answer = await (await read()).json();
      expect(answer).toEqual({ weather: null, outside: (await (await get(a, '/api/panel')).json()).blocks.map.outside });
      expect(answer.outside.labels).toEqual([{ place: 'garage', name: 'Garage door', value: 'Can’t tell', unit: null, tone: 'unknown' }]);
      expect((await (await read({ ip: '192.0.2.99' })).json()).outside.labels).toEqual([]);
      expect((await read({ headers: { 'x-forwarded-for': WALL } })).status).toBe(404);
    } finally { a.db.close(); }
  });

  test('the demo house has all of it, from memory: nothing is written', async () => {
    process.env.BURROW_DEMO_MODE = 'on';
    process.env.BURROW_OUTSIDE = 'page';
    delete process.env.BURROW_WEATHER_ENTITY;
    resetDemoState();
    const a = app();
    const rows = () => a.db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'map_%'").all()
      .map(({ name }) => a.db.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${name}`).get()!.n);
    try {
      const empty = rows();
      await get(a, '/api/panel');
      await Bun.sleep(5);
      const shown = (await (await get(a, '/api/panel')).json()).blocks.map.outside;
      expect([shown.sample, shown.hours.length, shown.connected, shown.place.lat]).toEqual([true, 25, true, 40]);
      expect(Date.parse(shown.sun.rising)).toBeGreaterThan(Date.now());
      expect(shown.sun.up).toBe(shown.sun.setting < shown.sun.rising);
      const sample = JSON.parse(readFileSync(join(SAMPLE, 'house.json'), 'utf8'));
      expect(Object.keys(sample.bare.glows)).toEqual(expect.arrayContaining(Object.keys(shown.lights)));
      expect(shown.labels.every((label: { tone?: string }) => label.tone !== 'unknown')).toBe(true);
      expect(rows()).toEqual(empty);
    } finally { a.db.close(); resetDemoState(); }
  });
});
