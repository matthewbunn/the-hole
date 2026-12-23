import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { guestNameSites, guestSites, selectsUserName } from './guests-sweep.ts';
import * as sweep from './guests-sweep.ts';

/**
 * ISC-29 (Phase 48): every name a viewer receives goes through the
 * one name seam, `maskGuest` in server/lib/guests.ts, which hides guests and
 * gives a member her words for her Keepers. A users query whose select list hands
 * out a display name must therefore say one of:
 *   - filtered by helper: its names pass through maskGuest / nameFor / namePeople;
 *   - returns no other person's name: only the viewer's own name leaves it;
 *   - Keeper-only route: only a Keeper (or a Keeper's agent) receives it;
 *   - export/restore/migration: durable content, which keeps real names.
 * "already filters guests" says nothing about whose name it is, so it is not
 * enough for a name.
 */
const NAME_DISPOSITIONS = ['filtered by helper', "returns no other person's name", 'Keeper-only route', 'export/restore/migration'];

test('ISC-29: every users query that hands out a name goes through the one name seam', () => {
  const paths = [...new Bun.Glob('server/**/*.ts').scanSync('.')];
  expect(paths.length).toBeGreaterThan(0);
  const sites = paths.flatMap((path) => guestNameSites(path, readFileSync(path)));
  const named = sites.filter((site) => site.selectsName);
  // Audit the audit: a sweep that finds no names has looked at nothing.
  expect(named.length).toBeGreaterThanOrEqual(45);
  expect(named.filter((site) => site.reason?.startsWith('filtered by helper')).length).toBeGreaterThanOrEqual(12);
  const bypasses = named.filter((site) => !NAME_DISPOSITIONS.some((label) => site.reason?.startsWith(`${label}: `)));
  expect(bypasses.map((site) => `${site.path}:${site.line} ${site.reason}`)).toEqual([]);
});

test('ISC-29: the name detector reads only the owning select list', () => {
  const at = (sql: string, hit = /(?:FROM|JOIN)\s+users/i) => {
    const match = sql.match(hit)!;
    return selectsUserName(sql, match.index!, match[0].length);
  };
  expect(at('SELECT id, name, glyph FROM users WHERE role <> "guest"')).toBe(true);
  expect(at('SELECT * FROM users WHERE id = ?')).toBe(true);
  expect(at('SELECT v.*, u.name AS owner_name FROM videos v JOIN users u ON u.id = v.owner_id')).toBe(true);
  expect(at('SELECT u.* FROM notes n JOIN users u ON u.id = n.author')).toBe(true);
  expect(at('SELECT COALESCE(u.name, "x") AS who FROM notes n JOIN users u ON u.id = n.author')).toBe(true);
  expect(at('SELECT u.id, u.name, EXISTS (SELECT 1 FROM deck_members dm WHERE dm.user_id = u.id) AS m FROM users u')).toBe(true);
  // Names in ORDER BY, WHERE, another table's alias, or COUNT(*) are not handed out.
  expect(at('SELECT id, slug FROM users WHERE role <> "guest" ORDER BY sort, name')).toBe(false);
  expect(at('SELECT COUNT(*) AS n FROM users WHERE role = "admin"')).toBe(false);
  expect(at('SELECT d.name AS deck, u.username AS person FROM decks d JOIN users u ON u.id = d.owner')).toBe(false);
  expect(at('SELECT n.id FROM notes n WHERE EXISTS (SELECT 1 FROM users u WHERE u.id = n.author)')).toBe(false);
  expect(at('SELECT o.name FROM owlery_owls o JOIN users u ON u.id = o.user_id')).toBe(false);
});

const bytes = (s: string) => new TextEncoder().encode(s);
test('ISC-6: every server users query has an explicit guest disposition', () => {
  const paths = [...new Bun.Glob('server/**/*.ts').scanSync('.')];
  expect(paths.length).toBeGreaterThan(0);
  const sites = paths.flatMap((path) => guestSites(path, readFileSync(path)));
  expect(sites.length).toBeGreaterThanOrEqual(60);
  expect(sites.filter((site) => !site.reason)).toEqual([]);
});

