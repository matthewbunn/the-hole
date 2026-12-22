import { audit } from '../../../audit.ts';
import type { DB } from '../../../db.ts';
import { badRequest, json, matchPath, notFound } from '../../../lib/http.ts';
import { inNets, wallNets } from '../../../lib/nets.ts';
import { exactKeys, fileText, jsonArray } from '../../../lib/restore.ts';
import { assertWellFormedJson } from '../../../lib/text.ts';
import type { ExportFile, PanelApiCtx, RestorePeople, Route } from '../../../module.ts';
import { tz } from '../../calendar/time.ts';
import { MAX_STATE_BYTES, object, pair, portal, section, type Pair } from './core.ts';
import * as home from './home.ts';
import * as notes from './notes.ts';
import * as dates from './dates.ts';
import * as care from './care.ts';
import * as tonight from './tonight.ts';
import * as meals from './meals.ts';
import * as memories from './memories.ts';
import * as goodnight from './goodnight.ts';
import * as utility from './utility.ts';

const features = { home, notes, dates, care, tonight, meals, memories, goodnight, utility };
function feature(name: string) {
  if (!Object.hasOwn(features, name)) throw notFound();
  return features[name as keyof typeof features];
}

export function available(db: DB, id: string | null, ip?: string) {
  if (id) return !!pair(db)?.people.some(p => p.id === id);
  return !!ip && inNets(ip, wallNets() ?? '127.0.0.1,::1') && !!pair(db, true);
}

/** No device mappings, raw identifiers, mail contents, or private votes in the overview. */
export function overview(scope: Pair) {
  const atHome = home.read(section(scope, 'home'));
  const album = memories.read(section(scope, 'memories'));
  const pets = care.read(section(scope, 'care'));
  const films = tonight.read(section(scope, 'tonight'));
  const night = goodnight.read(section(scope, 'goodnight'));
  const house = utility.read(section(scope, 'utility'));
  const plans = dates.read(section(scope, 'dates'));
  const dinner = meals.read(section(scope, 'meals'));
  const tasks = pets.pets.flatMap(p => p.items.filter(i => i.due).map(i => p.name + ' · ' + i.label));
  // Nobody needs their own phone to say that they are on the way home.
  const inbound = atHome.people.find(p => p.status === 'returning' && p.username !== scope.me?.username);
  return {
    people: scope.people.map(({ name, username, glyph }) => ({ name, username, glyph })),
    me: scope.me?.username ?? null, now: scope.now, zone: tz(),
    greeting: atHome.greeting, weather: atHome.weather,
    days: album.days, celebration: album.celebration, trip: album.trip,
    unread: notes.read(section(scope, 'notes')).unread, request: pets.request,
    inbound: inbound ? { name: inbound.name, eta: inbound.etaMinutes } : null,
    locations: atHome.people.map(p => ({ name: p.name, room: p.room?.label, status: p.status })),
    sensors: { configured: atHome.configured, connected: atHome.connected },
    nextDate: plans.next?.title, nextDay: plans.next?.day, suggestion: plans.suggestion?.title,
    due: tasks.at(0), pet: pets.pets.at(0)?.name, matches: films.matches.length,
    resume: films.resume.at(0)?.title, dinner: dinner.tonight, meal: dinner.suggestion,
    attention: night.attention, unknown: night.unknown, watts: house.watts,
    issues: house.attention, monitors: house.monitors.length, offline: house.unknown,
  };
}

function read(scope: Pair, name: string) {
  return feature(name).read(section(scope, name));
}

