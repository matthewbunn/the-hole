/**
 * A household's own floor plan (docs/FLOOR-PLAN.md): the file is read forgivingly and stays private,
 * saved marks find their room without being rewritten, tags say only what is known now and only to
 * the household, and without a file nothing about the made-up house changes.
 *
 * Every house, name and entity here is made up.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { openDb } from '../server/db.ts';
import { resetDemoState } from '../server/demo/index.ts';
import { writeExport } from '../server/export.ts';
import { configureHomeAssistant, HomeAssistantClient, type HAState } from '../server/ha.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { spellZones } from '../server/modules/map/index.ts';
import { pointInPolygon } from '../server/modules/map/geometry.ts';
import { currentHouse, houseOf, tagSpots } from '../server/modules/map/house.ts';
import { parseHousePlan, placeInHouse, roomForArea, type HousePlan } from '../server/modules/map/house-plan.ts';
import { ROOMS } from '../server/modules/map/rooms.ts';
import { seedMapEntities } from '../server/modules/map/seed.ts';
import { countOf, restore } from '../server/restore-drill.ts';
import { seedUsers } from '../server/seed.ts';
import { verifyFloorPlans } from '../tools/verify-custom.ts';
import type { MapPanelBlock } from '../client/src/api.ts';
import { glyphBox, labelBox, layoutFloor, meets, type Box } from '../client/src/wall/map/marks.ts';
import { wallMapOwnBoxes } from '../client/src/wall/map/WallMap.tsx';

const ROOT = join(import.meta.dir, '..');
const EXAMPLE = join(ROOT, 'data/floor-plan.example.json');
const example = () => JSON.parse(readFileSync(EXAMPLE, 'utf8'));
const plan = (): HousePlan => parseHousePlan(example())!;
const WALL = '192.0.2.42';
const saved = { file: process.env.BURROW_FLOOR_PLAN, nets: process.env.BURROW_WALL_NETS };

let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'hearth-house-plan-')); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });
beforeEach(() => { process.env.BURROW_FLOOR_PLAN = EXAMPLE; process.env.BURROW_WALL_NETS = WALL; });
afterEach(() => {
  configureHomeAssistant(null); resetDemoState();
  for (const [key, value] of [['BURROW_FLOOR_PLAN', saved.file], ['BURROW_WALL_NETS', saved.nets]] as const) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

const state = (entity_id: string, value: string, attributes: Record<string, unknown> = {}): HAState =>
  ({ entity_id, state: value, attributes, last_updated: new Date().toISOString() });

describe('the file', () => {
  test('the example is read whole, one floor, every name inside its room and the house inside the canvas', () => {
    const { view, rooms, tags } = plan();
    expect(rooms.map((room) => room.id)).toEqual(['living', 'kitchen', 'bedroom', 'hall', 'bathroom', 'study', 'porch']);
    expect(tags).toHaveLength(3);
    for (const room of Object.values(view.rooms)) {
      expect(room.floor).toBe(1);
      expect(pointInPolygon(room.center, room.polygon)).toBe(true);
    }
    expect(Math.min(view.box.x, view.box.y)).toBeGreaterThanOrEqual(0);
    expect(Math.max(view.box.x + view.box.w, view.box.y + view.box.h)).toBeLessThanOrEqual(1067);
    // the front is at the bottom of the drawing
    expect(view.rooms.porch!.center.y).toBeGreaterThan(view.rooms.kitchen!.center.y);
    for (const shape of view.ink) expect(shape.d).not.toMatch(/NaN|undefined|Infinity/);
  });

  test('a wall is cut where its door is', () => {
    const rooms = [{ name: 'Den', shape: [0, 0, 10, 10] }];
    const walls = (more: object) => parseHousePlan({ rooms, walls: [[0, 0, 10, 0]], ...more })!.view.ink.filter((shape) => shape.main).length;
    expect(walls({})).toBe(1);
    expect(walls({ doors: [[4, 0, 6, 0, 4, 2]] })).toBe(2);
    expect(walls({ openings: [[0, 0, 3, 0]] })).toBe(1);
  });

  test('a broken entry is left out and the rest stands; a file with no room is no plan', () => {
    const raw = {
      rooms: [{ name: 'Den', shape: [0, 0, 10, 10] }, { name: 'Den', shape: [0, 0, 5, 5] }, { name: 'Flat', shape: [0, 0, 0, 9] }, { shape: [0, 0, 1, 1] }, 7],
      walls: [[0, 0, 10, 0], [1, 2], 'wall', [0, 0, null, 3]],
      tags: [{ name: 'Alex', entity: 'light.lamp' }, { name: 'Sam', entity: 'sensor.sam_area', kind: 'dragon' }],
    };
    const read = parseHousePlan(raw)!;
    expect(read.rooms.map((room) => room.id)).toEqual(['den']);
    expect(read.tags).toEqual([{ name: 'Sam', kind: 'person', entity: 'sensor.sam_area' }]);
    for (const bad of [null, [], 'x', {}, { rooms: [] }, { rooms: [{ name: 'Flat', shape: [1, 1, 1, 1] }] }]) expect(parseHousePlan(bad)).toBeNull();
  });

  test('git and the container image leave the real one out', () => {
    for (const file of ['.gitignore', '.dockerignore']) expect(readFileSync(join(ROOT, file), 'utf8').split('\n')).toContain('data/floor-plan.local.json');
  });

  test('verify-custom says what it could not read', () => {
    const root = join(tmp, 'check'); mkdirSync(join(root, 'data'), { recursive: true });
    const write = (value: string) => { writeFileSync(join(root, 'data/floor-plan.local.json'), value); return verifyFloorPlans(root).map((issue) => issue.message).join(); };
    expect(write(JSON.stringify(example()))).toBe('');
    expect(write('{')).toContain('not valid JSON');
    expect(write('{}')).toContain('no room');
    expect(write(JSON.stringify({ rooms: [{ name: 'Den', shape: [0, 0, 9, 9] }, {}] }))).toContain('1 room entries');
  });
});

describe('which house', () => {
  test('no file, or one that cannot be read, is the made-up house; an edit is read again', () => {
    const path = join(tmp, 'edited.json'); process.env.BURROW_FLOOR_PLAN = path;
    expect(currentHouse().rooms).toBe(ROOMS);
    expect(new Set(currentHouse().rooms.map((room) => room.floor))).toEqual(new Set([1, 2]));
    const write = (value: unknown, at: number) => { writeFileSync(path, JSON.stringify(value)); utimesSync(path, at, at); };
    write({ rooms: [{ name: 'Den', shape: [0, 0, 9, 9] }] }, 1000);
    expect(currentHouse().rooms.map((room) => room.label)).toEqual(['Den']);
    write({ rooms: [{ name: 'Loft', shape: [0, 0, 9, 9] }] }, 2000);
    expect(currentHouse().rooms.map((room) => room.label)).toEqual(['Loft']);
    expect(spellZones().map((zone) => zone.id)).toEqual(['outside', 'loft']);
    const { warn } = console; const said: unknown[] = []; console.warn = (line) => { said.push(line); };
    try { write({ rooms: [] }, 3000); expect(currentHouse().rooms).toBe(ROOMS); currentHouse(); } finally { console.warn = warn; }
    expect(said).toHaveLength(1);
  });
});

describe('where a mark stands', () => {
  const row = (over: object) => ({ entity_id: 'light.lamp', room: 'kitchen', floor: 2, x: 1, y: 1, ...over });
  test('a spot in its room is kept, another house’s spot moves into the room, an unknown room is unsorted', () => {
    const { view } = plan();
    const inside = view.rooms.kitchen!.center;
    const kept = { x: inside.x / 10.67, y: inside.y / 10.67 };
    expect(placeInHouse(row({ floor: 1, ...kept }), view)).toEqual(row({ floor: 1, ...kept }));
    const moved = placeInHouse(row({}), view);
    expect(moved.floor).toBe(1);
    expect(pointInPolygon({ x: moved.x! * 10.67, y: moved.y! * 10.67 }, view.rooms.kitchen!.polygon)).toBe(true);
    expect(placeInHouse(row({}), view)).toEqual(moved);
    expect(placeInHouse(row({ room: 'attic' }), view)).toEqual(row({ room: null, floor: null, x: null, y: null }));
    expect(placeInHouse(row({ room: 'constructor' }), view).room).toBeNull();
  });

  test('a new mark goes to its area’s room; one a Keeper placed is left alone', () => {
    const db = openDb(join(tmp, `${rid('seed')}.sqlite`), allMigrations());
    const states = [state('light.lamp', 'on'), state('light.other', 'on'), state('light.hand', 'on')];
    seedMapEntities(db, states, {}, new Date(), plan());
    db.query("UPDATE map_entities SET placed_by = 'user:x' WHERE entity_id = 'light.hand'").run();
    seedMapEntities(db, states, { 'front porch': ['light.lamp', 'light.hand'], Attic: ['light.other'] }, new Date(), plan());
    expect(db.query('SELECT entity_id, room FROM map_entities ORDER BY entity_id').all()).toEqual([
      { entity_id: 'light.hand', room: null }, { entity_id: 'light.lamp', room: 'porch' }, { entity_id: 'light.other', room: null },
    ]);
  });
});

describe('name tags', () => {
  const at = (value: string, fresh = true) => tagSpots(houseOf(plan()), { getSync: () => ({ fresh }), getState: (id) => (id === 'sensor.alex_area' ? state(id, value) : undefined) });
  test('a tag stands in the room its sensor names, by any of the room’s names', () => {
    expect(at('Lounge')).toEqual([{ name: 'Alex', kind: 'person', room: 'living' }]);
    expect(at('front_porch')[0]!.room).toBe('porch');
    expect(roomForArea(plan(), '  ')).toBeNull();
  });
  test('away, unknown or an old reading shows nobody', () => {
    for (const value of ['not_home', 'unknown', 'unavailable', '']) expect(at(value)).toEqual([]);
    expect(at('Kitchen', false)).toEqual([]);
    expect(tagSpots(houseOf(plan()), undefined)).toEqual([]);
  });
});

/** A connected house that answers the registry reads. */
async function connected(states: HAState[]) {
  class Socket {
    readyState = 1; onmessage: ((e: { data: string }) => void) | null = null; onopen = null; onerror = null; onclose = null;
    constructor() { queueMicrotask(() => this.emit({ type: 'auth_required' })); }
    emit(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
    send(raw: string) {
      const m = JSON.parse(raw);
      const result = { 'config/area_registry/list': [{ area_id: 'a1', name: 'Kitchen' }, { area_id: 'a2', name: 'Lounge' }],
        'config/entity_registry/list_for_display': { entities: [{ ei: 'light.lamp', ai: 'a1' }, { ei: 'light.by_device', di: 'd1' }, { ei: 'light.nowhere' }] },
        'config/device_registry/list': [{ id: 'd1', area_id: 'a2' }] }[m.type as string] ?? null;
      queueMicrotask(() => this.emit(m.type === 'auth' ? { type: 'auth_ok' } : m.type === 'ping' ? { type: 'pong', id: m.id } : { id: m.id, type: 'result', success: true, result }));
    }
    close() { this.readyState = 3; }
  }
  const client = new HomeAssistantClient('http://ha.fixture.invalid', 'fixture-only', {
    WebSocket: Socket as unknown as typeof WebSocket, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    fetch: (async (input: unknown) => Response.json(new URL(String(input)).pathname === '/api/states' ? states : [])) as typeof fetch,
  });
  await client.start();
  return client;
}

describe('on the screens', () => {
  type App = ReturnType<typeof createApp>;
  const app = (): App => { const a = createApp(join(tmp, `${rid('plan')}.sqlite`)); seedUsers(a.db); return a; };
  const ask = async (a: App, path: string, init: { ip?: string; headers?: Record<string, string>; body?: unknown } = {}) => {
    const answer = await a.fetch(new Request(`http://hearth.local${path}`, {
      method: init.body === undefined ? 'GET' : 'POST', body: init.body === undefined ? undefined : JSON.stringify(init.body),
      headers: { host: 'hearth.local', origin: 'http://hearth.local', 'content-type': 'application/json', ...init.headers },
    }), init.ip ?? WALL);
    expect(answer.status).toBe(200);
    return answer.json();
  };
  const signedIn = (a: App) => {
    const raw = rid('plan-session') + crypto.randomUUID();
    const user = a.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()!.id;
    a.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
      .run(sha256(raw), user, new Date().toISOString(), new Date(Date.now() + 60_000).toISOString(), 'test');
    return { headers: { cookie: `${COOKIE}=${raw}` } };
  };
  const agent = (a: App) => {
    const raw = `map_${crypto.randomUUID().replaceAll('-', '')}`;
    const user = a.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()!.id;
    a.db.query('INSERT INTO agent_tokens (id, name, token_hash, scopes, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(rid('agent'), 'plan-test', sha256(raw), 'map:read', user, new Date().toISOString());
    return { headers: { authorization: `Bearer ${raw}` } };
  };

  test('one floor with the plan; names only for the wall’s own network and signed-in people, and never saved', async () => {
    const client = await connected([state('light.lamp', 'on'), state('light.by_device', 'on'), state('light.nowhere', 'on'), state('sensor.alex_area', 'Kitchen')]);
    configureHomeAssistant(client);
    try {
      const a = app();
      const alex = [{ name: 'Alex', kind: 'person', room: 'kitchen' }];
      const wall = await ask(a, '/api/panel/m/map/state');
      expect(wall.floors.map((floor: { floor: number }) => floor.floor)).toEqual([1]);
      expect(wall.plan.version).toBe(plan().view.version);
      expect(wall.tags).toEqual(alex);
      expect((await ask(a, '/api/panel')).blocks.map.tags).toEqual(alex);
      const guest = '192.0.2.99';
      expect(await ask(a, '/api/panel/m/map/state', { ip: guest })).not.toHaveProperty('tags');
      expect((await ask(a, '/api/panel', { ip: guest })).blocks.map).not.toHaveProperty('tags');
      expect((await ask(a, '/api/m/map/state', signedIn(a))).tags).toEqual(alex);
      expect(await ask(a, '/api/m/map/state', agent(a))).not.toHaveProperty('tags');

      const keeper = signedIn(a);
      await ask(a, '/api/m/map/mapping/refresh', { ...keeper, body: {} });
      const rooms = () => Object.fromEntries(a.db.query<{ entity_id: string; room: string | null }, []>('SELECT entity_id, room FROM map_entities').all().map((one) => [one.entity_id, one.room]));
      expect(rooms()).toMatchObject({ 'light.lamp': 'kitchen', 'light.by_device': 'living', 'light.nowhere': null });

      const out = join(tmp, rid('export')); writeExport(a.db, out);
      const file = JSON.parse(readFileSync(join(out, 'map/entities.json'), 'utf8'));
      expect(file.rooms).toEqual(plan().rooms.map((room) => room.id));
      expect(JSON.stringify(file)).not.toContain('Alex');
      // the copy still restores on a Hearth that has no floor plan file
      process.env.BURROW_FLOOR_PLAN = join(tmp, 'nothing-here.json');
      expect(restore(out, join(tmp, `${rid('restored')}.sqlite`))).toEqual(countOf(a.db));
    } finally { client.stop(); }
  });

  test('without a file the made-up house is told as before', async () => {
    process.env.BURROW_FLOOR_PLAN = join(tmp, 'nothing-here.json');
    const shown = await ask(app(), '/api/panel/m/map/state');
    expect(shown.floors).toHaveLength(2);
    expect(shown).not.toHaveProperty('plan'); expect(shown).not.toHaveProperty('tags');
  });

  test('on the wall no name, mark or tag covers another, open or folded', async () => {
    const a = app();
    const things = ['light.k1', 'light.k2', 'media_player.k', 'camera.k', 'light.l1', 'light.l2', 'media_player.l', 'light.b1', 'light.p1', 'camera.p', 'light.s1'];
    const where = { k: 'Kitchen', l: 'Lounge', b: 'Bath', p: 'Front Porch', s: 'Office' };
    const areas = Object.fromEntries(Object.entries(where).map(([letter, area]) => [area, things.filter((id) => id.split('.')[1]!.startsWith(letter))]));
    seedMapEntities(a.db, things.map((id) => state(id, 'on')), areas, new Date(), plan());
    const shown = await ask(a, '/api/panel/m/map/state') as MapPanelBlock;
    shown.tags = [{ name: 'Alex', kind: 'person', room: 'kitchen' }, { name: 'Sam', kind: 'person', room: 'living' }, { name: 'Buddy', kind: 'dog', room: 'living' }];
    const boxes = wallMapOwnBoxes(shown.plan!.box);
    for (const { width, height, turn } of [{ ...boxes.open, turn: 'upright' as const }, boxes.folded]) {
      const floor = layoutFloor(shown, 1, width, height, turn);
      expect(floor.marks.length).toBeGreaterThan(3);
      expect(floor.skipped).toEqual([]);
      expect(floor.tooClose).toEqual([]);
      expect(floor.tags.map((tag) => tag.name)).toEqual(['Alex', 'Sam', 'Buddy']);
      const tags = floor.tags.map((tag): Box => ({ x0: tag.x - tag.w / 2, y0: tag.y - tag.h / 2, x1: tag.x + tag.w / 2, y1: tag.y + tag.h / 2 }));
      const labels = floor.labels.map(labelBox); const marks = floor.marks.map(glyphBox);
      tags.forEach((tag, i) => { for (const other of [...tags.slice(i + 1), ...labels, ...marks]) expect(meets(tag, other)).toBe(false); });
      labels.forEach((label, i) => { for (const other of labels.slice(i + 1)) expect(meets(label, other)).toBe(false); });
    }
  });
});
