// House events: a tick or a wall add tells Home Assistant, for a phone alert.
// Every task and name here is made up.
import { afterEach, describe, expect, test } from 'bun:test';
import { cleanupTasks } from './fixtures/tasks.ts';
import { taskHouse } from './fixtures/task-house.ts';
import { userId } from '../server/seed.ts';
import { announce, houseEventsOn, setHouseEventSender, type HouseEventData } from '../server/house-events.ts';
import { HomeAssistantClient } from '../server/ha.ts';

afterEach(() => {
  setHouseEventSender(null);
  delete process.env.BURROW_HA_EVENTS;
  cleanupTasks();
});

function recorder() {
  const sent: { name: string; data: HouseEventData }[] = [];
  setHouseEventSender(async (name, data) => { sent.push({ name, data }); return true; });
  return sent;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the switch', () => {
  test('off unless BURROW_HA_EVENTS says on', () => {
    expect(houseEventsOn({})).toBe(false);
    expect(houseEventsOn({ BURROW_HA_EVENTS: 'off' })).toBe(false);
    expect(houseEventsOn({ BURROW_HA_EVENTS: 'on' })).toBe(true);
    expect(houseEventsOn({ BURROW_HA_EVENTS: 'TRUE' })).toBe(true);
  });

  test('a failing Home Assistant never throws into the caller', async () => {
    setHouseEventSender(async () => { throw new Error('down'); });
    await expect(announce('task_done', { task: 'x' })).resolves.toBeUndefined();
  });
});

describe('task ticks', () => {
  test('done and undone each fire once, after the tick, with names not ids', async () => {
    const sent = recorder();
    const h = taskHouse();
    const id = await h.task({ name: 'Water the made-up fern', who: [userId('Nora')] });
    await h.tick('Nora', id);
    await settle();
    await h.tick('Nora', id, false);
    await settle();
    expect(sent.map((s) => s.name)).toEqual(['burrow_task_done', 'burrow_task_undone']);
    expect(sent[0]!.data).toMatchObject({ task: 'Water the made-up fern', for: 'Nora', by: 'Nora', part: 'anytime' });
    expect(JSON.stringify(sent)).not.toContain(userId('Nora'));
  });

  test('a refused tick fires nothing', async () => {
    const sent = recorder();
    const h = taskHouse();
    const id = await h.task({ name: 'Water the made-up fern', who: [userId('Nora')] });
    const res = await h.call('Eli', '/api/m/tasks/marks', 'POST', { task_id: id, user_id: userId('Eli'), done: true });
    expect(res.status).toBeGreaterThanOrEqual(400);
    await settle();
    expect(sent).toEqual([]);
  });
});

describe('the Home Assistant door', () => {
  test('fireEvent posts burrow_* only, as JSON, to /api/events', async () => {
    const calls: { url: string; method: string; body: string }[] = [];
    const client = new HomeAssistantClient('http://ha.local:8123', 't', {
      fetch: (async (url: URL, init: RequestInit) => {
        calls.push({ url: String(url), method: String(init.method), body: String(init.body) });
        return new Response('{}', { status: 200 });
      }) as unknown as typeof fetch,
    });
    expect(await client.fireEvent('burrow_task_done', { task: 'Fern' })).toBe(true);
    expect(await client.fireEvent('light_turn_on', { task: 'x' })).toBe(false);
    expect(await client.fireEvent('burrow_../services', { task: 'x' })).toBe(false);
    expect(calls).toEqual([{ url: 'http://ha.local:8123/api/events/burrow_task_done', method: 'POST', body: '{"task":"Fern"}' }]);
  });
});

describe('wall calendar adds', () => {
  test('a saved add at the wall fires burrow_event_added with its title, day, time and adder', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { createApp } = await import('../server/app.ts');
    const { seed } = await import('../server/seed.ts');
    const { rid, sha256 } = await import('../server/lib/ids.ts');
    const saved = new Map<string, string | undefined>();
    for (const k of Object.keys(process.env).filter((k) => k.startsWith('BURROW_CAL_'))) { saved.set(k, process.env[k]); delete process.env[k]; }
    const demo = process.env.BURROW_DEMO_MODE;
    process.env.BURROW_DEMO_MODE = 'off';
    const dir = mkdtempSync(join(tmpdir(), 'house-events-cal-'));
    const app = createApp(join(dir, `${rid('he')}.sqlite`));
    try {
      seed(app.db);
      const sent = recorder();
      const panel = await app.fetch(new Request('http://hearth.local/api/panel'), '127.0.0.1');
      const day = ((await panel.json()) as { blocks: { calendar: { date: string } } }).blocks.calendar.date;
      const token = crypto.randomUUID() + crypto.randomUUID();
      app.db.query('INSERT INTO tasks_wall_sessions (token_hash, user_id, by_person, parent, expires_at) VALUES (?, ?, ?, ?, ?)')
        .run(sha256(token), userId('Nora'), userId('Nora'), 0, Date.now() + 60_000);
      const res = await app.fetch(new Request('http://hearth.local/api/panel/m/calendar/wall/events', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-burrow-wall-session': token },
        body: JSON.stringify({ key: 'house-events-add-0001', title: 'Made-up telescope night', day, all_day: false, start: '18:00', end: '19:30' }),
      }), '127.0.0.1');
      expect(res.status).toBe(200);
      await settle();
      expect(sent).toEqual([{ name: 'burrow_event_added', data: { title: 'Made-up telescope night', day, time: '6:00 PM', by: 'Nora', via: 'wall' } }]);
    } finally {
      app.db.close();
      rmSync(dir, { recursive: true, force: true });
      for (const [k, v] of saved) if (v !== undefined) process.env[k] = v;
      if (demo === undefined) delete process.env.BURROW_DEMO_MODE; else process.env.BURROW_DEMO_MODE = demo;
    }
  });
});
