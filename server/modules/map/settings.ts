/**
 * The wall's settings menu (the gear in the bottom-right corner).
 *
 * Opening it takes the settings PIN (BURROW_SETTINGS_PIN, 4 to 8 digits). An
 * open menu locks itself after two minutes with no activity: every call made
 * with its token counts as activity. Five wrong PINs rest the pad for five
 * minutes. Every route answers only on the kitchen wall's network.
 *
 * What it can change is stored in `map_settings` and wins over .env and the
 * config files while set:
 *
 *   house_name        the name at the top of the wall
 *   pets              the pets and their care buttons (same shape as pets.local.json)
 *   health_checks     the servers the health pill watches
 *   sonarr_url        New tonight's Sonarr address   (the API key stays in .env)
 *   radarr_url        New tonight's Radarr address   (the API key stays in .env)
 *   wall_adult_tasks  false leaves the Keepers off the wall's Tasks card
 *   holiday_looks     false turns the holiday palettes off
 *   outside_page      the Outside page behind THE HOUSE door (docs/LIVE-HOUSE.md)
 *   outside_board     its sky behind the home board
 *   outside_rest      its house and clock as the resting screen, instead of The Daily
 *   outside_motion    false keeps its sky still
 *   outside_quality   auto, low or medium: how finely its sky is drawn
 *
 * Passwords and API keys are never stored or shown here; the menu says only
 * whether each is set in .env.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { badRequest, forbidden, json, notFound } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import { exactKeys, fileText, jsonArray, validIso } from '../../lib/restore.ts';
import type { ExportFile, PanelApiCtx } from '../../module.ts';
import { parseHealthChecks, type HealthCheck } from '../../health.ts';
import { parsePets, readPets, type PetConfig } from './care.ts';
import { outsideDefaults, wallCardDefaults } from '../../lib/wall-options.ts';

/** The lane switch (server/lib/lane-seams.ts). */
export const READY: boolean = true;

export const SETTINGS_EXPORT_PATH = 'map/settings.json';
export const IDLE_MS = 2 * 60_000;
const MAX_WRONG = 5;
const REST_MS = 5 * 60_000;

export type HouseSettings = {
  house_name?: string;
  pets?: PetConfig[];
  health_checks?: HealthCheck[];
  sonarr_url?: string;
  radarr_url?: string;
  wall_adult_tasks?: boolean;
  /** Unset follows BURROW_HOLIDAY_LOOKS. */
  holiday_looks?: boolean;
  /** The three places the living picture shows; unset follows BURROW_OUTSIDE. */
  outside_page?: boolean;
  outside_board?: boolean;
  outside_rest?: boolean;
  outside_motion?: boolean;
  outside_quality?: 'auto' | 'low' | 'medium';
};
export const SETTING_KEYS = ['house_name', 'pets', 'health_checks', 'sonarr_url', 'radarr_url', 'wall_adult_tasks', 'holiday_looks', 'outside_page', 'outside_board', 'outside_rest', 'outside_motion', 'outside_quality'] as const;
type Key = (typeof SETTING_KEYS)[number];
/** A key an older Hearth saved for a card that is gone: an export that holds one still restores, without it. */
const RETIRED_KEYS: readonly string[] = ['wall_verse'];

const PANEL_ACTOR = { kind: 'agent', id: 'panel', name: 'Kitchen panel (settings)', scopes: [] } as const satisfies Actor;

// ── reading and checking ──

function hasTable(db: DB): boolean {
  return db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='map_settings'").get()!.n > 0;
}

const url = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/\/+$/, '');
  return /^https?:\/\/[^\s]+$/i.test(t) && t.length <= 200 ? t : null;
};

