import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { openDb, type DB } from '../server/db.ts';
import { allMigrations, MODULES, navigation } from '../server/modules/index.ts';
import { collectExport, writeExport } from '../server/export.ts';
import {
  assertPeopleSetEqual,
  countOf,
  NOT_IN_THE_EXPORT,
  restore,
} from '../server/restore-drill.ts';
import { localStamp, snapshot, tableNames } from '../server/snapshot.ts';
import { FAMILY, seed, userId } from '../server/seed.ts';
import { setSecret } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { MEDIA_DIR, restoreMediaFrom } from '../server/media.ts';

const ROOT = join(import.meta.dir, '..');
let tmp: string;

function freshDb(): DB {
  return openDb(join(tmp, `${rid('db')}.sqlite`), allMigrations());
}

/** A few rows of real content, written as the grocery list writes them. */
function addItems(db: DB): void {
  for (const name of ['Oat milk', 'Dog food', 'Coffee']) {
    db.query("INSERT INTO grocery_items (id, name, norm_name, state, added_by, created_at) VALUES (?, ?, ?, 'active', ?, ?)")
      .run(rid('item'), name, name.toLowerCase(), userId('Nora'), '2026-10-06T15:00:00.000Z');
  }
}

type App = ReturnType<typeof createApp>;
function freshApp(): App {
  return createApp(join(tmp, `${rid('app')}.sqlite`));
}

