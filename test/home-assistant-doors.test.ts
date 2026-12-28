// The routes Home Assistant needs beside the ones Hearth's own screens use (docs/HOME-ASSISTANT.md):
// a to-do list that can be put right, pet care from a phone, "has anything changed", and a token handed back.
import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE, mintToken } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { setPetsForTest, UNDO_MS } from '../server/modules/map/care.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { shownUnder } from '../shared/shown-under.ts';

type Answer = { status: number; body: any };

const SCOPES = ['core:read', 'grocery:read', 'grocery:write', 'map:read', 'map:write'];

function house() {
  const app = createApp(':memory:');
  seedUsers(app.db);
  const token = mintToken(app.db, 'Home Assistant', SCOPES, userId('Alex'));
  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = { authorization: `Bearer ${token.token}` }): Promise<Answer> {
    const response = await app.fetch(new Request(`http://hearth.local${path}`, {
      method,
      headers: { host: 'hearth.local', 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
    return { status: response.status, body: await response.json() };
  }
  const audits = (like: string) => app.db
    .query<{ actor: string; action: string; target: string }, [string]>('SELECT actor, action, target FROM audit_log WHERE action LIKE ? ORDER BY id')
    .all(like);
  return { app, token, call, audits };
}

afterEach(() => setPetsForTest(null));

describe('the grocery list, put right from another app', () => {
  const M = '/api/m/grocery';
  const names = (items: { name: string }[]) => items.map((item) => item.name);

  test('a check-off is shown for a day, and taking it back puts the item where it stood', async () => {
    const { app, call, audits } = house();
    const milk = (await call('POST', `${M}/items`, { name: 'Milk', qty_note: '2 gallons' })).body;
    // The list is in the order things were added, so the first one needs an earlier time than the second.
    app.db.query("UPDATE grocery_items SET created_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").run(milk.id);
    await call('POST', `${M}/items`, { name: 'Bread' });

    await call('POST', `${M}/items/${milk.id}/done`);
    const after = (await call('GET', `${M}/state`)).body;
    expect(names(after.items)).toEqual(['Bread']);
    expect(after.checked).toEqual([{ id: milk.id, name: 'Milk', qty_note: '2 gallons', resolved_at: expect.any(String) }]);

    const back = await call('POST', `${M}/items/${milk.id}/open`);
    expect(back).toMatchObject({ status: 200, body: { id: milk.id, name: 'Milk', qty_note: '2 gallons' } });
    const again = (await call('GET', `${M}/state`)).body;
    expect(names(again.items)).toEqual(['Milk', 'Bread']);
    expect(again.checked).toEqual([]);
    expect(again.history_names).toEqual([]);
    expect(audits('grocery.item.open')).toHaveLength(1);

    // An item that is on the list, or was never there, has nothing to take back.
    expect((await call('POST', `${M}/items/${milk.id}/open`)).status).toBe(404);
    expect((await call('POST', `${M}/items/missing/open`)).status).toBe(404);
  });

  test('a day later a checked item is only history', async () => {
    const { app, call } = house();
    const milk = (await call('POST', `${M}/items`, { name: 'Milk' })).body;
    await call('POST', `${M}/items/${milk.id}/done`);
    app.db.query('UPDATE grocery_items SET resolved_at = ? WHERE id = ?').run(new Date(Date.now() - 25 * 3_600_000).toISOString(), milk.id);
    expect((await call('GET', `${M}/state`)).body).toMatchObject({ items: [], checked: [], history_names: ['milk'] });
  });

  test('a name that was added again answers with the item on the list, and nothing stands there twice', async () => {
    const { call, audits } = house();
    const first = (await call('POST', `${M}/items`, { name: 'Milk' })).body;
    await call('POST', `${M}/items/${first.id}/done`);
    const second = (await call('POST', `${M}/items`, { name: ' milk ' })).body;
    expect(second.id).not.toBe(first.id);

    expect((await call('POST', `${M}/items/${first.id}/open`)).body.id).toBe(second.id);
    const state = (await call('GET', `${M}/state`)).body;
    expect(state.items).toHaveLength(1);
    expect(state.checked).toHaveLength(1);
    expect(audits('grocery.item.open')).toEqual([]);
  });

  test('an item is renamed and given another quantity; a name on the list already is refused', async () => {
    const { call, audits } = house();
    const item = (await call('POST', `${M}/items`, { name: 'Aples', qty_note: 'six' })).body;
    await call('POST', `${M}/items`, { name: 'Bread' });

    expect((await call('PATCH', `${M}/items/${item.id}`, { name: 'Apples' })).body).toMatchObject({ name: 'Apples', qty_note: 'six' });
    expect((await call('PATCH', `${M}/items/${item.id}`, { qty_note: 'eight' })).body).toMatchObject({ name: 'Apples', qty_note: 'eight' });
    expect((await call('PATCH', `${M}/items/${item.id}`, { qty_note: null })).body).toMatchObject({ name: 'Apples', qty_note: null });
    // Its own name, written differently, is not somebody else's.
    expect((await call('PATCH', `${M}/items/${item.id}`, { name: 'APPLES' })).body.name).toBe('APPLES');
    expect(audits('grocery.item.edit')).toHaveLength(4);

    expect(await call('PATCH', `${M}/items/${item.id}`, { name: 'bread' })).toMatchObject({ status: 400, body: { message: 'that is on the list already' } });
    expect((await call('PATCH', `${M}/items/${item.id}`, { name: '  ' })).status).toBe(400);
    expect((await call('PATCH', `${M}/items/${item.id}`, {})).status).toBe(400);
    expect(audits('grocery.item.edit')).toHaveLength(4);
    // The new name is the one a later add finds.
    expect((await call('POST', `${M}/items`, { name: 'apples' })).body.id).toBe(item.id);

    await call('POST', `${M}/items/${item.id}/done`);
    expect((await call('PATCH', `${M}/items/${item.id}`, { name: 'Pears' })).status).toBe(404);
  });

  test('an item leaves the list for good; a checked one keeps its name for the suggestions', async () => {
    const { app, call, audits } = house();
    const slip = (await call('POST', `${M}/items`, { name: 'Mlk' })).body;
    const milk = (await call('POST', `${M}/items`, { name: 'Milk' })).body;
    app.db.query('INSERT INTO grocery_item_requests (item_id, user_id, created_at) VALUES (?, ?, ?)').run(slip.id, userId('Sam'), new Date().toISOString());
    await call('POST', `${M}/items/${milk.id}/done`);

    expect(await call('DELETE', `${M}/items/${slip.id}`)).toEqual({ status: 200, body: { ok: true } });
    expect(await call('DELETE', `${M}/items/${milk.id}`)).toEqual({ status: 200, body: { ok: true } });
    expect((await call('GET', `${M}/state`)).body).toMatchObject({ items: [], checked: [], history_names: ['milk'] });
    expect(app.db.query('SELECT id FROM grocery_items').all()).toEqual([{ id: milk.id }]);
    expect(audits('grocery.item.delete').map((row) => row.target)).toEqual([slip.id, milk.id]);

    expect((await call('DELETE', `${M}/items/${slip.id}`)).status).toBe(404);
    expect((await call('DELETE', `${M}/items/${milk.id}`)).status).toBe(404);
  });
});

describe('pet care from a phone', () => {
  const M = '/api/m/map';
  const pets = [{ id: 'buddy', name: 'Buddy', icon: null, care: [{ id: 'walk', label: 'Walk', icon: null, every_hours: 6 }] }];

  test('a tap is kept with the person who made it, and can be taken back for ten minutes', async () => {
    setPetsForTest(pets);
    const { app, token, call, audits } = house();
    expect((await call('GET', `${M}/care`)).body.pets[0].items[0]).toMatchObject({ id: 'walk', label: 'Walk', last_at: null, due_at: null });

    const mark = await call('POST', `${M}/care`, { pet: 'buddy', item: 'walk' });
    expect(mark).toEqual({ status: 200, body: { id: expect.any(String), at: expect.any(String) } });
    expect(app.db.query('SELECT pet, item, via, by_user FROM map_pet_care').all()).toEqual([{ pet: 'buddy', item: 'walk', via: 'portal', by_user: userId('Alex') }]);
    const item = (await call('GET', `${M}/care`)).body.pets[0].items[0];
    expect(item).toMatchObject({ last_at: mark.body.at, undo_id: mark.body.id });
    expect(Date.parse(item.due_at) - Date.parse(item.last_at)).toBe(6 * 3_600_000);

    expect(await call('POST', `${M}/care/undo`, { id: mark.body.id })).toEqual({ status: 200, body: { ok: true } });
    expect((await call('GET', `${M}/care`)).body.pets[0].items[0].last_at).toBeNull();
    expect(audits('map.care%')).toEqual([
      { actor: `agent:${token.id}`, action: 'map.care', target: 'buddy/walk' },
      { actor: `agent:${token.id}`, action: 'map.care.undo', target: 'buddy/walk' },
    ]);

    const old = (await call('POST', `${M}/care`, { pet: 'buddy', item: 'walk' })).body.id;
    app.db.query('UPDATE map_pet_care SET at = ? WHERE id = ?').run(new Date(Date.now() - UNDO_MS - 1000).toISOString(), old);
    expect((await call('POST', `${M}/care/undo`, { id: old })).status).toBe(400);
  });

  test('a house with no pets has none, and a pet it does not know is refused', async () => {
    setPetsForTest([]);
    const { call, audits } = house();
    expect(await call('GET', `${M}/care`)).toEqual({ status: 200, body: { pets: [] } });
    expect((await call('POST', `${M}/care`, { pet: 'buddy', item: 'walk' })).status).toBe(404);
    expect((await call('POST', `${M}/care`)).status).toBe(400);
    expect(audits('map.care%')).toEqual([]);
  });
});

describe('has anything changed', () => {
  test('the number moves with a change and stands still for a read', async () => {
    const { call } = house();
    const first = (await call('GET', '/api/pulse')).body;
    expect(first).toEqual({ last: expect.any(Number) });
    await call('GET', '/api/m/grocery/state');
    expect((await call('GET', '/api/pulse')).body).toEqual(first);
    await call('POST', '/api/m/grocery/items', { name: 'Milk' });
    expect((await call('GET', '/api/pulse')).body.last).toBeGreaterThan(first.last);
  });

  test('a house where nothing has happened yet answers 0, and a stranger is refused', async () => {
    const { app, call } = house();
    app.db.query('DELETE FROM audit_log').run();
    expect((await call('GET', '/api/pulse')).body).toEqual({ last: 0 });
    expect((await call('GET', '/api/pulse', undefined, {})).status).toBe(401);
  });
});

describe('a token hands itself back', () => {
  test('it never works again, and the log says it was the token itself', async () => {
    const { app, token, call, audits } = house();
    const other = mintToken(app.db, 'Another agent', ['core:read'], userId('Alex'));
    expect(await call('DELETE', '/api/token')).toEqual({ status: 200, body: { ok: true } });
    expect((await call('GET', '/api/pulse')).status).toBe(401);
    expect((await call('DELETE', '/api/token')).status).toBe(401);
    expect((await call('GET', '/api/pulse', undefined, { authorization: `Bearer ${other.token}` })).status).toBe(200);
    expect(audits('token.%')).toEqual([{ actor: `agent:${token.id}`, action: 'token.return', target: token.id }]);
  });

  test('a signed-in person has no token here, so nothing happens', async () => {
    const { app, call, audits } = house();
    const raw = rid('session');
    app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .run(sha256(raw), userId('Alex'), new Date().toISOString(), '2099-01-01T00:00:00Z');
    expect((await call('DELETE', '/api/token', undefined, { cookie: `${COOKIE}=${raw}` })).status).toBe(401);
    expect((await call('DELETE', '/api/token', undefined, {})).status).toBe(401);
    expect(audits('token.%')).toEqual([]);
    expect((await call('GET', '/api/pulse')).status).toBe(200);
  });
});

// The integration has its own tests, which need Python and Home Assistant (test/home-assistant/). These two are for
// a change on Hearth's side that would break it.
describe('the integration', () => {
  const part = (file: string) => readFileSync(join(import.meta.dir, '../custom_components/hearth', file), 'utf8');

  test('may read all it shows with the scopes it asks for', async () => {
    const { app, call } = house();
    const [, list] = part('config_flow.py').match(/^SCOPES = \[(.*?)\]/ms)!;
    const { token } = mintToken(app.db, 'Home Assistant', list!.match(/\w+:\w+/g)!, userId('Alex'));
    const reads = [...part('coordinator.py').matchAll(/"GET", f?"([^"]+)"/g)]
      .map(([, path]) => path!.replace('{id_}', userId('Maya')).replace('{first}', '2026-12-01').replace('{last}', '2026-12-31'));
    expect(reads).toContain('/api/pulse');
    for (const path of reads) {
      const { status } = await call('GET', path, undefined, { authorization: `Bearer ${token}` });
      expect({ path, status }).toEqual({ path, status: 200 });
    }
  });

  test('shows Hearth under a path Hearth takes, and its page in the menu asks at the same addresses', () => {
    const [ui, key] = ['UI_PATH', 'KEY_PATH'].map((name) => part('const.py').match(new RegExp(`^${name}: Final = "(.+)"$`, 'm'))![1]!);
    expect(shownUnder(ui)).toBe(ui!);
    const page = part('panel/hearth-panel.js');
    expect(page.match(/'\/api\/[^']+'/g)).toEqual([`'${ui}'`, `'${key}'`]);
  });
});
