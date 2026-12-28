import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DB } from '../../../db.ts';
import { namePeople } from '../../../lib/guests.ts';
import { badRequest, forbidden, HttpError, notFound } from '../../../lib/http.ts';
import { assertWellFormedJson } from '../../../lib/text.ts';
import type { Ctx } from '../../../module.ts';

type Fields = Record<string, unknown>;
export type Person = { id: string; username: string; name: string; glyph: string; birthday: string | null };
export type TogetherContext = {
  db: DB;
  people: Person[];
  me: Person | null;
  now: number;
  wall: boolean;
  config: Fields;
  load<T>(fallback: T): T;
  save(data: unknown): void;
};
export type Pair = Omit<TogetherContext, 'load' | 'save'>;
export const MAX_STATE_BYTES = 16 * 1024 * 1024;

export function object(v: unknown): v is Fields {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Fail closed on a missing, malformed or ambiguous private roster. */
export function pair(db: DB, wall = false): Pair | null {
  let config: unknown;
  try {
    const file = process.env.BURROW_TOGETHER_CONFIG ?? join(import.meta.dir, '../../../../data/together.local.json');
    config = JSON.parse(readFileSync(file, 'utf8'));
  } catch { return null; }
  if (!object(config) || (wall && config.wall !== true)) return null;
  const names = config.people;
  if (!Array.isArray(names) || names.length !== 2 || names.some(n => typeof n !== 'string' || !n)) return null;
  // guests: filtered by helper: the two Keepers only, by SQL role; the wall and the pair read them through namePeople
  const roster = db
    .query<Person, [string, string]>(`SELECT id, username, name, glyph, birthday FROM users
      WHERE role = 'admin' AND disabled_at IS NULL AND username IN (?, ?) ORDER BY username`)
    .all(names[0], names[1]);
  const people = namePeople(db, roster, '');
  if (people.length !== 2) return null;
  return { db, people, me: null, wall, now: Date.now(), config };
}

export function portal(ctx: Ctx): Pair {
  const actor = ctx.actor;
  if (actor.kind !== 'user' || actor.via || actor.user.role !== 'admin') throw forbidden();
  const scope = pair(ctx.db);
  if (!scope) throw notFound();
  const me = scope.people.find(p => p.id === actor.user.id);
  if (!me) throw forbidden();
  return { ...scope, me };
}

const mailbox = new WeakMap<DB, { key: string; revision: number; data: unknown }>();

/** One synchronous snapshot per feature. An awaited operation cannot overwrite a newer save. */
export function section(pair: Pair, name: string): TogetherContext {
  const { db, people } = pair;
  const keys: [string, string, string] = [people[0].id, people[1].id, name];
  const where = 'WHERE first_id=? AND second_id=? AND section=?';
  const config = pair.config[name];
  const key = JSON.stringify(keys);
  let revision: number | undefined;
  return {
    ...pair, config: object(config) ? config : {},
    load<T>(fallback: T): T {
      const cached = name === 'notes' ? mailbox.get(db) : null;
      if (cached?.key === key && db.query<{revision: number}, typeof keys>(
        'SELECT revision FROM map_together ' + where).get(...keys)?.revision === cached.revision) {
        revision = cached.revision;
        return structuredClone(cached.data) as T;
      }
      const row = db.query<{value: string; revision: number}, typeof keys>(
        'SELECT value, revision FROM map_together ' + where).get(...keys);
      revision = row?.revision ?? 0;
      if (!row) return fallback;
      const data = JSON.parse(row.value);
      if (name === 'notes') {
        mailbox.set(db, { key, revision, data });
        return structuredClone(data);
      }
      return data;
    },
    save(data) {
      if (pair.wall) throw forbidden();
      if (revision === undefined) throw new Error('Read Together data before saving');
      assertWellFormedJson(data);
      const value = JSON.stringify(data);
      if (Buffer.byteLength(value) > MAX_STATE_BYTES) throw badRequest('This collection is full. Remove an older entry first.');
      const result = revision === 0
        ? db.query('INSERT INTO map_together VALUES (?, ?, ?, 1, ?) ON CONFLICT DO NOTHING').run(...keys, value)
        : db.query('UPDATE map_together SET value=?, revision=revision+1 ' + where + ' AND revision=?').run(value, ...keys, revision);
      if (!result.changes) throw new HttpError(409, 'This changed on another device. Refresh and try again.');
      revision++;
      if (name === 'notes') mailbox.delete(db);
    },
  };
}