test('ISC-6: split query anchors accept only the documented three-line comment window', () => {
  const sql = ['`SELECT n.id', ...Array(9).fill('  , n.name'), 'FROM notes n JOIN users u ON u.id = n.author`'].join('\n');
  const split = `const rows = db\n  .query(\n${sql}\n).all();`;
  const check = (source: string) => guestSites('server/modules/fixture.ts', bytes(source))[0]!.reason;
  const reason = "returns no other person's name: identity lookup";
  expect(check(`// guests: ${reason}\n${split}`)).toBe(reason);
  expect(check(split)).toBeNull();
  expect(check(`// guests: ${reason}\n\n\n\n${split}`)).toBeNull();
  expect(check(`// guests: ${reason}\nconst rows = db.query<{ id: string }, []>(\n${sql}\n).all();`)).toBe(reason);
  expect(check(`const rows = db.query(\`\n// guests: ${reason}\nSELECT id FROM users\`);`)).toBe(reason);
  expect(check(`const rows = db\n// guests: ${reason}\n.query(\n${sql}\n).all();`)).toBe(reason);
  expect(check(`// guests: ${reason}\nconst SQL = ${sql};`)).toBe(reason);
  expect(check(`// guests: ${reason}\n\n\n${split}`)).toBe(reason);
});

test('ISC-62: every users spelling is detected exactly once, without prefix or array false positives', () => {
  for (const sql of [
    'select u.name from users u',
    'FROM notes n Join Users u ON u.id = n.author',
    'FROM notes n JOIN\n  users u ON u.id = n.author',
    'FROM notes n JOIN\tusers u ON u.id = n.author',
    'FROM notes n JOIN  users u ON u.id = n.author',
    'FROM notes n, users u WHERE u.id = n.author',
    'FROM notes n JOIN "users" u ON u.id = n.author',
  ]) {
    const sites = guestSites('server/modules/fixture.ts', bytes(`db.query(\`${sql}\`);`));
    expect(sites, sql).toHaveLength(1);
    expect(sites[0]!.reason, sql).toBeNull();
  }
  for (const source of [
    'db.query("SELECT * FROM notes JOIN user_grants g");',
    'db.query("SELECT * FROM users_archive");',
    'const people = [a, users];',
  ]) expect(guestSites('server/modules/fixture.ts', bytes(source))).toEqual([]);
});

test('ISC-62: a guest comment belongs only to its own statement and query anchor', () => {
  const comment = "// guests: returns no other person's name: identity lookup";
  const hit = 'const SQL = `SELECT u.name FROM users u`;';
  for (const source of [
    `${comment}\nconst a = db.query('SELECT id FROM notes').all();\n${hit}`,
    `${comment}\nconst x = compute();\n${hit}`,
    `${comment}\nconst a = db.prepare('SELECT id FROM notes');\n${hit}`,
    `${comment}\nconst a = db.run('SELECT id FROM notes');\n${hit}`,
    `${comment}\nconst a = db.query('SELECT id FROM notes'), b = db.query('SELECT name FROM users');`,
    `${comment}\nif (db.query('SELECT id FROM notes')) { db.query('SELECT name FROM users'); }`,
    `${comment}\nfor (const n of db.query('SELECT id FROM notes').all()) { db.query('SELECT name FROM users'); }`,
    `${comment}\nif (db.query(\`SELECT id\nFROM users\`)) {\n  db.query('SELECT id FROM notes');\n}`,
    `${comment}\nfor (const n of db.query(\`SELECT id\nFROM users\`).all()) {\n  db.query('SELECT id FROM notes');\n}`,
  ]) {
    const sites = guestSites('server/modules/fixture.ts', bytes(source));
    expect(sites).toHaveLength(1);
    // The final two hits own the header, so a later body query cannot steal the anchor.
    expect(sites[0]!.reason).toBe(source.includes('SELECT id\nFROM users') ? comment.slice(11) : null);
  }
});

test('ISC-62: only the five exact disposition labels with explanatory text are accepted', () => {
  for (const label of ['filtered by helper', 'already filters guests', "returns no other person's name", 'Keeper-only route', 'export/restore/migration']) {
    expect(guestSites('server/new.ts', bytes(`// guests: ${label}: fixture explanation\ndb.query('SELECT name FROM users');`))[0]!.reason)
      .toBe(`${label}: fixture explanation`);
  }
  for (const reason of ['safe', 'too far', "returns no other person's name", 'Keeper-only route when targeting another person: x', 'filtered by helper: ', 'export/restore/migration:']) {
    expect(guestSites('server/new.ts', bytes(`// guests: ${reason}\ndb.query('SELECT name FROM users');`))[0]!.reason).toBeNull();
  }
});

test('ISC-6: scan includes users queries after NUL bytes', () => {
  expect(guestSites('server/new.ts', bytes('\0\nconst row = db.query("SELECT * FROM users");'))).toEqual([
    { path: 'server/new.ts', line: 2, text: 'const row = db.query("SELECT * FROM users");', reason: null },
  ]);
});
