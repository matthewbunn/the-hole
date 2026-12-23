import { afterEach, beforeEach, expect, test } from 'bun:test';
import { createApp } from '../server/app.ts';
import type { DB } from '../server/db.ts';
import { configureHomeAssistant, type HomeAssistantClient } from '../server/ha.ts';
import { parsePets, setPetsForTest } from '../server/modules/map/care.ts';
import type { TogetherContext } from '../server/modules/map/together/core.ts';
import { act, read } from '../server/modules/map/together/goodnight.ts';

let db: DB;
let zone: string | undefined;
beforeEach(() => {
  zone = process.env.BURROW_TZ;
  process.env.BURROW_TZ = 'America/Chicago';
  db = createApp(':memory:').db;
  setPetsForTest([]);
});
afterEach(() => {
  configureHomeAssistant(null);
  setPetsForTest(null);
  db.close();
  if (zone === undefined) delete process.env.BURROW_TZ;
  else process.env.BURROW_TZ = zone;
});

function fixture(fresh = true, accepted = true) {
  const calls: unknown[][] = [];
  const readings = new Map([
    ['binary_sensor.front', 'off'], ['lock.back', 'unlocked'], ['binary_sensor.study', 'on'],
    ['light.kitchen', 'on'], ['light.porch', 'unavailable'], ['alarm_control_panel.home', 'armed_night'],
    ['sensor.phone', '2026-03-08T12:30:00Z'], ['script.goodnight', 'off'],
  ]);
  configureHomeAssistant({
    getState: (id: string) => readings.has(id) ? { entity_id: id, state: readings.get(id), attributes: {} } : undefined,
    getSync: () => ({ fresh }),
    callService: async (...args: unknown[]) => { calls.push(args); return { ok: accepted }; },
  } as unknown as HomeAssistantClient);
  const me = { id: 'user1', username: 'alex', name: 'Alex', glyph: '', birthday: null };
  const ctx: TogetherContext = {
    db, now: Date.parse('2026-03-08T04:00:00Z'), me, people: [me], wall: false,
    config: {
      doors: { Front: 'binary_sensor.front', Back: 'lock.back' }, windows: { Study: 'binary_sensor.study' },
      lights: { Kitchen: 'light.kitchen', Porch: 'light.porch' },
      alarms: { Security: 'alarm_control_panel.home', Morning: 'sensor.phone' }, script: 'script.goodnight',
    },
    load: initial => initial, save: () => { throw new Error('Unexpected write'); },
  };
  return { ctx, calls };
}

test('goodnight checks contacts, locks, lights, alarms, evening care and the next house day over DST', () => {
  const { ctx, calls } = fixture();
  setPetsForTest(parsePets({ pets: [{ name: 'Pip', care: [{ label: 'Walk' }, { label: 'Fed', every_hours: 6 }] }] }));
  db.run("INSERT INTO map_pet_care(id,pet,item,at,via) VALUES ('a','pip','fed','2026-03-07T22:30:00.000Z','wall')");
  db.run("INSERT OR IGNORE INTO calendar_feeds(id,label,state,updated_at) VALUES ('family','Family','connected','2026-03-08T04:00:00Z')");
  db.run(`INSERT INTO calendar_events(id,feed_id,title,all_day,start_date,end_date,updated_at)
    VALUES ('family:one','family','Private appointment',1,'2026-03-08','2026-03-09','2026-03-07T12:00:00Z')`);
  const v = read(ctx);
  expect(v.tomorrow).toBe('2026-03-08');
  expect(v.events).toEqual([{ title: 'Private appointment', time: 'All day' }]);
  expect(v.checks.map(c => c.value)).toEqual(['Closed', 'Check lock', 'Open', 'On', 'No reading', 'armed night',
    'Tomorrow 7:30 AM', 'Due', 'Due 10:30 PM']);
  expect(v.unmonitored).toEqual([]);
  expect(v.attention).toBe(5);
  expect(v.unknown).toBe(1);
  expect(v.canRun).toBeTrue();
  expect(calls).toHaveLength(0);
  const wall = read({ ...ctx, me: null, wall: true });
  expect(wall.canRun).toBeFalse();
  expect(JSON.stringify(wall)).not.toMatch(/script\.|Private appointment|sensor\./);
});

test('goodnight uses only placed, visible map devices by default and keeps missing checks distinct', () => {
  const { ctx } = fixture();
  ctx.config = {};
  const insert = db.query(`INSERT INTO map_entities(entity_id,kind,display_name,hidden,room,floor,x,y,updated_at)
    VALUES (?, 'light', ?, ?, 'kitchen', 1, 50, 60, '2026-03-07T12:00:00Z')`);
  insert.run('light.kitchen', 'Kitchen', 0);
  insert.run('light.hidden', 'Secret', 1);
  expect(read(ctx)).toMatchObject({ configured: false, attention: 1, unknown: 4,
    checks: [{ group: 'lights', label: 'Kitchen', status: 'attention', value: 'On' }] });
});

test('goodnight accepts only the configured script from a signed-in person and debounces simultaneous taps', async () => {
  const { ctx, calls } = fixture();
  await expect(act({ ...ctx, wall: true, me: null }, 'run', {})).rejects.toThrow();
  await expect(act(ctx, 'run', { entity_id: 'script.other' })).rejects.toThrow();
  expect(calls).toHaveLength(0);
  const pending = act(ctx, 'run', {});
  await expect(act(ctx, 'run', {})).rejects.toThrow(/just requested/);
  await pending;
  expect(calls).toEqual([['user:user1', 'script.goodnight', 'script', 'turn_on', { momentary: true }]]);
  expect(read(ctx).justSent).toBeTrue();
});

test('offline or failed requests never report success', async () => {
  const { ctx, calls } = fixture(false);
  const stale = read(ctx);
  expect(stale.canRun).toBeFalse();
  expect(stale.attention).toBe(0);
  expect(stale.checks.every(c => c.status === 'unknown')).toBeTrue();
  await expect(act(ctx, 'run', {})).rejects.toThrow();
  expect(calls).toHaveLength(0);
  fixture(true, false);
  await expect(act(ctx, 'run', {})).rejects.toThrow(/did not confirm/);
  expect(read(ctx).justSent).toBeFalse();
});
