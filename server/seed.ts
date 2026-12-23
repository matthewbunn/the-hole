import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { openDb, defaultDbPath, type DB } from './db.ts';
import { allMigrations } from './modules/index.ts';
import { did, now, slugify } from './lib/ids.ts';
import { setSecret } from './auth.ts';
import { seedTasks } from './modules/tasks/seed.ts';

function repoRoot(): string {
  return resolve(import.meta.dir, '..');
}

export type RawFamilyRole = 'admin' | 'member' | 'guest';

export function normalizeFamilyRole(role: unknown): 'admin' | 'member' | 'guest' {
  // Family files written for an older Hearth may still say 'parent'.
  if (role === 'admin' || role === 'parent') return 'admin';
  return role === 'guest' ? 'guest' : 'member';
}

export function resolveFamilyConfigPath(): string {
  const envPath = process.env.BURROW_FAMILY_CONFIG?.trim();
  if (envPath && existsSync(envPath)) return envPath;
  const dbLocalPath = join(
    dirname(process.env.BURROW_DB || join(import.meta.dir, '../var/burrow.sqlite')),
    'family.local.json',
  );
  if (existsSync(dbLocalPath)) return dbLocalPath;
  const dataLocalPath = join(import.meta.dir, '../data/family.local.json');
  if (existsSync(dataLocalPath)) return dataLocalPath;
  return join(import.meta.dir, '../data/family.json');
}

export function familyConfigPath(): string {
  return resolveFamilyConfigPath();
}

export type SeedUser = {
  name: string;
  username: string;
  role: 'admin' | 'member' | 'guest';
  auth: 'password';
  glyph: string;
  birthday: string | null;
  blurb: string;
  sort: number;
  pin?: string;
};

export type FamilyConfig = {
  houseName: string;
  dailyTitle: string;
  members: SeedUser[];
  zones: [string, string[]][];
  habits: [string, number][];
};

export type HouseBranding = {
  houseName: string;
  dailyTitle: string;
};

export function readFamilyConfig(configPath = resolveFamilyConfigPath()): FamilyConfig {
  const raw = JSON.parse(readFileSync(configPath, 'utf8')) as Partial<FamilyConfig> & {
    members?: (Partial<SeedUser> & { role?: RawFamilyRole })[];
  };
  return {
    houseName: typeof raw.houseName === 'string' && raw.houseName.trim() ? raw.houseName.trim() : 'The Hearth',
    dailyTitle: typeof raw.dailyTitle === 'string' && raw.dailyTitle.trim() ? raw.dailyTitle.trim() : 'The Daily Hearth',
    members: (raw.members ?? []).map((m, idx) => {
      return {
        name: String(m.name ?? ''),
        username: String(m.username ?? ''),
        role: normalizeFamilyRole(m.role),
        auth: 'password' as const,
        glyph: typeof m.glyph === 'string' && m.glyph.trim() ? m.glyph : '🙂',
        birthday: m.birthday ?? null,
        blurb: typeof m.blurb === 'string' ? m.blurb : '',
        sort: typeof m.sort === 'number' ? m.sort : (idx + 1) * 10,
        ...(m.pin ? { pin: m.pin } : {}),
      };
    }),
    zones: raw.zones ?? [],
    habits: raw.habits ?? [],
  };
}

export function readBranding(configPath?: string): HouseBranding {
  const cfg = readFamilyConfig(configPath);
  return {
    houseName: process.env.BURROW_HOUSE_NAME?.trim() || cfg.houseName,
    dailyTitle: process.env.BURROW_DAILY_TITLE?.trim() || cfg.dailyTitle,
  };
}

export function initialCredentialsPath(dbPath = defaultDbPath()): string {
  return join(dirname(dbPath), 'initial-credentials.txt');
}

export const FAMILY: SeedUser[] = readFamilyConfig().members;

export function userId(name: string): string {
  return did('user', slugify(name));
}

/**
 * Bootstrap people once. Existing rows now belong to the Keeper's Desk: edits
 * to FAMILY deliberately no longer propagate into a database after creation.
 */
export function seedUsers(db: DB): void {
  const members = readFamilyConfig().members;
  for (const u of members) {
    db.query(
      `INSERT INTO users (id, slug, username, name, role, auth_kind, secret_hash, glyph, birthday, blurb, sort, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`,
    ).run(
      userId(u.name),
      slugify(u.name),
      u.username,
      u.name,
      normalizeFamilyRole(u.role),
      u.auth,
      u.glyph,
      u.birthday,
      u.blurb,
      u.sort,
      now(),
    );
  }
  seedTasks(db);
}

