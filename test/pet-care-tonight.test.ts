import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { rid } from '../server/lib/ids.ts';
import { exportCare, panelCare, parsePets, restoreCare, setPetsForTest, UNDO_MS, type PetConfig } from '../server/modules/map/care.ts';
import { episodes, movies, order, panelTonight, refreshTonight, setTonightFetch } from '../server/modules/map/tonight.ts';
import { careState, houseCardOn, tonightWhen } from '../client/src/wall/home/HouseCard.tsx';

let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'pets-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
afterEach(() => {
  setPetsForTest(null);
  setTonightFetch(null);
  for (const k of ['BURROW_SONARR_URL', 'BURROW_SONARR_KEY', 'BURROW_RADARR_URL', 'BURROW_RADARR_KEY']) delete process.env[k];
});

const CASPER: PetConfig[] = parsePets({ pets: [{ name: 'Casper', icon: '🐶', care: [
  { id: 'fed', label: 'Fed', every_hours: 12 },
  { id: 'walk', label: 'Walk', every_hours: 6 },
] }] });

const app = () => createApp(join(tmp, `${rid('pets')}.sqlite`));
const post = (a: ReturnType<typeof createApp>, path: string, body: unknown, ip = '127.0.0.1') =>
  a.fetch(new Request(`http://burrow.local/api/panel/m/map${path}`, {
    method: 'POST',
    headers: { origin: 'http://burrow.local', host: 'burrow.local', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }), ip);

describe('pet care config', () => {
  test('parses pets and skips junk; defaults every_hours to 24', () => {
    const pets = parsePets({ pets: [
      { name: 'Casper', care: [{ label: 'Fed' }, { label: 'Fed' }, { id: 'meds', label: 'Meds', every_hours: -1 }, 'x'] },
      { name: '' }, { name: 'NoCare', care: [] }, null,
    ] });
    expect(pets).toEqual([{ id: 'casper', name: 'Casper', icon: null, care: [
      { id: 'fed', label: 'Fed', icon: null, every_hours: 24 },
      { id: 'meds', label: 'Meds', icon: null, every_hours: 24 },
    ] }]);
    expect(parsePets(null)).toEqual([]);
  });

  test('no pets means no care block (the verse card stays)', () => {
    setPetsForTest([]);
    expect(panelCare(app().db)).toBeUndefined();
  });
});

describe('pet care at the wall', () => {
  test('a tap marks it done, the panel shows it, and it can be taken back', async () => {
    setPetsForTest(CASPER);
    const a = app();
    expect(panelCare(a.db)!.pets[0]!.items.map((i) => i.last_at)).toEqual([null, null]);
    const res = await post(a, '/care', { pet: 'casper', item: 'fed' });
    expect(res.status).toBe(200);
    const { id } = await res.json() as { id: string };
    const fed = panelCare(a.db)!.pets[0]!.items[0]!;
    expect(fed.undo_id).toBe(id);
    expect(Date.parse(fed.due_at!) - Date.parse(fed.last_at!)).toBe(12 * 3_600_000);
    expect(a.db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'map.panel.care'").get()).toEqual({ n: 1 });
    expect((await post(a, '/care/undo', { id })).status).toBe(200);
    expect(panelCare(a.db)!.pets[0]!.items[0]!.last_at).toBeNull();
  });

  test('unknown items are not found, and taps from off the wall network are refused', async () => {
    setPetsForTest(CASPER);
    const a = app();
    expect((await post(a, '/care', { pet: 'casper', item: 'meds' })).status).toBe(404);
    expect((await post(a, '/care', { pet: 'casper', item: 'fed' }, '10.9.9.9')).status).toBe(404);
    expect(a.db.query('SELECT COUNT(*) AS n FROM map_pet_care').get()).toEqual({ n: 0 });
  });

  test('an old tap cannot be undone', async () => {
    setPetsForTest(CASPER);
    const a = app();
    const old = new Date(Date.now() - UNDO_MS - 1000).toISOString();
    a.db.query("INSERT INTO map_pet_care (id, pet, item, at, via, by_user) VALUES ('pc_old','casper','walk',?,'wall',NULL)").run(old);
    expect(panelCare(a.db)!.pets[0]!.items[1]!.undo_id).toBeNull();
    expect((await post(a, '/care/undo', { id: 'pc_old' })).status).toBe(400);
  });

  test('export and restore round-trip the taps', async () => {
    setPetsForTest(CASPER);
    const a = app();
    await post(a, '/care', { pet: 'casper', item: 'walk' });
    const file = exportCare(a.db);
    const b = app();
    restoreCare(b.db, [file]);
    expect(exportCare(b.db)).toEqual(file);
    expect(() => restoreCare(app().db, [{ path: file.path, content: '[{"id":"x"}]' }])).toThrow('row 0 is malformed');
  });

  test('the button says done, due or not yet', () => {
    const now = new Date('2026-12-09T15:00:00Z');
    const base = { id: 'fed', label: 'Fed', icon: null, every_hours: 6, undo_id: null };
    expect(careState({ ...base, last_at: null, due_at: null }, now).state).toBe('never');
    expect(careState({ ...base, last_at: '2026-12-09T12:00:00Z', due_at: '2026-12-09T18:00:00Z' }, now).state).toBe('done');
    expect(careState({ ...base, last_at: '2026-12-09T06:00:00Z', due_at: '2026-12-09T12:00:00Z' }, now))
      .toEqual({ state: 'due', line: 'due 3 h ago' });
  });
});

describe('new tonight', () => {
  test('unset means no block', () => {
    expect(panelTonight()).toBeUndefined();
    expect(houseCardOn(undefined, undefined)).toBe(false);
  });

  test('reads both calendars with the key in a header, ready first', async () => {
    process.env.BURROW_SONARR_URL = 'http://sonarr.lan:8989/';
    process.env.BURROW_SONARR_KEY = 's-key';
    process.env.BURROW_RADARR_URL = 'http://radarr.lan:7878';
    process.env.BURROW_RADARR_KEY = 'r-key';
    const asked: { url: string; key: string | null; method?: string }[] = [];
    setTonightFetch(async (url, init) => {
      asked.push({ url, key: new Headers(init.headers).get('x-api-key'), method: init.method });
      if (url.startsWith('http://sonarr.lan')) {
        return Response.json([
          { series: { title: 'Severance' }, seasonNumber: 2, episodeNumber: 4, airDateUtc: '2026-12-10T02:00:00Z', hasFile: false },
          { series: { title: 'Slow Horses' }, seasonNumber: 4, episodeNumber: 1, airDateUtc: '2026-12-09T05:00:00Z', hasFile: true },
        ]);
      }
      return Response.json([{ title: 'Dune: Part Two', hasFile: true }, { title: 'Not Yet', hasFile: false }]);
    });
    await refreshTonight(new Date('2026-12-09T15:00:00Z'));
    expect(asked.every((a) => a.method === 'GET' && !a.url.includes('key'))).toBe(true);
    expect(asked.map((a) => a.key).sort()).toEqual(['r-key', 's-key']);
    expect(asked[0]!.url.startsWith('http://sonarr.lan:8989/api/v3/calendar?')).toBe(true);
    const block = panelTonight()!;
    expect(block.items.map((i) => i.title)).toEqual(['Dune: Part Two', 'Slow Horses', 'Severance']);
    expect(houseCardOn(undefined, block)).toBe(true);
  });

  test('a failed read keeps the last good list', async () => {
    process.env.BURROW_RADARR_URL = 'http://radarr.lan:7878';
    process.env.BURROW_RADARR_KEY = 'r-key';
    let up = true;
    setTonightFetch(async () => { if (!up) throw new Error('down'); return Response.json([{ title: 'Dune', hasFile: true }]); });
    await refreshTonight();
    up = false;
    await refreshTonight();
    expect(panelTonight()!.items.map((i) => i.title)).toEqual(['Dune']);
  });

  test('row helpers', () => {
    expect(episodes([{ title: 'x' }, null, {}])).toHaveLength(1);
    expect(movies([{ title: 'x', hasFile: false }])).toEqual([]);
    expect(order(Array.from({ length: 9 }, (_, i) => ({ kind: 'movie' as const, title: `${i}`, sub: null, at: null, ready: true })))).toHaveLength(5);
    expect(tonightWhen({ kind: 'movie', title: 'x', sub: null, at: null, ready: true })).toBe('ready');
  });
});