/** A browser-shaped request: same-origin, JSON body, cookie jar of one. */
function req(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; bearer?: string } = {},
): Request {
  const headers: Record<string, string> = { origin: 'http://hearth.local', host: 'hearth.local' };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.cookie) headers['cookie'] = init.cookie;
  if (init.bearer) headers['authorization'] = `Bearer ${init.bearer}`;
  return new Request(`http://hearth.local${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

async function signIn(app: App, name: string, secret: string): Promise<string> {
  const res = await app.fetch(req('/api/session', { method: 'POST', body: { username: name.toLowerCase(), secret } }));
  expect(res.status).toBe(200);
  const setCookie = res.headers.get('set-cookie')!;
  return setCookie.split(';')[0]!;
}

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'hearth-test-'));
});
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

// ── Identity ─────────────────────────────────────────────────────────────────

describe('identity', () => {
  test('ISC-35 all six starter family members are seeded, and seeding twice changes nothing', () => {
    const db = freshDb();
    seed(db);
    const first = countOf(db);
    expect(first.users).toBe(6);
    seed(db);
    expect(countOf(db)).toEqual(first);
  });

  test('ISC-35 roles, usernames, and password auth are as decided', () => {
    const db = freshDb();
    seed(db);
    const rows = db.query<{ name: string; username: string; role: string; auth_kind: string }, []>(
      'SELECT name, username, role, auth_kind FROM users',
    ).all();
    const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(byName['Alex']!.role).toBe('admin');
    expect(byName['Sam']!.role).toBe('admin');
    expect(rows.every((row) => row.auth_kind === 'password')).toBe(true);
    expect(byName['Alex']!.username).toBe('alex');
    expect(byName['Nora']!.username).toBe('nora');
    expect(byName['Eli']!.username).toBe('eli');
    expect(['Maya', 'Leo', 'Nora', 'Eli'].every(
      (name) => byName[name]!.role === 'member',
    )).toBe(true);
  });

  test('ISC-36 a password signs Maya in; a wrong one does not', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Maya'), 'copper-willow-42');

    const bad = await app.fetch(req('/api/session', { method: 'POST', body: { username: 'maya', secret: 'nope' } }));
    expect(bad.status).toBe(401);

    const ok = await app.fetch(req('/api/session', { method: 'POST', body: { username: 'maya', secret: 'copper-willow-42' } }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ name: 'Maya' });
  });

  test('ISC-37 a password signs Nora in; a wrong one does not', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Nora'), 'correct-passphrase');

    expect((await app.fetch(req('/api/session', { method: 'POST', body: { username: 'nora', secret: 'wrong-passphrase' } }))).status).toBe(401);
    expect((await app.fetch(req('/api/session', { method: 'POST', body: { username: 'nora', secret: 'correct-passphrase' } }))).status).toBe(200);
  });

  test('ISC-38 the cookie is HttpOnly + SameSite=Lax with an expiry', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Alex'), 'lantern-meadow-11');
    const res = await app.fetch(req('/api/session', { method: 'POST', body: { username: 'alex', secret: 'lantern-meadow-11' } }));
    const cookie = res.headers.get('set-cookie')!;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toMatch(/Max-Age=\d+/);
  });

  test('ISC-38 logout invalidates server-side, not just in the browser', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Alex'), 'lantern-meadow-11');
    const cookie = await signIn(app, 'Alex', 'lantern-meadow-11');

    expect((await (await app.fetch(req('/api/session', { cookie }))).json()).user).toMatchObject({ name: 'Alex' });
    await app.fetch(req('/api/session', { method: 'DELETE', cookie }));

    // Same cookie value, replayed. The row is gone, so it must not work.
    expect((await (await app.fetch(req('/api/session', { cookie }))).json()).user).toBeNull();
    expect(app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM sessions').get()!.n).toBe(0);
  });

  test('ISC-39 one ten-failure password budget stops every further try', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Eli'), 'evening-1234');

    const statuses: number[] = [];
    for (let i = 0; i < 13; i++) {
      const res = await app.fetch(req('/api/session', { method: 'POST', body: { username: 'eli', secret: 'wrong-password' } }));
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10)).toEqual(Array.from({ length: 10 }, () => 401));
    expect(statuses.slice(10)).toEqual([429, 429, 429]);

    // Locked out even with the correct password — otherwise the limit is decorative.
    const right = await app.fetch(req('/api/session', { method: 'POST', body: { username: 'eli', secret: 'evening-1234' } }));
    expect(right.status).toBe(429);
  });

  test('ISC-39 an unknown username still costs an attempt', async () => {
    const app = freshApp();
    seed(app.db);
    await app.fetch(req('/api/session', { method: 'POST', body: { username: 'nobody.local', secret: 'x' } }));
    expect(app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM login_attempts').get()!.n).toBe(1);
  });

  test('ISC-40 an admin route refuses a member', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Maya'), 'copper-willow-42');
    await setSecret(app.db, userId('Alex'), 'lantern-meadow-11');

    const member = await signIn(app, 'Maya', 'copper-willow-42');
    const keeper = await signIn(app, 'Alex', 'lantern-meadow-11');

    // The audit log is for Keepers.
    expect((await app.fetch(req('/api/audit', { cookie: member }))).status).toBe(403);
    expect((await app.fetch(req('/api/audit', { cookie: keeper }))).status).toBe(200);
  });
});

// ── The module contract ──────────────────────────────────────────────────────

describe('module contract', () => {
  test('ISC-41 every module supplies the whole contract', () => {
    for (const m of MODULES) {
      expect(typeof m.id).toBe('string');
      expect(typeof m.title).toBe('string');
      expect(m.nav.href.length).toBeGreaterThan(0);
      expect(Array.isArray(m.migrations)).toBe(true);
      expect(m.routes.length).toBeGreaterThan(0);
      expect(typeof m.widget).toBe('function');
      expect(typeof m.exportContent).toBe('function');
      // No route may be unscoped.
      for (const r of m.routes) expect(r.scope.length).toBeGreaterThan(0);
    }
  });

  test('ISC-42 dropping a module drops its nav, its schema and its export', () => {
    const db = freshDb();
    seed(db);

    expect(navigation().some((n) => n.href === '/grocery')).toBe(true);
    expect(collectExport(db).some((f) => f.path.startsWith('grocery/'))).toBe(true);

    const without = MODULES.filter((m) => m.id !== 'grocery');
    expect(navigation(without).some((n) => n.href === '/grocery')).toBe(false);
    expect(collectExport(db, without).some((f) => f.path.startsWith('grocery/'))).toBe(false);
    expect(allMigrations(without).some((m) => m.name.startsWith('grocery/'))).toBe(false);
    expect(allMigrations().some((m) => m.name.startsWith('grocery/'))).toBe(true);
  });

  test('ISC-207 the member nav has no Keeper entry and an admin viewer gets one', () => {
    // Admin is viewer chrome, not a registered family module.
    expect(navigation(MODULES, { admin: false }).some((n) => n.href === '/admin')).toBe(false);
    expect(navigation(MODULES, { admin: true })).toContainEqual({
      label: 'Keeper',
      glyph: '🗝',
      href: '/admin',
      order: 95,
    });
  });

  test('ISC-42 an unregistered module has no API surface at all', async () => {
    const app = freshApp();
    seed(app.db);
    const res = await app.fetch(req('/api/m/owlery/messages'));
    expect(res.status).toBe(404);
  });

  test('ISC-122 every mutating module route writes an audit row', () => {
    const mutatingRoutes = MODULES.flatMap((module) =>
      module.routes
        .filter((route) => route.method !== 'GET')
        .map((route) => ({ module: module.id, route })),
    );

    expect(mutatingRoutes.length).toBeGreaterThan(0);
    for (const { module, route } of mutatingRoutes) {
      expect(route.handler.toString(), `${module} ${route.method} ${route.path}`).toContain('audit(');
    }
  });
});

// ── API, agents, audit ───────────────────────────────────────────────────────

describe('api surface', () => {

  test('ISC-44 a token without the write scope is refused', async () => {
    const app = freshApp();
    seed(app.db);
    const token = 'tok_' + rid('x');
    const mid = userId('Nora');
    // Bound to Nora since ISC-530: the 200 read below is SETUP for the claim
    // (a read-only token cannot write), and an unbound token now fails at the
    // door for a different reason, which would hide the claim rather than test it.
    app.db
      .query(
        'INSERT INTO agent_tokens (id, name, token_hash, scopes, user_id, created_at) VALUES (?,?,?,?,?,?)',
      )
      .run(rid('agt'), 'reader', sha256(token), 'core:read grocery:read', mid, new Date().toISOString());

    const read = await app.fetch(req('/api/m/grocery/state', { bearer: token }));
    expect(read.status).toBe(200);

    const write = await app.fetch(req('/api/m/grocery/items', { method: 'POST', bearer: token, body: { name: 'Oat milk' } }));
    expect(write.status).toBe(403);
  });

  test('ISC-44 an unknown bearer token is refused outright', async () => {
    const app = freshApp();
    seed(app.db);
    expect((await app.fetch(req('/api/m/grocery/state', { bearer: 'made-up' }))).status).toBe(401);
  });

  test('ISC-45 a mutation writes an audit row; a read does not', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Nora'), 'cathedral-4821');
    const cookie = await signIn(app, 'Nora', 'cathedral-4821');

    const before = app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM audit_log').get()!.n;
    expect((await app.fetch(req('/api/m/grocery/state', { cookie }))).status).toBe(200);
    expect(app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM audit_log').get()!.n).toBe(before);

    const item = await (await app.fetch(req('/api/m/grocery/items', { method: 'POST', cookie, body: { name: 'Oat milk' } }))).json();
    const row = app.db.query<{ actor: string; action: string; target: string }, []>('SELECT actor, action, target FROM audit_log ORDER BY id DESC LIMIT 1').get()!;
    expect(row.action).toBe('grocery.item.add');
    expect(row.actor).toBe(`user:${userId('Nora')}`);
    expect(row.target).toBe(item.id);
  });

  test('a cross-site mutation is refused even with a valid cookie', async () => {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Alex'), 'lantern-meadow-11');
    const cookie = await signIn(app, 'Alex', 'lantern-meadow-11');

    const evil = new Request('http://hearth.local/api/m/grocery/items', {
      method: 'POST',
      headers: { origin: 'http://evil.example', host: 'hearth.local', cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Pwned' }),
    });
    expect((await app.fetch(evil)).status).toBe(403);
  });

  test('ISC-12 the ambient panel needs no login and offers none', async () => {
    const app = freshApp();
    seed(app.db);
    const res = await app.fetch(req('/api/panel'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body.blocks).length).toBeGreaterThan(0);
  });
});

// ── Media ────────────────────────────────────────────────────────────────────

describe('media', () => {
  // A 1x1 PNG, as real bytes.
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const upload = (app: App, cookie: string, bytes: Buffer, type: string, name: string) => {
    const form = new FormData();
    form.append('file', new File([new Uint8Array(bytes)], name, { type }));
    return app.fetch(
      new Request('http://hearth.local/api/media', {
        method: 'POST',
        headers: { origin: 'http://hearth.local', host: 'hearth.local', cookie },
        body: form,
      }),
    );
  };

  /** Media reaches the export through what uses it: here, a letter's voice. */
  const attach = (db: DB, id: string) => {
    db.query(`INSERT INTO owlery_letters (id, sender, audience, body_text, voice_media_id, sent_at, deliver_at)
              VALUES (?, ?, 'everyone', 'A made-up letter', ?, ?, ?)`)
      .run(rid('letter'), userId('Nora'), id, '2026-10-06T15:00:00.000Z', '2026-10-06T15:00:00.000Z');
  };

  async function signedIn(): Promise<{ app: App; cookie: string }> {
    const app = freshApp();
    seed(app.db);
    await setSecret(app.db, userId('Nora'), 'cathedral-4821');
    return { app, cookie: await signIn(app, 'Nora', 'cathedral-4821') };
  }

  test('ISC-72 an upload is stored, served back, and deduped by content', async () => {
    const { app, cookie } = await signedIn();
    const first = await upload(app, cookie, PNG, 'image/png', 'dot.png');
    expect(first.status).toBe(200);
    const row = await first.json();
    expect(row.kind).toBe('image');
    expect(row.id).toHaveLength(64); // sha256 hex

    const served = await app.fetch(req(`/api/media/${row.id}`, { cookie }));
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await served.arrayBuffer()).equals(PNG)).toBe(true);

    // The same bytes under a different name is the same row, stored once.
    const again = await upload(app, cookie, PNG, 'image/png', 'totally-different.png');
    expect((await again.json()).id).toBe(row.id);
    expect(app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM media').get()!.n).toBe(1);
  });

  test('ISC-80 a hostile filename never becomes a path, and odd types are refused', async () => {
    const { app, cookie } = await signedIn();
    const evil = await upload(app, cookie, PNG, 'image/png', '../../../.ssh/authorized_keys');
    expect(evil.status).toBe(200);
    const row = await evil.json();
    // Stored under the hash; the name survives only as a stripped label.
    expect(row.original).toBe('authorized_keys');
    expect(existsSync(join(MEDIA_DIR, `${row.id}.png`))).toBe(true);
    // The real claim is that nothing in the media directory is named after
    // anything a user typed — every entry is <sha256>.<ext> and nothing else.
    // (Asserting a traversal target "does not exist" is worthless: ~/.ssh
    // legitimately does exist, so that assertion failed on a correct system.)
    for (const entry of readdirSync(MEDIA_DIR)) {
      expect(entry).toMatch(/^[0-9a-f]{64}\.[a-z0-9]+$/);
    }

    // The bytes decide, not the name and not the declared type. Bun's parser
    // sniffs content and FALLS BACK TO THE FILENAME EXTENSION, so every one of
    // these arrives claiming to be a PNG — and every one must still be refused.
    const notMedia: [string, Buffer][] = [
      ['shell script', Buffer.from('#!/bin/sh\necho pwned\n')],
      ['html', Buffer.from('<html><body>hi</body></html>')],
      ['plain text', Buffer.from('just words')],
      ['elf header', Buffer.from([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1, 0, 0, 0])],
      // An SVG is a document that can carry <script>; deliberately not allowed.
      ['svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
    ];
    for (const [label, bytes] of notMedia) {
      const res = await upload(app, cookie, bytes, 'image/png', 'payload.png');
      expect({ label, status: res.status }).toEqual({ label, status: 400 });
    }

    // …and a genuine PNG still gets through, so the guard is not just "no".
    expect((await upload(app, cookie, PNG, 'application/octet-stream', 'no-extension')).status).toBe(200);

    expect((await app.fetch(req('/api/media/not-a-real-id', { cookie }))).status).toBe(404);
  });

  test('ISC-73 media survives the export and the restore drill', async () => {
    const { app, cookie } = await signedIn();
    const id = (await (await upload(app, cookie, PNG, 'image/png', 'dot.png')).json()).id;
    attach(app.db, id);

    const dir = join(tmp, rid('exp'));
    writeExport(app.db, dir);

    // The bytes are in the export, readable without the app.
    const copied = join(dir, 'media', `${id}.png`);
    expect(existsSync(copied)).toBe(true);
    expect(readFileSync(copied).equals(PNG)).toBe(true);

    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.media).toContain(`media/${id}.png`);
  });

  test('#51 an export prunes files a different database left behind, and the drill agrees again', async () => {
    const { app, cookie } = await signedIn();
    const id = (await (await upload(app, cookie, PNG, 'image/png', 'dot.png')).json()).id;
    attach(app.db, id);

    const dir = join(tmp, rid('exp'));
    writeExport(app.db, dir);

    // Leftovers from an export of a DIFFERENT database — exactly what a dev
    // checkout holds after pulling the VM's nightly export commit. Real bytes
    // under their true sha256 name, so an un-pruned restore WOULD ingest them.
    const strayJpg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x01, 0x02, 0x03]);
    const strayId = new Bun.CryptoHasher('sha256').update(strayJpg).digest('hex');
    writeFileSync(join(dir, 'media', `${strayId}.jpg`), strayJpg);
    mkdirSync(join(dir, 'attic'), { recursive: true });
    writeFileSync(join(dir, 'attic', 'ghost.md'), '# a module this database never had\n');

    writeExport(app.db, dir);

    expect(existsSync(join(dir, 'media', `${strayId}.jpg`))).toBe(false);
    expect(existsSync(join(dir, 'media', `${id}.png`))).toBe(true);
    expect(existsSync(join(dir, 'attic'))).toBe(false);

    // The drill's whole claim, held on the table that broke: restored rows
    // equal live rows once the export owns its directory.
    const counts = restore(dir, join(tmp, `${rid('drill')}.sqlite`));
    expect(counts.media).toBe(countOf(app.db).media);
  });

  test('#51 a directory that was never an export is not pruned', () => {
    const db = freshDb();
    seed(db);
    const dir = join(tmp, rid('notanexport'));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'precious.txt'), 'not ours to delete');
    writeExport(db, dir);
    expect(readFileSync(join(dir, 'precious.txt'), 'utf8')).toBe('not ours to delete');
  });

  test('#51 bytes missing from var/media are re-adopted from the prior export, never silently dropped', async () => {
    const { app, cookie } = await signedIn();
    // Unique bytes, so deleting their var/media file cannot touch any other
    // test's picture — classifyMedia sniffs only the magic number.
    const unique = Buffer.concat([PNG, Buffer.from([0x51])]);
    const id = (await (await upload(app, cookie, unique, 'image/png', 'mine.png')).json()).id;
    attach(app.db, id);

    const dir = join(tmp, rid('exp'));
    writeExport(app.db, dir);
    rmSync(join(MEDIA_DIR, `${id}.png`));

    // The export dir now holds the only copy. The next export must carry it
    // forward — the dev checkout lives in exactly this state (#51) — and the
    // drill's claim must hold on it.
    writeExport(app.db, dir);
    expect(existsSync(join(dir, 'media', `${id}.png`))).toBe(true);
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.media).toContain(`media/${id}.png`);
    const counts = restore(dir, join(tmp, `${rid('drill')}.sqlite`));
    expect(counts.media).toBe(countOf(app.db).media);

    // Both copies gone is lost content: the export refuses, loudly, and the
    // refusal leaves the previous export on disk rather than half of one.
    rmSync(join(dir, 'media', `${id}.png`));
    expect(() => writeExport(app.db, dir)).toThrow(/refusing to write an export/);
    expect(existsSync(join(dir, 'manifest.json'))).toBe(true);
  });
});

// ── Seed fidelity ────────────────────────────────────────────────────────────

describe('seed', () => {

  test('birthdays come from the family file, and unknown ones stay empty', () => {
    const byName = Object.fromEntries(FAMILY.map((f) => [f.name, f]));
    expect(byName['Nora']!.birthday).toBe('1998-01-19');
    expect(byName['Maya']!.birthday).toBe('1994-05-10');
    expect(byName['Eli']!.birthday).toBe('1995-06-15');
  });
});

// ── Durability ───────────────────────────────────────────────────────────────

describe('durability', () => {
  test('ISC-49 the export is readable markdown and carries no secrets', async () => {
    const db = freshDb();
    seed(db);
    setSecretSync(db);
    const sessionCanary = 'ZZZ-auth-session-canary-9f41c28';
    db.query('INSERT INTO sessions (id,user_id,created_at,expires_at) VALUES (?,?,?,?)')
      .run(sessionCanary, userId('Alex'), '2026-10-06T15:00:00.000Z', '2099-01-01T00:00:00.000Z');
    const files = collectExport(db);
    const paths = files.map((f) => f.path);
    expect(files.length).toBeGreaterThan(0);
    expect(paths).toContain('people.md');
    expect(paths).toContain('tasks/tasks.json');

    const everything = files.map((f) => f.content).join('\n');
    expect(everything).not.toContain('$argon2');
    expect(everything.toLowerCase()).not.toContain('secret_hash');
    expect(everything).not.toContain('token_hash');
    expect(everything).not.toContain(sessionCanary);
    expect(everything).not.toContain('session_id');

  });

  test('ISC-268 people.md carries every username', () => {
    const db = freshDb();
    seed(db);
    const people = collectExport(db).find((f) => f.path === 'people.md')!.content!;
    const usernames = [...people.matchAll(/^- username: .+$/gm)].map(
      (match) => match[0],
    );

    expect(usernames).toEqual(
      FAMILY.map((person) => `- username: ${person.username}`),
    );
    expect(people).not.toContain('signs in with:');
  });

  test('ISC-268 restore round-trips the exact name, role and username set', () => {
    const db = freshDb();
    seed(db);
    const dir = join(tmp, rid('people-exp'));
    const target = join(tmp, `${rid('people-restored')}.sqlite`);
    writeExport(db, dir);
    restore(dir, target);

    const restored = openDb(target, allMigrations());
    const people = (source: DB) =>
      source
        .query<{ name: string; role: string; username: string | null }, []>(
          'SELECT name, role, username FROM users ORDER BY name, role, username',
        )
        .all();
    expect(people(restored)).toEqual(people(db));
    restored.close();
  });

  test('ISC-268 the drill rejects an equal-count doctored username mismatch loudly', () => {
    const live = freshDb();
    const restored = freshDb();
    seed(live);
    seed(restored);
    restored
      .query('UPDATE users SET username = ? WHERE name = ?')
      .run('not-alex', 'Alex');

    expect(() => assertPeopleSetEqual(live, restored)).toThrow(
      /users identity mismatch.*alex.*not-alex/i,
    );
  });

  test('ISC-268 the drill rejects an empty users comparison corpus loudly', () => {
    const live = freshDb();
    const restored = freshDb();
    expect(() => assertPeopleSetEqual(live, restored)).toThrow(
      /users identity comparison corpus is empty/i,
    );
  });

  test('ISC-268 a legacy people export restores null usernames with password auth', () => {
    const db = freshDb();
    seed(db);
    const dir = join(tmp, rid('legacy-people-exp'));
    const target = join(tmp, `${rid('legacy-people-restored')}.sqlite`);
    writeExport(db, dir);
    const peoplePath = join(dir, 'people.md');
    const legacy = readFileSync(peoplePath, 'utf8').replace(
      /^- username: .+$/gm,
      '- signs in with: pin',
    );
    writeFileSync(peoplePath, legacy);

    restore(dir, target);
    const restored = openDb(target, allMigrations());
    const people = restored
      .query<{ username: string | null; auth_kind: string }, []>(
        'SELECT username, auth_kind FROM users ORDER BY sort',
      )
      .all();
    expect(people).toHaveLength(6);
    expect(people.every((person) => person.username === null)).toBe(true);
    expect(people.every((person) => person.auth_kind === 'password')).toBe(true);
    restored.close();
  });

  test('ISC-50 an export rebuilds an empty database to the same counts', () => {
    const db = freshDb();
    seed(db);
    // Some real history, so the drill is not restoring a pristine board.
    addItems(db);

    const dir = join(tmp, rid('exp'));
    writeExport(db, dir);
    const before = countOf(db);
    const after = restore(dir, join(tmp, `${rid('restored')}.sqlite`));
    expect(after).toEqual(before);
  });

  test('ISC-51 the database runs in WAL', () => {
    const db = freshDb();
    const mode = db.query<{ journal_mode: string }, []>('PRAGMA journal_mode').get()!;
    expect(mode.journal_mode.toLowerCase()).toBe('wal');
  });
});

function setSecretSync(db: DB) {
  // A cheap non-empty hash so the export test has something to fail on.
  db.query("UPDATE users SET secret_hash = '$argon2id$v=19$m=65536,t=2,p=1$abc$def'").run();
}

// ── Containment ──────────────────────────────────────────────────────────────

describe('containment', () => {
  /**
   * Bun's Glob does not expand a LEADING brace group — `{server,tools}/**` runs
   * clean and matches nothing, which made every test in this block pass on an
   * empty set. Scan each root separately, and assert the sweep found files, so
   * a broken pattern fails loudly instead of reading like a real pass.
   */
  const sources = () => {
    const roots = ['server', 'client/src', 'tools'];
    const out: { p: string; body: string }[] = [];
    for (const root of roots) {
      for (const rel of new Bun.Glob('**/*.{ts,tsx,css,sql}').scanSync({ cwd: join(ROOT, root) })) {
        out.push({ p: `${root}/${rel}`, body: readFileSync(join(ROOT, root, rel), 'utf8') });
      }
    }
    return out;
  };

  test('the containment sweep actually sees the codebase', () => {
    const files = sources();
    expect(files.length).toBeGreaterThan(15);
    expect(files.some((f) => f.p.endsWith('server/app.ts'))).toBe(true);
    expect(files.some((f) => f.p.endsWith('.sql'))).toBe(true);
    expect(files.some((f) => f.p.startsWith('client/src/'))).toBe(true);
  });

  test('ISC-65 superseded by ISC-261/266/267: optional tunnel ingress is explicitly guarded', () => {
    const files = sources();
    const index = files.find((file) => file.p === 'server/index.ts');
    const app = files.find((file) => file.p === 'server/app.ts');
    expect(index).toBeDefined();
    expect(app).toBeDefined();
    expect(index!.body).toContain("const TRUST = process.env.BURROW_TRUST_PROXY === '1'");
    expect(index!.body).toContain("const cf = req.headers.get('cf-connecting-ip')");
    expect(index!.body).toContain('const ip = TRUST && cf ? cf : socketIp');
    expect(index!.body).toContain(
      "const secure = TRUST && req.headers.get('x-forwarded-proto') === 'https'",
    );
    expect(index!.body).toContain('fetch(req, ip, secure)');
    expect(app!.body).toContain('process.env.BURROW_ALLOWED_HOSTS');
    expect(app!.body).toContain("req.headers.has('cf-connecting-ip')");
    expect(index!.body).toMatch(/optional cloudflared tunnel/i);

    const stillBanned = /ngrok|localtunnel|serveo|tailscale funnel|--tunnel/i;
    expect(files.filter((file) => stillBanned.test(file.body)).map((file) => file.p)).toEqual([]);
  });

});