/** Check one value; undefined means "not a valid value for this key". `null` clears it. */
export function checkSetting(key: Key, value: unknown): HouseSettings[Key] | null | undefined {
  if (value === null) return null;
  switch (key) {
    case 'house_name': {
      if (typeof value !== 'string') return undefined;
      const t = value.trim().replace(/\s+/g, ' ');
      return t && t.length <= 24 ? t : undefined;
    }
    case 'pets': {
      const pets = parsePets({ pets: value });
      // File parsing skips broken or duplicate buttons. A settings save must keep every button or fail.
      if (!Array.isArray(value) || pets.length !== value.length) return undefined;
      return pets.every((pet, i) => pet.care.length === value[i].care.length) ? pets : undefined;
    }
    case 'health_checks': {
      if (!Array.isArray(value) || value.length > 8) return undefined;
      const raw = value.map((c) => (c && typeof c === 'object' ? `${(c as HealthCheck).name}=${(c as HealthCheck).url}` : '')).join(',');
      const checks = parseHealthChecks(raw);
      return checks.length === value.length ? checks : undefined;
    }
    case 'sonarr_url':
    case 'radarr_url':
      return url(value) ?? undefined;
    case 'wall_adult_tasks':
    case 'holiday_looks':
    case 'outside_page':
    case 'outside_board':
    case 'outside_rest':
    case 'outside_motion':
      return typeof value === 'boolean' ? value : undefined;
    case 'outside_quality':
      return value === 'auto' || value === 'low' || value === 'medium' ? value : undefined;
  }
}

/** Everything saved, checked again on the way out (a bad row is skipped, never served). */
export function readSettings(db: DB): HouseSettings {
  if (!hasTable(db)) return {};
  const out: HouseSettings = {};
  for (const row of db.query<{ key: string; value: string }, []>('SELECT key, value FROM map_settings').all()) {
    if (!(SETTING_KEYS as readonly string[]).includes(row.key)) continue;
    try {
      const v = checkSetting(row.key as Key, JSON.parse(row.value));
      if (v !== undefined && v !== null) (out as Record<string, unknown>)[row.key] = v;
    } catch { /* skipped */ }
  }
  return out;
}

