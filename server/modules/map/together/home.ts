/** Private, opt-in room sensors. This never consumes or identifies the anonymous Map footprints. */
import { audit } from '../../../audit.ts';
import type { DB } from '../../../db.ts';
import { currentHomeAssistant, sharedHomeAssistant, type HomeAssistantClient } from '../../../ha.ts';
import { isMapDemo } from '../../../demo/index.ts';
import { badRequest, forbidden } from '../../../lib/http.ts';
import { currentHouse } from '../house.ts';
import { roomForArea } from '../house-plan.ts';
import { readingNow, weatherEntity } from '../weather.ts';
import type { TogetherContext } from './core.ts';

type Fields = Record<string, unknown>;
type Status = 'unknown' | 'away' | 'returning' | 'home';
type Change = { at: number; label: string; from: string; to: string };
type Observation = { key: string; label: string; value: string };
type Memory = {
  household: string;
  at: number;
  trackers: Map<string, string>;
  devices: Observation[];
  changes: Change[];
  welcomeAt: number;
};

// Keep the last sample for edge detection. History is optional, in RAM, never in a backup.
const memory = new WeakMap<DB, Memory>();
const DAY = 86_400_000;
const fields = (v: unknown): Fields =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Fields : {};
const text = (v: unknown) => typeof v === 'string' ? v.trim() : '';
const roomKey = (v: unknown) => text(v).toLowerCase().replace(/[ _]+/g, '-');
const personConfig = (ctx: TogetherContext, username: string) => fields(fields(ctx.config.people)[username]);
const isTracker = (value: unknown) => /^(person|device_tracker|binary_sensor)\.[a-z0-9_]+$/.test(text(value));
const light = (ctx: TogetherContext) => /^light\.[a-z0-9_]+$/.test(text(ctx.config.welcomeLight))
  ? text(ctx.config.welcomeLight) : '';

function state(client: HomeAssistantClient | undefined, entity: unknown) {
  const id = text(entity);
  const value = /^[a-z_]+\.[a-z0-9_]+$/.test(id) ? text(client?.getState(id)?.state) : '';
  return /^(unknown|unavailable|none|null)$/i.test(value) ? '' : value;
}

function roomAt(ctx: TogetherContext, area: string) {
  if (!area) return null;
  const key = roomKey(area);
  const { plan, rooms, roomById } = currentHouse();
  const alias = Object.entries(fields(ctx.config.rooms)).find(([name]) => roomKey(name) === key);
  return alias ? roomById.get(text(alias[1])) ?? null
    : plan ? roomById.get(roomForArea(plan, area) ?? '') ?? null
    : rooms.find(row => row.id === key || roomKey(row.label) === key) ?? null;
}

function location(client: HomeAssistantClient | undefined, config: Fields): Status {
  if (!isTracker(config.tracker)) return 'unknown';
  const where = state(client, config.tracker);
  if (!where) return 'unknown';
  if (where === 'home' || where === 'on') return 'home';
  if (text(config.tracker).startsWith('binary_sensor.') && where !== 'off') return 'unknown';
  // The phone's GPS coordinates, named zones, and addresses stay in Home Assistant.
  return ['on', 'towards', 'toward'].includes(state(client, config.headingHome)) ? 'returning' : 'away';
}

function minutes(client: HomeAssistantClient | undefined, id: unknown) {
  const eta = state(client, id);
  if (!eta) return null;
  const unit = text(client?.getState(text(id))?.attributes.unit_of_measurement).toLowerCase();
  const multiplier = unit === 's' ? 1 / 60 : unit === 'h' ? 60 : !unit || ['min', 'minutes', 'minute'].includes(unit) ? 1 : NaN;
  const value = Number(eta) * multiplier;
  return Number.isFinite(value) && value >= 0 && value <= 1440 ? Math.ceil(value) : null;
}

function snapshot(ctx: TogetherContext, client: HomeAssistantClient | undefined) {
  const people = ctx.people.map(({ username, name, glyph }) => {
    const config = personConfig(ctx, username);
    const status = location(client, config);
    const room = status === 'home' || status === 'unknown' ? roomAt(ctx, state(client, config.room)) : null;
    const etaMinutes = status === 'returning' ? minutes(client, config.eta) : null;
    return { username, name, glyph, status, room, etaMinutes };
  });
  const pet = fields(ctx.config.dog);
  const dog = text(pet.room) || text(pet.name) ? {
    name: text(pet.name).slice(0, 48) || 'Dog', glyph: '🐾', room: roomAt(ctx, state(client, pet.room)),
  } : null;
  const approaching = people.filter(p => p.status !== 'away' && p.status !== 'returning' &&
    state(client, personConfig(ctx, p.username).near) === 'on');
  return { people, dog, greeting: approaching.length === 1 ? approaching[0].name : null };
}

export function validate(value: unknown): boolean {
  const record = fields(value);
  const names = record.welcome;
  return Object.keys(record).length === 1 && Array.isArray(names) && names.length <= 2 &&
    new Set(names).size === names.length &&
    names.every(name => typeof name === 'string' && /^[a-z0-9_.-]{1,64}$/i.test(name));
}

