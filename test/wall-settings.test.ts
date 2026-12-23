import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { rid } from '../server/lib/ids.ts';
import { ageSession, exportSettings, IDLE_MS, readSettings, resetSettingsLock, restoreSettings } from '../server/modules/map/settings.ts';
import { panelCare, setPetsForTest } from '../server/modules/map/care.ts';
import { everyWords, nextIcon, SettingsPinPad, stepEvery } from '../client/src/wall/settings/WallSettings.tsx';
import { NumberPad } from '../client/src/wall/kit/NumberPad.tsx';
import { element } from './fixtures/prayer-session-harness.ts';
import { holidaySeason } from '../server/modules/map/holidays.ts';
import { wallAdultTasks } from '../server/modules/tasks/index.ts';

let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'settings-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
afterEach(() => { resetSettingsLock(); delete process.env.BURROW_SETTINGS_PIN; setPetsForTest(null); });

const app = () => createApp(join(tmp, `${rid('settings')}.sqlite`));
type App = ReturnType<typeof app>;
const post = async (a: App, verb: string, body: unknown, ip = '127.0.0.1') => {
  const res = await a.fetch(new Request(`http://burrow.local/api/panel/m/map/settings/${verb}`, {
    method: 'POST',
    headers: { origin: 'http://burrow.local', host: 'burrow.local', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }), ip);
  return { status: res.status, body: await res.json().catch(() => null) as Record<string, any> };
};
const unlocked = async (a: App) => {
  process.env.BURROW_SETTINGS_PIN = '4821';
  const r = await post(a, 'unlock', { pin: '4821' });
  expect(r.body.ok).toBe(true);
  return r.body.token as string;
};

describe('wall settings menu', () => {
  test('the settings keypad waits for explicit submission for every supported PIN length', async () => {
    const a = app();
    let value = '';
    const attempts: string[] = [];
    const draw = (busy = false) => SettingsPinPad({
      value, onChange: next => { value = next; }, unlock: () => attempts.push(value), busy, note: '',
    });
    const button = (busy = false) => element(draw(busy), el => el.props.children === 'Unlock')!.props;
    for (const digit of '01234567') {
      const pad = element(draw(), el => el.type === NumberPad)!.props;
      expect(pad.onComplete).toBeUndefined();
      expect(pad.length).toBe(8);
      pad.onChange(value + digit);
      expect(button().disabled).toBe(value.length < 4);
      if (value.length >= 4) {
        expect(button(true).disabled).toBe(true);
        button().onClick();
        process.env.BURROW_SETTINGS_PIN = value;
        expect((await post(a, 'unlock', { pin: attempts.at(-1) })).body.ok).toBe(true);
      }
    }
    expect(attempts).toEqual(['0123', '01234', '012345', '0123456', '01234567']);
  });

  test('overlong and non-ASCII input receive the same refusal as other wrong PINs', async () => {
    const a = app();
    process.env.BURROW_SETTINGS_PIN = '4821';
    for (const pin of ['123456789', '１２３４']) {
      expect((await post(a, 'unlock', { pin })).body).toEqual({ ok: false, reason: 'wrong' });
    }
  });

  test('with no PIN set, it says so and never opens', async () => {
    const a = app();
    expect((await post(a, 'unlock', { pin: '0000' })).body).toEqual({ ok: false, reason: 'no_pin' });
    expect((await post(a, 'read', { token: 'x' })).status).toBe(403);
  });

  test('a wrong PIN is refused; five rest the pad', async () => {
    process.env.BURROW_SETTINGS_PIN = '4821';
    const a = app();
    for (let i = 0; i < 4; i++) expect((await post(a, 'unlock', { pin: '1111' })).body.reason).toBe('wrong');
    expect((await post(a, 'unlock', { pin: '1111' })).body.reason).toBe('wrong');
    expect((await post(a, 'unlock', { pin: '4821' })).body.reason).toBe('resting');
  });

  test('only the kitchen wall network may open it', async () => {
    process.env.BURROW_SETTINGS_PIN = '4821';
    expect((await post(app(), 'unlock', { pin: '4821' }, '10.9.9.9')).status).toBe(404);
  });

  test('saves the house name into the panel branding, and null puts it back', async () => {
    const a = app();
    const token = await unlocked(a);
    expect((await post(a, 'save', { token, patch: { house_name: '  Hearth ' } })).body.settings.house_name).toBe('Hearth');
    expect(readSettings(a.db)).toEqual({ house_name: 'Hearth' });
    const panel = await (await a.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }), '127.0.0.1')).json() as any;
    expect(panel.branding.houseName).toBe('Hearth');
    expect(panel.settings).toEqual({ pin: true });
    await post(a, 'save', { token, patch: { house_name: null } });
    expect(readSettings(a.db)).toEqual({});
    expect(a.db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'map.panel.settings.save'").get()).toEqual({ n: 2 });
  });

  test('card switches reflect environment defaults, saved overrides and resets on the wall', async () => {
    const a = app();
    const token = await unlocked(a);
    const before = [process.env.BURROW_WALL_ADULT_TASKS, process.env.BURROW_HOLIDAY_LOOKS];
    const season = () => holidaySeason({ db: a.db, userId: null, family: true, today: new Date('2026-12-12T12:00:00Z') });
    try {
      process.env.BURROW_WALL_ADULT_TASKS = 'on';
      process.env.BURROW_HOLIDAY_LOOKS = 'off';
      const defaults = { wall_adult_tasks: true, holiday_looks: false };
      expect((await post(a, 'read', { token })).body.settings).toMatchObject(defaults);
      expect(readSettings(a.db)).toEqual({});
      expect(season()).toBeNull();
      const patch = { wall_adult_tasks: false, holiday_looks: true };
      expect((await post(a, 'save', { token, patch })).body.settings).toMatchObject(patch);
      expect(wallAdultTasks(process.env, a.db)).toBe(false);
      expect(season()).toEqual({ name: 'christmas' });
      const reset = { wall_adult_tasks: null, holiday_looks: null };
      expect((await post(a, 'save', { token, patch: reset })).body.settings).toMatchObject(defaults);
      expect(wallAdultTasks(process.env, a.db)).toBe(true);
      expect(season()).toBeNull();
    } finally {
      if (before[0] === undefined) delete process.env.BURROW_WALL_ADULT_TASKS;
      else process.env.BURROW_WALL_ADULT_TASKS = before[0];
      if (before[1] === undefined) delete process.env.BURROW_HOLIDAY_LOOKS;
      else process.env.BURROW_HOLIDAY_LOOKS = before[1];
    }
  });

  test('the Outside switches are off until BURROW_OUTSIDE or the menu says so, and a wrong quality is refused', async () => {
    const a = app();
    const token = await unlocked(a);
    const before = process.env.BURROW_OUTSIDE;
    try {
      delete process.env.BURROW_OUTSIDE;
      expect((await post(a, 'read', { token })).body.settings).toMatchObject({ outside_page: false, outside_board: false, outside_rest: false, outside_motion: true, outside_quality: 'auto' });
      process.env.BURROW_OUTSIDE = 'page,rest';
      expect((await post(a, 'read', { token })).body.settings).toMatchObject({ outside_page: true, outside_board: false, outside_rest: true });
      const saved = await post(a, 'save', { token, patch: { outside_page: false, outside_board: true, outside_quality: 'low', outside_motion: false } });
      expect(saved.body.settings).toMatchObject({ outside_page: false, outside_board: true, outside_rest: true, outside_quality: 'low', outside_motion: false });
      for (const patch of [{ outside_quality: 'best' }, { outside_page: 'yes' }, { outside_rest: 1 }]) expect((await post(a, 'save', { token, patch })).status).toBe(400);
      expect(readSettings(a.db)).toEqual({ outside_page: false, outside_board: true, outside_quality: 'low', outside_motion: false });
      await post(a, 'save', { token, patch: { outside_page: null } });
      expect((await post(a, 'read', { token })).body.settings.outside_page).toBe(true);
    } finally {
      if (before === undefined) delete process.env.BURROW_OUTSIDE; else process.env.BURROW_OUTSIDE = before;
    }
  });

  test('saved pets win over the pets file', async () => {
    setPetsForTest(null);
    const a = app();
    const token = await unlocked(a);
    await post(a, 'save', { token, patch: { pets: [{ name: 'Buddy', icon: '🐶', care: [{ label: 'Fed', icon: null, every_hours: 12 }, { label: 'Meds', icon: '💊', every_hours: 24 }] }] } });
    expect(panelCare(a.db)!.pets[0]!.items.map((i) => i.id)).toEqual(['fed', 'meds']);
  });

  test('bad values are refused whole, and secrets are only reported as set or not', async () => {
    const a = app();
    const token = await unlocked(a);
    expect((await post(a, 'save', { token, patch: { house_name: 'ok', sonarr_url: 'ftp://x' } })).status).toBe(400);
    expect((await post(a, 'save', { token, patch: { sonarr_key: 'secret' } })).status).toBe(400);
    expect(readSettings(a.db)).toEqual({});
    process.env.BURROW_SONARR_KEY = 'abc';
    const read = (await post(a, 'read', { token })).body;
    delete process.env.BURROW_SONARR_KEY;
    expect(read.secrets.sonarr_key).toBe(true);
    expect(JSON.stringify(read)).not.toContain('abc');
  });

  test('locks after two minutes with no activity, and activity keeps it open', async () => {
    const a = app();
    const token = await unlocked(a);
    ageSession(token, IDLE_MS - 5_000);
    expect((await post(a, 'ping', { token })).body.ok).toBe(true);
    ageSession(token, IDLE_MS - 5_000);
    expect((await post(a, 'read', { token })).body.ok).toBe(true);
    ageSession(token, IDLE_MS + 1);
    expect((await post(a, 'read', { token })).status).toBe(403);
  });

  test('lock ends the session at once', async () => {
    const a = app();
    const token = await unlocked(a);
    await post(a, 'lock', { token });
    expect((await post(a, 'ping', { token })).status).toBe(403);
  });

  test('export and restore round-trip the settings', async () => {
    const a = app();
    const token = await unlocked(a);
    await post(a, 'save', { token, patch: { house_name: 'Hearth', wall_verse: true, health_checks: [{ name: 'NAS', url: 'https://nas.lan' }] } });
    const file = exportSettings(a.db);
    const b = app();
    restoreSettings(b.db, [file]);
    expect(readSettings(b.db)).toEqual(readSettings(a.db));
    expect(() => restoreSettings(app().db, [{ path: file.path, content: '[{"key":"nope","value":1,"updated_at":"2026-01-01T00:00:00Z"}]' }])).toThrow('row 0');
  });

  test('menu helpers', () => {
    expect(stepEvery(12, 1)).toBe(24);
    expect(stepEvery(1, -1)).toBe(1);
    expect(stepEvery(5, -1)).toBe(4);
    expect(everyWords(24)).toBe('daily');
    expect(everyWords(168)).toBe('weekly');
    expect(everyWords(6)).toBe('6 h');
    expect(nextIcon(['a', 'b'], 'b')).toBe('a');
    expect(nextIcon(['a', 'b'], null)).toBe('a');
  });
});