// Whole descriptions, notes, needs and answers intentionally trim outer whitespace;
// every inner line (including blank lines) survives unchanged. Escape before framing,
// and unescape only after parsing metadata in files that explicitly carry esc:1.
export function escapeExportText(text: string): string {
  return text.trim().replace(/^\\*(#|— asked by |\*\*Answered |<!--)/gm, '\\$&');
}

export function unescapeExportText(text: string): string {
  return text.replace(/^\\+(#|— asked by |\*\*Answered |<!--)/gm, (line) => line.slice(1));
}

export function readExportText(escaped: boolean, text: string): string {
  return escaped ? unescapeExportText(text) : text;
}

/** Parse the `## Heading` / body shape the export writes. */
export function parseSections(markdown: string, allowEmptyHeading = false): { heading: string; body: string }[] {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const nl = part.indexOf('\n');
      return { heading: part.slice(0, nl).trim(), body: part.slice(nl).trim() };
    })
    .filter((s) => (s.heading || allowEmptyHeading) && s.body);
}

export function seed(db: DB): void {
  seedUsers(db);
}

// ── first-run credentials ────────────────────────────────────────────────────

export const PASSPHRASE_WORDS = [
  'ember',
  'kestrel',
  'lantern',
  'harbour',
  'thistle',
  'meadow',
  'copper',
  'willow',
  'badger',
  'hearth',
  'orchard',
  'acorn',
  'bramble',
  'cinder',
  'clover',
  'compass',
  'falcon',
  'fern',
  'flint',
  'garnet',
  'granite',
  'hazel',
  'juniper',
  'linden',
  'maple',
  'marigold',
  'pebble',
  'poppy',
  'quartz',
  'river',
  'sparrow',
  'timber',
] as const;

export const passphrase = (): string => {
  const rand = crypto.getRandomValues(new Uint32Array(5));
  const pick = (n: number) => PASSPHRASE_WORDS[n % PASSPHRASE_WORDS.length]!;
  const digits = (rand[4]! % 9000) + 1000;
  return `${pick(rand[0]!)}-${pick(rand[1]!)}-${pick(rand[2]!)}-${pick(rand[3]!)}-${digits}`;
};

/**
 * Give every account a secret, once.
 *
 * Nothing is hardcoded and nothing secret reaches the repository: the values are
 * generated here, hashed with argon2id into the database, and written in clear
 * to a gitignored mode-600 file so the operator can deliver the passwords — then
 * delete it. Accounts that already have a secret are left alone.
 */
export async function issueSecrets(db: DB): Promise<string[]> {
  const members = readFamilyConfig().members;
  const lines: string[] = [];
  for (const u of members) {
    const id = userId(u.name);
    const row = db
      .query<{ secret_hash: string | null }, [string]>('SELECT secret_hash FROM users WHERE id = ?')
      .get(id);
    if (row?.secret_hash) continue;
    const secret = passphrase();
    await setSecret(db, id, secret);
    lines.push(`${u.username.padEnd(16)} ${secret}`);
  }
  return lines;
}

if (import.meta.main) {
  const dbPath = defaultDbPath();
  const db = openDb(dbPath, allMigrations());

  const setSecretFlag = process.argv.indexOf('--set-secret');
  if (setSecretFlag !== -1) {
    const slug = process.argv[setSecretFlag + 1];
    const value = process.argv[setSecretFlag + 2];
    if (!slug || !value) {
      console.error('usage: bun server/seed.ts --set-secret <name> <secret>');
      process.exit(1);
    }
    const row = db
      .query<{ id: string; name: string }, [string]>('SELECT id, name FROM users WHERE slug = ?')
      .get(slugify(slug));
    if (!row) {
      console.error(`nobody named "${slug}" lives here`);
      process.exit(1);
    }
    await setSecret(db, row.id, value);
    console.log(`Set a new secret for ${row.name}.`);
    process.exit(0);
  }

  const members = readFamilyConfig().members;
  seed(db);
  const issued = await issueSecrets(db);

  console.log(`Seeded ${members.length} people.`);

  if (issued.length) {
    const credentialsPath = initialCredentialsPath(dbPath);
    const body =
      `The Hearth — first-run sign-ins, generated ${now()}\n\n` +
      `Deliver these passwords securely, then delete this file. They are hashed in the database;\n` +
      `this is the only plain copy. Change any of them with:\n` +
      `  bun server/seed.ts --set-secret <name> <secret>\n\n` +
      issued.join('\n') +
      '\n';
    mkdirSync(dirname(credentialsPath), { recursive: true });
    writeFileSync(credentialsPath, body, { mode: 0o600 });
    console.log(
      `\nIssued ${issued.length} sign-ins → ${credentialsPath} (mode 600, gitignored)\n`,
    );
  } else {
    console.log('\nEveryone already has a sign-in; left untouched.');
  }
}