function household(ctx: TogetherContext) {
  return JSON.stringify(ctx.people.map(p => [p.id, p.username]));
}

function recent(ctx: TogetherContext) {
  const held = memory.get(ctx.db);
  return held?.household === household(ctx) ? held : undefined;
}

function enabled(ctx: TogetherContext) {
  const stored = ctx.load<{ welcome?: unknown }>({})?.welcome;
  return Array.isArray(stored) ? ctx.people.map(p => p.username).filter(name => stored.includes(name)) : [];
}

export function read(ctx: TogetherContext) {
  const ha = currentHomeAssistant();
  const client = ha?.getSync().fresh ? ha : undefined;
  const entity = weatherEntity();
  const weather = entity ? readingNow(client?.getState(entity), !!client, new Date(ctx.now)) : null;
  const now = snapshot(ctx, client);
  const history = ctx.config.history === true && !ctx.wall;
  const me = ctx.me?.username;
  const plan = currentHouse().plan?.view;
  return {
    ...now,
    ...(plan ? { plan } : {}),
    connected: !!client,
    configured: ctx.people.some(p => {
      const entry = personConfig(ctx, p.username);
      return !!text(entry.room) || isTracker(entry.tracker);
    }) || !!text(fields(ctx.config.dog).room),
    weather: weather && !weather.stale ? weather : null,
    welcome: me && light(ctx) && isTracker(personConfig(ctx, me).tracker) ? enabled(ctx).includes(me) : null,
    changes: history ? (recent(ctx)?.changes ?? []).filter(c => c.at > ctx.now - DAY).reverse() : null,
  };
}

export function act(ctx: TogetherContext, action: string, body: Fields) {
  if (ctx.wall || !ctx.me) throw forbidden();
  const username = ctx.me.username;
  if (action !== 'welcome' || typeof body.enabled !== 'boolean' || !light(ctx) ||
    !isTracker(personConfig(ctx, username).tracker)) throw badRequest('Check the welcome light and your home tracker.');
  const welcome = enabled(ctx).filter(name => name !== username);
  if (body.enabled) welcome.push(username);
  ctx.save({ welcome });
}

function observe(ctx: TogetherContext, client: HomeAssistantClient) {
  const { people, dog } = snapshot(ctx, client);
  const rows: Observation[] = people.map(p => ({
    key: 'person:' + p.username, label: p.name, value: p.room?.label ?? (p.status === 'unknown' ? '' : p.status),
  }));
  if (dog?.room) rows.push({ key: 'dog', label: dog.name, value: dog.room.label });
  for (const [label, entity] of Object.entries(fields(ctx.config.devices)).slice(0, 50)) {
    const id = text(entity);
    if (!/^(binary_sensor|input_boolean|light|switch|fan)\.[a-z0-9_]+$/.test(id)) continue;
    const value = state(client, id);
    if (value === 'on' || value === 'off') rows.push({ key: id, label: label.slice(0, 64), value });
  }
  return rows.filter(row => !!row.value);
}

/** Called by startModules every ten seconds. A stale cache or a restart resets the baseline. */
export function tick(ctx: TogetherContext): string[] {
  const ha = currentHomeAssistant();
  if (!ha && !isMapDemo()) void sharedHomeAssistant().catch(() => {});
  const previous = recent(ctx);
  const fresh = ha?.getSync().fresh;
  const continuous = previous && ctx.now >= previous.at && ctx.now - previous.at < 45_000;
  const history = ctx.config.history === true;
  const changes = history ? (previous?.changes ?? []).filter(c => c.at > ctx.now - DAY) : [];
  const devices = history && fresh ? observe(ctx, ha) : [];
  if (continuous) {
    for (const { key, label, value } of devices) {
      const from = previous.devices.find(d => d.key === key)?.value;
      if (from && from !== value) changes.push({ at: ctx.now, label, from, to: value });
    }
  }
  const trackers = new Map<string, string>();
  const arrivals: string[] = [];
  if (fresh) {
    for (const { username } of ctx.people) {
      const config = personConfig(ctx, username);
      const status = location(ha, config);
      if (status === 'unknown') continue;
      const id = username + ':' + text(config.tracker);
      if (continuous && previous.trackers.get(id) === 'away' && status === 'home') arrivals.push(username);
      trackers.set(id, status === 'home' ? 'home' : 'away');
    }
  }
  const current = { household: household(ctx), at: ctx.now, trackers, devices, changes: changes.slice(-1000), welcomeAt: previous?.welcomeAt ?? -Infinity };
  memory.set(ctx.db, current);
  const target = light(ctx);
  if (ha && fresh && arrivals.length && target && ctx.now - current.welcomeAt >= 600_000 &&
    state(ha, target) === 'off' && enabled(ctx).some(name => arrivals.includes(name))) {
    current.welcomeAt = ctx.now;
    // Audit the request only, without naming the person, room or sensor.
    audit(ctx.db, { kind: 'agent', id: 'together', name: 'Together', scopes: [] }, 'map.together.welcome', null);
    void ha.callService('together:welcome', target, 'light', 'turn_on', { desiredState: 'on' }).catch(() => {});
  }
  return arrivals;
}