export const routes: Route[] = [
  { method: 'GET', path: '/together', scope: 'map:read', admin: true,
    handler: ctx => overview(portal(ctx)) },
  { method: 'GET', path: '/together/:section', scope: 'map:read', admin: true,
    handler: ctx => read(portal(ctx), ctx.params.section) },
  { method: 'GET', path: '/together/notes/:id', scope: 'map:read', admin: true,
    handler: ctx => notes.detail(section(portal(ctx), 'notes'), ctx.params.id) },
  { method: 'GET', path: '/together/memories/:kind/:id', scope: 'map:read', admin: true,
    handler: ctx => memories.media(section(portal(ctx), 'memories'), ctx.params.kind, ctx.params.id, ctx.req) },
  { method: 'GET', path: '/together/tonight/poster/:id', scope: 'map:read', admin: true,
    handler: ctx => tonight.poster(section(portal(ctx), 'tonight'), ctx.params.id) },
  { method: 'POST', path: '/together/:section', scope: 'map:write', admin: true,
    handler: async ctx => {
      const name = ctx.params.section;
      const scope = portal(ctx);
      const lane = feature(name);
      const limit = name === 'notes' ? 1024 * 1024 : 64 * 1024;
      if (Number(ctx.req.headers.get('content-length')) > limit) throw badRequest('Message too large.');
      const data = await ctx.body();
      if (!object(data) || Buffer.byteLength(JSON.stringify(data)) > limit) throw badRequest('Check the message size and format.');
      const { action, ...body } = data;
      if (typeof action !== 'string') throw badRequest('Choose an action.');
      await lane.act(section(scope, name), action, body);
      audit(ctx.db, ctx.actor, 'map.together.' + name, action);
      return read(scope, name);
    } },
];

export async function panel(ctx: PanelApiCtx) {
  if (ctx.method !== 'GET' || !ctx.subPath.startsWith('/together')) return null;
  if (!inNets(ctx.ip, wallNets() ?? '127.0.0.1,::1')) throw notFound();
  const scope = pair(ctx.db, true);
  if (!scope) throw notFound();
  if (ctx.subPath === '/together') return json(overview(scope));
  const media = matchPath('/together/memories/:kind/:id', ctx.subPath);
  if (media) return memories.media(section(scope, 'memories'), media.kind, media.id, ctx.req);
  const view = matchPath('/together/:section', ctx.subPath);
  if (view) return json(read(scope, view.section));
  throw notFound();
}

export function start(db: DB) {
  if (!pair(db)) return;
  const tick = () => {
    try {
      const scope = pair(db);
      if (!scope) return;
      const arrivals = home.tick(section(scope, 'home'));
      const inbox = section(scope, 'notes');
      const save = inbox.save;
      inbox.save = data => {
        save(data);
        audit(db, { kind: 'agent', id: 'together', name: 'Together', scopes: [] }, 'map.together.deliver', null);
      };
      notes.tick(inbox, arrivals);
    } catch { console.warn('[together] Unable to check arrivals or scheduled deliveries. Retrying.'); }
  };
  tick();
  setInterval(tick, 10_000).unref();
}

export const EXPORT_PATH = 'map/together.json';
type Row = { first: string; second: string; section: string; revision: number; value: string };
export function exportContent(db: DB): ExportFile[] {
  // guests: export/restore/migration: a row names its two people as the house knows them
  const rows = db.query<Row, []>(`SELECT a.name AS first, b.name AS second, t.section, t.revision, t.value
    FROM map_together t JOIN users a ON a.id=t.first_id JOIN users b ON b.id=t.second_id
    ORDER BY a.name, b.name, t.section`).all();
  return rows.length ? [{ path: EXPORT_PATH, content: JSON.stringify(rows.map(row =>
    ({ ...row, value: JSON.parse(row.value) })), null, 2) + '\n' }] : [];
}

export function restore(db: DB, files: readonly ExportFile[], people: RestorePeople) {
  if (!files.some(f => f.path === EXPORT_PATH)) return;
  try {
    const rows = jsonArray(fileText(files, EXPORT_PATH) ?? '', EXPORT_PATH);
    assertWellFormedJson(rows);
    const insert = db.query('INSERT INTO map_together VALUES (?, ?, ?, ?, ?)');
    for (const row of rows) {
      if (!object(row) || !exactKeys(row, ['first','second','section','revision','value'])
          || typeof row.section !== 'string' || typeof row.revision !== 'number'
          || !Number.isSafeInteger(row.revision) || row.revision < 1) throw new Error();
      const first = people.byName(row.first), second = people.byName(row.second);
      const value = JSON.stringify(row.value);
      const lane = feature(row.section);
      if (!first || !second || first === second || Buffer.byteLength(value) > MAX_STATE_BYTES ||
          !('validate' in lane) || !lane.validate(row.value)) throw new Error();
      insert.run(first, second, row.section, row.revision, value);
    }
  } catch { throw new Error(EXPORT_PATH + ' has invalid or duplicate household data'); }
}
