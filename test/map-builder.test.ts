/** The map builder (docs/MAP-BUILDER.md): its draft, and the three things the server does for it. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MapMappingDevice } from '../client/src/api.ts';
import { afterSave, builderRooms, groupsOf, marksOf, patchesOf, roomMiddle, spotAt, stepped } from '../client/src/screens/map-builder/draft.ts';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { configureHomeAssistant, HomeAssistantClient, type HAState } from '../server/ha.ts';
import { sha256 } from '../server/lib/ids.ts';
import { parseHousePlan } from '../server/modules/map/house-plan.ts';
import { seedUsers } from '../server/seed.ts';

const COTTAGE = join(import.meta.dir, '..', 'data', 'floor-plan.example.json');
const plan = parseHousePlan(JSON.parse(readFileSync(COTTAGE, 'utf8')))!;
const rooms = builderRooms({ plan: plan.view });
const [A, B] = plan.rooms.map((room) => room.id) as [string, string];
const device = (id: string, more: Partial<MapMappingDevice> = {}): MapMappingDevice => ({
  entity_id: id, kind: 'light', room: null, floor: null, x: null, y: null, hero: 0, room_x: null, room_y: null, display_name: id, hidden: false, drive_by: 'adults', ...more,
} as MapMappingDevice);

describe('the draft', () => {
  test('a drop means the room under it, the nearest wall just outside, and nothing out in the open', () => {
    const { center, polygon } = rooms[A]!;
    expect(spotAt(rooms, 1, center)?.room).toBe(A);
    expect(spotAt(rooms, 2, center)).toBeNull();
    const { box } = plan.view;
    expect(spotAt(rooms, 1, { x: box.x - 400, y: box.y - 400 })).toBeNull();
    const left = Object.values(rooms).flatMap((room) => room.polygon).reduce((a, b) => (b.x < a.x ? b : a));
    const near = spotAt(rooms, 1, { x: left.x - 10, y: left.y + 5 });
    expect(near).not.toBeNull();
    expect(near!.x).toBeGreaterThan(left.x / 1067 * 100);
    expect(polygon.length).toBeGreaterThan(2);
  });
  test('Save sends only what differs, and a move back to the start is no change', () => {
    const at = roomMiddle(rooms, A)!; const to = roomMiddle(rooms, B)!;
    const lamp = device('light.lamp', { ...at });
    expect(patchesOf([lamp], { 'light.lamp': { spot: at } })).toEqual([]);
    expect(patchesOf([lamp], { 'light.lamp': { spot: to } })).toEqual([{ entity_id: 'light.lamp', ...to, room_x: null, room_y: null, hidden: false, hero: 1 }]);
    expect(patchesOf([lamp], { 'light.lamp': { spot: null } })[0]).toMatchObject({ room: null, floor: null, x: null, y: null });
    expect(patchesOf([lamp], { 'light.lamp': { name: 'Reading lamp' } })).toEqual([{ entity_id: 'light.lamp', display_name: 'Reading lamp' }]);
    // a hidden mark is not on the map, and dropping it there shows it again
    const hidden = device('switch.plug', { ...at, kind: 'switch', hidden: true });
    expect(marksOf([hidden], {})[0]!.spot).toBeNull();
    expect(patchesOf([hidden], { 'switch.plug': { spot: at } })[0]).toMatchObject({ hidden: false, room: A });
  });
  test('what changed again while a save was on its way stays unsaved', () => {
    const first = { spot: null }; const again = { spot: roomMiddle(rooms, A)! };
    expect(afterSave({ a: first, b: again }, { a: first, b: { spot: null } })).toEqual({ b: again });
  });
  test('arrow keys step; settings wait in the last group until they are on the map; the search knows areas', () => {
    const at = roomMiddle(rooms, A)!;
    expect(stepped(rooms, at, 'ArrowLeft', false)!.x).toBeCloseTo(at.x - 1, 1);
    expect(stepped(rooms, at, 'Enter', false)).toBeNull();
    const marks = marksOf([device('light.led'), device('light.lamp'), device('light.shown', { ...at })], {});
    const all = groupsOf(marks, new Set(['light.led', 'light.shown']), {}, '');
    expect(all.map((group) => [group.id, group.marks.map((mark) => mark.name)])).toEqual([['light', ['light.lamp', 'light.shown']], ['minor', ['light.led']]]);
    expect(groupsOf(marks, new Set(), { 'light.lamp': 'Den' }, 'den').flatMap((group) => group.marks.map((mark) => mark.name))).toEqual(['light.lamp']);
  });
});

const state = (entity_id: string, value = 'on', attributes: Record<string, unknown> = {}): HAState => ({ entity_id, state: value, attributes: { friendly_name: entity_id, ...attributes } });
async function house(states: HAState[], entities: object[], area: string): Promise<HomeAssistantClient> {
  const answers: Record<string, unknown> = {
    'config/area_registry/list': [{ area_id: 'a', name: area }], 'config/device_registry/list': [],
    'config/entity_registry/list_for_display': { entity_categories: { 0: 'config', 1: 'diagnostic' }, entities },
  };
  class Socket {
    readyState = 1; onopen: (() => void) | null = null; onmessage: ((event: { data: string }) => void) | null = null; onerror = null; onclose = null;
    constructor() { queueMicrotask(() => { this.onopen?.(); this.say({ type: 'auth_required' }); }); }
    say(message: unknown) { queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(message) })); }
    send(raw: string) {
      const { id, type } = JSON.parse(raw) as { id: number; type: string };
      if (type === 'auth') this.say({ type: 'auth_ok' });
      else this.say({ id, type: 'result', success: true, result: answers[type] ?? null });
    }
    close() { this.readyState = 3; }
  }
  const client = new HomeAssistantClient('http://ha.fixture.invalid', 'fixture-only', {
    WebSocket: Socket as unknown as typeof WebSocket, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    fetch: (async () => Response.json(states)) as unknown as typeof fetch,
  });
  await client.start();
  return client;
}

describe('the server', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'hearth-builder-'));
  const KEYS = ['BURROW_FLOOR_PLAN', 'BURROW_HASS_URL', 'BURROW_HASS_TOKEN'] as const;
  const before = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  let app: ReturnType<typeof createApp>; let client: HomeAssistantClient;
  const ask = (path: string, body?: unknown, role = 'admin') => {
    const raw = crypto.randomUUID();
    let user = app.db.query<{ id: string }, [string]>('SELECT id FROM users WHERE role = ? LIMIT 1').get(role)?.id;
    if (!user) {
      user = app.db.query<{ id: string }, []>('SELECT id FROM users ORDER BY id DESC LIMIT 1').get()!.id;
      app.db.query('UPDATE users SET role = ? WHERE id = ?').run(role, user);
    }
    app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)').run(sha256(raw), user, new Date().toISOString(), new Date(Date.now() + 60_000).toISOString(), 'test');
    return app.fetch(new Request(`http://hearth.local/api/m/map/${path}`, {
      method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body),
      headers: { host: 'hearth.local', origin: 'http://hearth.local', 'content-type': 'application/json', cookie: `${COOKIE}=${raw}` },
    }), '127.0.0.1');
  };
  const row = (id: string) => app.db.query<Record<string, unknown>, [string]>('SELECT * FROM map_entities WHERE entity_id = ?').get(id)!;

  beforeAll(async () => {
    process.env.BURROW_FLOOR_PLAN = COTTAGE;
    process.env.BURROW_HASS_URL = 'http://ha.fixture.invalid'; process.env.BURROW_HASS_TOKEN = 'fixture-only';
    client = await house(
      [state('light.lamp'), state('light.led'), state('switch.plug'), state('lock.front', 'locked'), state('vacuum.robot', 'docked'), state('light.nowhere')],
      [{ ei: 'light.lamp', ai: 'a' }, { ei: 'light.led', ai: 'a', ec: 0 }, { ei: 'switch.plug', ai: 'a' }, { ei: 'lock.front', ai: 'a' }, { ei: 'vacuum.robot', ai: 'a', hb: true }, { ei: 'light.nowhere' }],
      plan.rooms[0]!.label,
    );
    configureHomeAssistant(client);
    app = createApp(join(tmp, 'builder.sqlite')); seedUsers(app.db);
    expect((await ask('mapping/refresh', {})).status).toBe(200);
  });
  afterAll(() => {
    client.stop(); configureHomeAssistant(null);
    for (const key of KEYS) if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key];
    rmSync(tmp, { recursive: true, force: true });
  });

  test('a lamp and a lock start in their room; a plug and a setting wait in the list', async () => {
    expect(['light.lamp', 'lock.front', 'light.led', 'switch.plug', 'vacuum.robot'].map((id) => row(id).room)).toEqual([A, A, null, null, null]);
    const view = await (await ask('mapping/builder')).json();
    expect(view.house).toEqual({ sample: false, connected: true, areas: expect.objectContaining({ 'switch.plug': plan.rooms[0]!.label }), minor: ['light.led', 'vacuum.robot'] });
    expect(view.devices).toHaveLength(6);
  });
  test('one save lands whole, or not at all', async () => {
    const at = roomMiddle(rooms, B)!;
    const bad = await ask('mapping/batch', { changes: [{ entity_id: 'light.nowhere', ...at }, { entity_id: 'light.lamp', room: 'no-such-room' }] });
    expect(bad.status).toBe(400);
    expect(row('light.nowhere').room).toBeNull();
    expect((await ask('mapping/batch', { changes: [] })).status).toBe(400);
    expect((await ask('mapping/batch', { changes: Array(501).fill({ entity_id: 'light.lamp', x: 1 }) })).status).toBe(400);

    const good = await ask('mapping/batch', { changes: [{ entity_id: 'light.nowhere', ...at }, { entity_id: 'light.lamp', room: null, floor: null, x: null, y: null }] });
    expect(good.status).toBe(200);
    expect((await good.json()).devices).toHaveLength(2);
    expect(row('light.nowhere')).toMatchObject(at);
    // taken off by hand, so the next read of the house leaves it off
    await ask('mapping/refresh', {});
    expect(row('light.lamp').room).toBeNull();
    // every mark of a household's own plan shows on the whole floor
    const shown = await (await ask('state')).json();
    expect(shown.devices.map((one: { entity_id: string; hero: number }) => [one.entity_id, one.hero]).toSorted()).toEqual([['light.nowhere', 1], ['lock.front', 1]]);
  });
  test('only a Keeper builds', async () => {
    expect((await ask('mapping/builder', undefined, 'member')).status).toBe(403);
    expect((await ask('mapping/batch', { changes: [{ entity_id: 'light.lamp', x: 1 }] }, 'member')).status).toBe(403);
  });
  test('the wider table keeps every row and column', () => {
    const db = new Database(':memory:');
    const dir = join(import.meta.dir, '..', 'server', 'modules', 'map');
    for (const file of ['schema.sql', 'migrations/002_hero.sql']) db.exec(readFileSync(join(dir, file), 'utf8'));
    db.exec('ALTER TABLE map_entities ADD COLUMN named_by TEXT');
    db.exec(readFileSync(join(dir, 'migrations/007_remote.sql'), 'utf8'));
    db.exec("INSERT INTO map_entities VALUES ('light.a','kitchen',1,10,20,'light','A',1,'me','2026-01-01T00:00:00.000Z',1,3,4,'you','all')");
    const was = db.query('SELECT * FROM map_entities').all();
    db.exec(readFileSync(join(dir, 'migrations/017_locks_vacuums.sql'), 'utf8'));
    expect(db.query('SELECT * FROM map_entities').all()).toEqual(was);
    db.exec("UPDATE map_entities SET kind = 'lock'");
    expect(() => db.exec("UPDATE map_entities SET kind = 'toaster'")).toThrow();
  });
});