/** Save a patch of keys; null removes a key (back to .env / the config file). */
export function saveSettings(db: DB, patch: Record<string, unknown>): Key[] {
  const changed: Key[] = [];
  const checked: [Key, unknown][] = [];
  for (const [key, value] of Object.entries(patch)) {
    if (!(SETTING_KEYS as readonly string[]).includes(key)) throw badRequest(`unknown setting ${key}`);
    const v = checkSetting(key as Key, value);
    if (v === undefined) throw badRequest(`${key} is not a valid value`);
    checked.push([key as Key, v]);
  }
  db.transaction(() => {
    for (const [key, v] of checked) {
      if (v === null) db.query('DELETE FROM map_settings WHERE key = ?').run(key);
      else db.query('INSERT INTO map_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
        .run(key, JSON.stringify(v), now());
      changed.push(key);
    }
  })();
  for (const listener of listeners) listener(readSettings(db));
  return changed;
}

const listeners: ((s: HouseSettings) => void)[] = [];
/** Called after every save (server/index.ts re-points the health checks). */
export function onSettingsSaved(listener: (s: HouseSettings) => void): void { listeners.push(listener); }

// ── the PIN and the idle lock ──

const sessions = new Map<string, number>();
let wrong = 0;
let restUntil = 0;

export function settingsPin(env: Record<string, string | undefined> = process.env): string | null {
  const pin = env.BURROW_SETTINGS_PIN?.trim();
  return pin && /^\d{4,8}$/.test(pin) ? pin : null;
}

function samePin(a: string, b: string): boolean {
  // Only ASCII digits have the fixed byte width required by timingSafeEqual.
  if (!/^\d{4,8}$/.test(a)) return false;
  const x = Buffer.from(a.padEnd(8, '\0')), y = Buffer.from(b.padEnd(8, '\0'));
  return timingSafeEqual(x, y) && a.length === b.length;
}

/** A live token, its idle clock reset; throws when locked. */
function touch(token: unknown, at = Date.now()): void {
  if (typeof token !== 'string') throw forbidden('locked');
  const last = sessions.get(token);
  if (last === undefined || at - last >= IDLE_MS) { sessions.delete(token); throw forbidden('locked'); }
  sessions.set(token, at);
}

/** Tests: forget every session and the wrong-PIN count. */
export function resetSettingsLock(): void { sessions.clear(); wrong = 0; restUntil = 0; }
/** Tests: move a session's last activity back. */
export function ageSession(token: string, ms: number): void {
  const last = sessions.get(token);
  if (last !== undefined) sessions.set(token, last - ms);
}

/** Whether each secret the menu cannot show is set in .env. */
function secretsSet(env: Record<string, string | undefined> = process.env) {
  return {
    sonarr_key: Boolean(env.BURROW_SONARR_KEY?.trim()),
    radarr_key: Boolean(env.BURROW_RADARR_KEY?.trim()),
    home_assistant: Boolean(env.BURROW_HASS_URL?.trim() && env.BURROW_HASS_TOKEN?.trim()),
  };
}

async function objectBody(ctx: PanelApiCtx): Promise<Record<string, unknown>> {
  const value = await ctx.body();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('expected a JSON object');
  return value as Record<string, unknown>;
}

/** Reflect the wall's current switches and pets without writing defaults to SQLite. */
function menuSettings(db: DB): HouseSettings {
  const saved = readSettings(db);
  return { ...wallCardDefaults(), ...outsideDefaults(), ...saved, pets: saved.pets ?? readPets() };
}

/** POST /settings/{unlock,read,save,ping,lock}, from the kitchen wall only. */
export async function settingsApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method !== 'POST' || !ctx.subPath.startsWith('/settings/')) return null;
  if (!inNets(ctx.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1')) throw notFound();
  const verb = ctx.subPath.slice('/settings/'.length);
  const body = await objectBody(ctx);

  if (verb === 'unlock') {
    const pin = settingsPin();
    if (!pin) return json({ ok: false, reason: 'no_pin' });
    if (Date.now() < restUntil) return json({ ok: false, reason: 'resting', until: new Date(restUntil).toISOString() });
    if (typeof body.pin !== 'string' || !samePin(body.pin, pin)) {
      wrong += 1;
      if (wrong >= MAX_WRONG) { wrong = 0; restUntil = Date.now() + REST_MS; }
      audit(ctx.db, PANEL_ACTOR, 'map.panel.settings.refused', null, {});
      return json({ ok: false, reason: 'wrong' });
    }
    wrong = 0;
    const token = randomBytes(24).toString('base64url');
    sessions.set(token, Date.now());
    audit(ctx.db, PANEL_ACTOR, 'map.panel.settings.unlock', null, {});
    return json({ ok: true, token, idle_ms: IDLE_MS });
  }
  if (verb === 'lock') {
    if (typeof body.token === 'string') sessions.delete(body.token);
    return json({ ok: true });
  }

  touch(body.token);
  if (verb === 'ping') return json({ ok: true });
  if (verb === 'read') return json({ ok: true, settings: menuSettings(ctx.db), secrets: secretsSet() });
  if (verb === 'save') {
    const patch = body.patch;
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw badRequest('patch is required');
    const changed = saveSettings(ctx.db, patch as Record<string, unknown>);
    audit(ctx.db, PANEL_ACTOR, 'map.panel.settings.save', null, { changed });
    return json({ ok: true, settings: menuSettings(ctx.db) });
  }
  throw notFound();
}

// ── export / restore ──

export function exportSettings(db: DB): ExportFile {
  const rows = hasTable(db)
    ? db.query<{ key: string; value: string; updated_at: string }, []>('SELECT key, value, updated_at FROM map_settings ORDER BY key').all()
    : [];
  return { path: SETTINGS_EXPORT_PATH, content: JSON.stringify(rows.map((r) => ({ key: r.key, value: JSON.parse(r.value), updated_at: r.updated_at })), null, 2) + '\n' };
}

export function restoreSettings(db: DB, files: readonly ExportFile[]): void {
  if (!files.some((f) => f.path === SETTINGS_EXPORT_PATH)) return;
  const content = fileText(files, SETTINGS_EXPORT_PATH);
  if (content === undefined) throw new Error(`${SETTINGS_EXPORT_PATH} is not a plain file`);
  const insert = db.query('INSERT INTO map_settings (key, value, updated_at) VALUES (?, ?, ?)');
  for (const [i, value] of jsonArray(content, SETTINGS_EXPORT_PATH).entries()) {
    const row = value as Record<string, unknown>;
    if (RETIRED_KEYS.includes(String(row?.key))) continue;
    if (!row || typeof row !== 'object' || !exactKeys(row, ['key', 'updated_at', 'value'])
      || typeof row.key !== 'string' || !(SETTING_KEYS as readonly string[]).includes(row.key)
      || !validIso(row.updated_at)
      || checkSetting(row.key as Key, row.value) === undefined || row.value === null) {
      throw new Error(`${SETTINGS_EXPORT_PATH} row ${i} is malformed`);
    }
    insert.run(row.key, JSON.stringify(row.value), row.updated_at as string);
  }
}