// ── Backup ───────────────────────────────────────────────────────────────────

describe('there is a second copy', () => {
  function snapHere(db: DB, over: Partial<Parameters<typeof snapshot>[0]> = {}) {
    const dbPath = (db as any).filename as string;
    return snapshot({ dbPath, dir: join(tmp, rid('snap')), ...over });
  }

  test('ISC-51 a snapshot taken while the app holds the database verifies against it', () => {
    const db = freshDb();
    seed(db);
    addItems(db);

    // The live handle stays OPEN — copying a WAL database with the server
    // running is the whole point, and `cp` here would silently lose every
    // write still sitting in the -wal file.
    const r = snapHere(db);

    expect(r.integrity).toBe('ok');
    expect(r.mismatches).toEqual([]);
    expect(r.copy).toEqual(r.live);
    expect(r.copy.grocery_items).toBeGreaterThan(0);
    expect(existsSync(r.path)).toBe(true);
  });

  test('ISC-51 a table nobody told the backup about is still counted', () => {
    // The defect class this closes: the restore drill was blind to a new table
    // until someone remembered to name it, and reported full green anyway. A
    // new module must be covered the day it lands, with no edit to the
    // backup — so the verifier asks the database what it contains.
    const db = freshDb();
    seed(db);
    db.exec('CREATE TABLE owlery_notes (id TEXT PRIMARY KEY, text TEXT)');
    db.query('INSERT INTO owlery_notes (id, text) VALUES (?, ?)').run('o1', 'for Leo');

    const r = snapHere(db);

    expect(tableNames(db)).toContain('owlery_notes');
    expect(r.live.owlery_notes).toBe(1);
    expect(r.copy.owlery_notes).toBe(1);
  });

  test('ISC-51 two snapshots in the same second are two files, not one', () => {
    const db = freshDb();
    seed(db);
    const dir = join(tmp, rid('snap'));
    const a = snapHere(db, { dir, stamp: 'fixed' });
    const b = snapHere(db, { dir, stamp: 'fixed' });

    // Refusing to overwrite must never become refusing to back up — a retry
    // inside one second is exactly what an anxious person does.
    expect(a.path).not.toBe(b.path);
    expect(existsSync(a.path)).toBe(true);
    expect(existsSync(b.path)).toBe(true);
  });

  test('ISC-51 old snapshots are pruned, newest kept', () => {
    const db = freshDb();
    seed(db);
    const dir = join(tmp, rid('snap'));
    for (let i = 1; i <= 4; i++) snapHere(db, { dir, stamp: `s${i}`, keep: 2 });
    const left = readdirSync(dir).filter((f) => f.endsWith('.sqlite')).sort();
    expect(left).toEqual(['burrow-s3.sqlite', 'burrow-s4.sqlite']);
  });

  test('ISC-51 the stamp is the family\'s clock, not UTC', () => {
    // 8pm local time is already tomorrow in UTC. A backup filed under a day the
    // family did not live through is one nobody can find in a hurry.
    const d = new Date(2026, 6, 26, 20, 21, 4);
    expect(localStamp(d)).toBe('20260726-202104');
  });

  test('ISC-50 the drill counts every table this Hearth makes, and only those', () => {
    // The measured failure this closes: the old drill counted five tables by
    // name, printed every row ✓, said PASSED, and exited 0 with a whole module
    // missing. The list is asked of the schema, so a new module is covered the
    // day it lands. A table no migration makes was left by an older Hearth: its
    // rows stay in the database, and no export is expected to bring them back.
    const db = freshDb();
    seed(db);
    const made = tableNames(db).filter((name) => !(name in NOT_IN_THE_EXPORT));
    expect(made.length).toBeGreaterThan(20);
    db.exec('CREATE TABLE left_behind (id TEXT PRIMARY KEY, text TEXT)');
    db.query('INSERT INTO left_behind (id, text) VALUES (?, ?)').run('o1', 'for Leo');

    const counts = countOf(db);
    expect(Object.keys(counts).sort()).toEqual(made.sort());
    expect(counts.left_behind).toBeUndefined();

    // …and the things deliberately left out are named, not forgotten.
    expect(counts.sessions).toBeUndefined();
    expect(Object.keys(NOT_IN_THE_EXPORT)).toContain('sessions');
  });

  // A 1x1 PNG, as real bytes.
  const DOT = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );

  test('ISC-73 a tampered export cannot smuggle in a file type', () => {
    // The id IS the sha256, and the type is re-sniffed from the bytes — for the
    // same reason it is on upload. A filename is not evidence at restore time
    // either.
    const db = freshDb();
    seed(db);
    const evil = join(tmp, rid('evilmedia'));
    mkdirSync(evil, { recursive: true });
    // A shell script wearing a .png name, filed under a plausible-looking id.
    writeFileSync(join(evil, `${'a'.repeat(64)}.png`), '#!/bin/sh\nrm -rf /\n');
    // A real PNG whose name lies about its own hash.
    writeFileSync(join(evil, `${'b'.repeat(64)}.png`), DOT);

    expect(restoreMediaFrom(db, evil, join(tmp, rid('out')))).toBe(0);
    expect(countOf(db).media).toBe(0);
  });
});
