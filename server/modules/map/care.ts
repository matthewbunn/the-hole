/**
 * Pet care on the wall: one tap says "Casper was fed" or "Casper was walked".
 *
 * The pets and what they need come from a small JSON file, so a new pet or a
 * new item (meds, say) is one line, no code:
 *
 *   data/pets.local.json  (or the path in BURROW_PETS_CONFIG)
 *   { "pets": [ { "name": "Casper", "icon": "🐶",
 *       "care": [ { "id": "fed",  "label": "Fed",  "icon": "🍖", "every_hours": 12 },
 *                 { "id": "walk", "label": "Walk", "icon": "🦮", "every_hours": 6 } ] } ] }
 *
 * With no file, the lane says nothing: the wall keeps its verse card.
 *
 * Each tap is one row in `map_pet_care`. An item is "done" until `every_hours`
 * after its last tap, then "due". A tap made at the wall can be taken back for
 * ten minutes (a mis-tap), from the wall or a phone.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import { exactKeys, fileText, jsonArray, validIso } from '../../lib/restore.ts';
import type { ExportFile, PanelApiCtx } from '../../module.ts';

/** The lane switch (server/lib/lane-seams.ts). */
export const READY: boolean = true;

export const CARE_EXPORT_PATH = 'map/pet-care.json';
export const UNDO_MS = 10 * 60_000;
const DEFAULT_EVERY_HOURS = 24;

export type CareItemConfig = { id: string; label: string; icon: string | null; every_hours: number };
export type PetConfig = { id: string; name: string; icon: string | null; care: CareItemConfig[] };

export type CareItemState = CareItemConfig & {
  /** The last tap, or null when never. */
  last_at: string | null;
  /** That tap's row, while it can still be taken back. */
  undo_id: string | null;
  /** When it is next due; null when it has never been done (due now). */
  due_at: string | null;
};
export type PetCareBlock = { pets: { id: string; name: string; icon: string | null; items: CareItemState[] }[] };

const PANEL_ACTOR = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] } as const satisfies Actor;

const slug = (value: string) => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const text = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

/** Read and check the pets file; anything malformed is skipped rather than taking the wall down. */
export function parsePets(raw: unknown): PetConfig[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { pets?: unknown }).pets)
    ? (raw as { pets: unknown[] }).pets
    : [];
  const pets: PetConfig[] = [];
  for (const entry of list.slice(0, 4)) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const name = text(e.name, 30);
    if (!name || !slug(name) || pets.some((p) => p.id === slug(name))) continue;
    const care: CareItemConfig[] = [];
    for (const item of Array.isArray(e.care) ? e.care.slice(0, 4) : []) {
      if (!item || typeof item !== 'object') continue;
      const i = item as Record<string, unknown>;
      const label = text(i.label, 16);
      const id = slug(text(i.id, 40) ?? label ?? '');
      if (!label || !id || care.some((c) => c.id === id)) continue;
      const every = typeof i.every_hours === 'number' && i.every_hours > 0 && i.every_hours <= 24 * 31
        ? i.every_hours
        : DEFAULT_EVERY_HOURS;
      care.push({ id, label, icon: text(i.icon, 8), every_hours: every });
    }
    if (care.length) pets.push({ id: slug(name), name, icon: text(e.icon, 8), care });
  }
  return pets;
}

/** The pets file's path: BURROW_PETS_CONFIG, else data/pets.local.json. */
export function petsPath(): string {
  return process.env.BURROW_PETS_CONFIG ?? join(import.meta.dir, '..', '..', '..', 'data', 'pets.local.json');
}

let override: PetConfig[] | null = null;

/** The pets saved from the wall's settings menu, when any (map_settings 'pets'). */
function settingsPets(db: DB): PetConfig[] | null {
  try {
    const row = db.query<{ value: string }, []>("SELECT value FROM map_settings WHERE key = 'pets'").get();
    return row ? parsePets({ pets: JSON.parse(row.value) }) : null;
  } catch {
    return null;
  }
}
/** Tests: use these pets instead of the file (null to read the file again). */
export function setPetsForTest(pets: PetConfig[] | null): void { override = pets; }

