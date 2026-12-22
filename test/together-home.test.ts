import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { openDb, type DB } from '../server/db.ts';
import { configureHomeAssistant, currentHomeAssistant, type HomeAssistantClient } from '../server/ha.ts';
import type { TogetherContext } from '../server/modules/map/together/core.ts';
import { act, read, tick, validate } from '../server/modules/map/together/home.ts';

describe('Together · home', () => {
  let db: DB;
  let ctx: TogetherContext;
  let before: HomeAssistantClient | undefined;
  let saved: unknown;
  let fresh: boolean;
  let states: Record<string, string>;
  let lights: string[];
  let oldWeather: string | undefined;

  beforeEach(() => {
    db = openDb(':memory:');
    const people = ['alex', 'sam'].map(username => ({ username, name: username.toUpperCase(), id: username, glyph: '✦', birthday: null }));
    ctx = {
      db, wall: false, now: Date.parse('2026-01-02T10:00:00Z'), me: people[0], people,
      config: {
        people: {
          alex: { tracker: 'person.a', room: 'sensor.a', near: 'binary_sensor.a', headingHome: 'sensor.route', eta: 'sensor.time' },
          sam: { tracker: 'binary_sensor.home', near: 'binary_sensor.s', room: 'sensor.s' },
        },
        rooms: { 'East wing': 'kitchen' }, dog: { room: 'sensor.dog', name: 'Biscuit' },
        welcomeLight: 'light.hall', devices: { Door: 'binary_sensor.door', Other: 'sensor.secret' },
      },
      load: <T>(fallback: T) => (saved ?? fallback) as T,
      save: data => { saved = data; },
    };
    saved = undefined;
    fresh = true;
    lights = [];
    states = {
      'person.a': 'home', 'sensor.a': 'East_wing', 'sensor.s': 'unavailable', 'sensor.dog': 'Living Room',
      'binary_sensor.a': 'on', 'binary_sensor.s': 'off', 'binary_sensor.home': 'on',
      'sensor.route': 'towards', 'sensor.time': '681', 'light.hall': 'off', 'binary_sensor.door': 'off',
      'weather.example': 'rainy', 'sensor.secret': 'on',
    };
    oldWeather = process.env.BURROW_WEATHER_ENTITY;
    process.env.BURROW_WEATHER_ENTITY = 'weather.example';
    before = currentHomeAssistant();
    configureHomeAssistant({
      getSync: () => ({ fresh }),
      getState: (id: string) => id in states ? {
        state: states[id], entity_id: id,
        attributes: { unit_of_measurement: 's', temperature: 71, temperature_unit: '°F', latitude: 12 },
        last_updated: '2026-01-02T10:00:00Z',
      } : undefined,
      callService: async (_actor: string, entity: string, domain: string, service: string) => {
        lights.push([domain, service, entity].join('/'));
        return { ok: true };
      },
    } as unknown as HomeAssistantClient);
  });
  afterEach(() => {
    configureHomeAssistant(before ?? null);
    if (oldWeather === undefined) delete process.env.BURROW_WEATHER_ENTITY;
    else process.env.BURROW_WEATHER_ENTITY = oldWeather;
    db.close();
  });

  test('room aliases, a nearby greeting, the dog, and real weather use a fresh cache only', () => {
    const view = read(ctx);
    expect(view.people[0].room?.id).toBe('kitchen');
    expect(view.dog?.room?.id).toBe('living');
    expect(view.people[1].room).toBeNull();
    expect(view.greeting).toBe('ALEX');
    expect(view.weather?.condition).toBe('rainy');
    expect(JSON.stringify(view)).not.toContain('latitude');
    states['binary_sensor.s'] = 'on';
    expect(read(ctx).greeting).toBeNull();
    ctx.now += 8_000_000;
    expect(read(ctx).weather).toBeNull();
    fresh = false;
    expect(read(ctx)).toMatchObject({ greeting: null, connected: false, weather: null });
    expect(read(ctx).people.every(p => p.status === 'unknown' && !p.room)).toBeTrue();
    expect(read(ctx).dog?.room).toBeNull();
  });

  test('homebound estimates only appear for a genuine inbound signal, with private zones stripped', () => {
    states['person.a'] = 'Private office';
    expect(read(ctx).people[0]).toMatchObject({ status: 'returning', room: null, etaMinutes: 12 });
    expect(read(ctx).greeting).toBeNull();
    expect(JSON.stringify(read(ctx))).not.toContain('Private office');
    states['sensor.time'] = '-1';
    expect(read(ctx).people[0].etaMinutes).toBeNull();
    states['sensor.route'] = 'away_from';
    expect(read(ctx).people[0].status).toBe('away');
    states['person.a'] = 'home';
    expect(read(ctx).people[0].etaMinutes).toBeNull();
  });

  test('first read, sensor outages, and long gaps never count as arrival', () => {
    expect(tick(ctx)).toEqual([]);
    states['person.a'] = 'not_home';
    tick(ctx);
    fresh = false;
    tick(ctx);
    fresh = true;
    states['person.a'] = 'home';
    expect(tick(ctx)).toEqual([]);
    states['person.a'] = 'not_home';
    tick(ctx);
    ctx.now += 60_000;
    states['person.a'] = 'home';
    expect(tick(ctx)).toEqual([]);
    states['person.a'] = 'not_home';
    tick(ctx);
    states['person.a'] = 'unavailable';
    tick(ctx);
    states['person.a'] = 'home';
    expect(tick(ctx)).toEqual([]);
    expect(lights).toEqual([]);
    expect(saved).toBeUndefined();
  });

  test('a real arrival emits once and a welcome light requires individual consent and a configured target', () => {
    expect(read(ctx).welcome).toBeFalse();
    act(ctx, 'welcome', { enabled: true, username: 'sam', entity: 'light.unrelated' });
    expect(saved).toEqual({ welcome: ['alex'] });
    expect(read({ ...ctx, me: ctx.people[1] }).welcome).toBeFalse();
    states['binary_sensor.home'] = 'off';
    tick(ctx);
    states['binary_sensor.home'] = 'on';
    expect(tick(ctx)).toEqual(['sam']);
    expect(lights).toEqual([]);
    states['person.a'] = 'not_home';
    tick(ctx);
    states['person.a'] = 'home';
    expect(tick(ctx)).toEqual(['alex']);
    expect(tick(ctx)).toEqual([]);
    expect(lights).toEqual(['light/turn_on/light.hall']);
    states['person.a'] = 'not_home';
    tick(ctx);
    states['person.a'] = 'home';
    tick(ctx);
    expect(lights).toHaveLength(1);
    expect(() => act({ ...ctx, wall: true, me: null }, 'welcome', { enabled: true })).toThrow();
    act(ctx, 'welcome', { enabled: false });
    expect(saved).toEqual({ welcome: [] });
    ctx.config.welcomeLight = 'switch.unrelated';
    expect(() => act(ctx, 'welcome', { enabled: true })).toThrow();
  });

  test('a changed household never inherits arrival detection or a personal timeline', () => {
    ctx.config.history = true;
    tick(ctx);
    states['person.a'] = 'not_home';
    tick(ctx);
    expect(read(ctx).changes).toHaveLength(1);
    ctx.people[0].id = 'replacement';
    expect(read(ctx).changes).toEqual([]);
    states['person.a'] = 'home';
    expect(tick(ctx)).toEqual([]);
    expect(read(ctx).changes).toEqual([]);
  });

  test('restores only the two users’ welcome preferences', () => {
    expect(validate({ welcome: ['alex', 'sam'] })).toBeTrue();
    expect(validate({ welcome: [] })).toBeTrue();
    for (const invalid of [null, '', {}, [], { welcome: [1] }, { welcome: ['a', 'b', 'c'] },
      { welcome: ['alex', 'alex'] }, { welcome: [], history: [] }]) {
      expect(validate(invalid)).toBeFalse();
    }
  });

  test('history is explicitly enabled, time limited and withheld from the wall and storage', () => {
    tick(ctx);
    states['binary_sensor.door'] = 'on';
    tick(ctx);
    expect(read(ctx).changes).toBeNull();
    ctx.config.history = true;
    tick(ctx);
    states['sensor.a'] = 'Dining Room';
    states['binary_sensor.door'] = 'off';
    states['sensor.secret'] = 'off';
    tick(ctx);
    const changes = read(ctx).changes;
    expect(changes).toHaveLength(2);
    expect(changes).toContainEqual({ at: ctx.now, label: 'Door', from: 'on', to: 'off' });
    expect(changes).toContainEqual({ at: ctx.now, label: 'ALEX', from: 'Kitchen', to: 'Dining Room' });
    expect(read({ ...ctx, wall: true, me: null }).changes).toBeNull();
    ctx.now += 86_400_000;
    expect(read(ctx).changes).toEqual([]);
    expect(saved).toBeUndefined();
  });
});