export function readPets(db?: DB): PetConfig[] {
  if (override) return override;
  if (db) {
    const row = settingsPets(db);
    if (row) return row;
  }
  const path = petsPath();
  if (!existsSync(path)) return [];
  try {
    return parsePets(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return [];
  }
}

type CareRow = { id: string; pet: string; item: string; at: string; via: 'wall' | 'portal'; by_user: string | null };

/** The care block the wall draws, or undefined when no pets are set up. */
export function panelCare(db: DB, today: Date = new Date()): PetCareBlock | undefined {
  const pets = readPets(db);
  if (!pets.length) return undefined;
  const last = db.query<CareRow, [string, string]>(
    'SELECT id, pet, item, at, via, by_user FROM map_pet_care WHERE pet = ? AND item = ? ORDER BY at DESC, id DESC LIMIT 1',
  );
  const nowMs = today.getTime();
  return {
    pets: pets.map((pet) => ({
      id: pet.id,
      name: pet.name,
      icon: pet.icon,
      items: pet.care.map((item) => {
        const row = last.get(pet.id, item.id);
        const at = row ? Date.parse(row.at) : NaN;
        return {
          ...item,
          last_at: row?.at ?? null,
          undo_id: row && nowMs - at < UNDO_MS ? row.id : null,
          due_at: row ? new Date(at + item.every_hours * 3_600_000).toISOString() : null,
        };
      }),
    })),
  };
}

function careItem(db: DB, pet: unknown, item: unknown): { pet: PetConfig; item: CareItemConfig } {
  const p = readPets(db).find((x) => x.id === pet);
  const i = p?.care.find((x) => x.id === item);
  if (!p || !i) throw notFound('no such pet care item');
  return { pet: p, item: i };
}

/** Record one tap. `byUser` is the signed-in person, or null at the wall. */
export function markCare(db: DB, petId: unknown, itemId: unknown, via: 'wall' | 'portal', byUser: string | null): CareRow {
  const { pet, item } = careItem(db, petId, itemId);
  const row: CareRow = { id: rid('pc'), pet: pet.id, item: item.id, at: now(), via, by_user: byUser };
  db.query('INSERT INTO map_pet_care (id, pet, item, at, via, by_user) VALUES (?, ?, ?, ?, ?, ?)')
    .run(row.id, row.pet, row.item, row.at, row.via, row.by_user);
  return row;
}

/** Take back a tap made in the last ten minutes. */
export function undoCare(db: DB, id: unknown): CareRow {
  if (typeof id !== 'string' || !id) throw badRequest('id is required');
  const row = db.query<CareRow, [string]>('SELECT id, pet, item, at, via, by_user FROM map_pet_care WHERE id = ?').get(id);
  if (!row) throw notFound('no such pet care mark');
  if (Date.now() - Date.parse(row.at) >= UNDO_MS) throw badRequest('that mark is too old to take back');
  db.query('DELETE FROM map_pet_care WHERE id = ?').run(id);
  return row;
}

async function objectBody(ctx: PanelApiCtx): Promise<Record<string, unknown>> {
  const value = await ctx.body();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('expected a JSON object');
  return value as Record<string, unknown>;
}

/** The wall's routes: POST /care and POST /care/undo, from the kitchen wall's network only. */
export async function careApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method !== 'POST' || (ctx.subPath !== '/care' && ctx.subPath !== '/care/undo')) return null;
  if (!inNets(ctx.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1')) throw notFound();
  const body = await objectBody(ctx);
  if (ctx.subPath === '/care') {
    const row = markCare(ctx.db, body.pet, body.item, 'wall', null);
    audit(ctx.db, PANEL_ACTOR, 'map.panel.care', `${row.pet}/${row.item}`, { id: row.id });
    return json({ ok: true, id: row.id, at: row.at });
  }
  const row = undoCare(ctx.db, body.id);
  audit(ctx.db, PANEL_ACTOR, 'map.panel.care.undo', `${row.pet}/${row.item}`, { id: row.id });
  return json({ ok: true });
}

/** Every tap, oldest first. */
export function exportCare(db: DB): ExportFile {
  const rows = db.query<CareRow, []>('SELECT id, pet, item, at, via, by_user FROM map_pet_care ORDER BY at, id').all();
  return { path: CARE_EXPORT_PATH, content: JSON.stringify(rows, null, 2) + '\n' };
}

/** The reader of exportCare; an export from before pet care has no file and restores nothing. */
export function restoreCare(db: DB, files: readonly ExportFile[], hasUser: (id: unknown) => boolean = () => true): void {
  if (!files.some((f) => f.path === CARE_EXPORT_PATH)) return;
  const content = fileText(files, CARE_EXPORT_PATH);
  if (content === undefined) throw new Error(`${CARE_EXPORT_PATH} is not a plain file`);
  const rows = jsonArray(content, CARE_EXPORT_PATH);
  const insert = db.query('INSERT INTO map_pet_care (id, pet, item, at, via, by_user) VALUES (?, ?, ?, ?, ?, ?)');
  for (const [i, value] of rows.entries()) {
    const row = value as Record<string, unknown>;
    if (
      !row || typeof row !== 'object' || Array.isArray(row)
      || !exactKeys(row, ['at', 'by_user', 'id', 'item', 'pet', 'via'])
      || typeof row.id !== 'string' || !row.id
      || typeof row.pet !== 'string' || !row.pet
      || typeof row.item !== 'string' || !row.item
      || !validIso(row.at)
      || (row.via !== 'wall' && row.via !== 'portal')
      || (row.by_user !== null && (typeof row.by_user !== 'string' || !hasUser(row.by_user)))
    ) {
      throw new Error(`${CARE_EXPORT_PATH} row ${i} is malformed`);
    }
    insert.run(row.id, row.pet, row.item, row.at as string, row.via, row.by_user as string | null);
  }
}
