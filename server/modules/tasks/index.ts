import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HearthModule, Ctx, PanelApiCtx } from '../../module.ts';
import type { DB } from '../../db.ts';
import { projectLinks, projectWidgets } from '../../project-links.ts';
import { actorPerson, actorRef, boundKeeper, getUser, keeperPerson } from '../../actor.ts';
import { audit } from '../../audit.ts';
import { namePeople } from '../../lib/guests.ts';
import { badRequest, forbidden, HttpError, json, notFound, matchPath } from '../../lib/http.ts';
import { isProvidedHabit } from '../../daily-habits.ts';
import { now, sha256 } from '../../lib/ids.ts';
import { dayOf, shiftDay } from '../calendar/time.ts';
import { validTaskDay } from './rules.ts';
import { assigned, currentPart, definitionOn, occurrenceDefinition, occurrenceVersion, dueFor, editedTask, eventsFor, family, folded, listFor, objectBody, person, saveTask, streakFor, taskById, taskParts, tasksIn, todayKey, type Part } from './model.ts';
import { seedTasks } from './seed.ts';
import { openWall, setPin, wallActor } from './pin.ts';
import { exportTasks, restoreTasks } from './restore.ts';
import { wallCardDefaults } from '../../lib/wall-options.ts';
import { announce, personName } from '../../house-events.ts';

function parent(ctx: Ctx): string {
  if (ctx.actor.kind === 'agent' && !ctx.actor.scopes.includes('tasks:keeper'))
    throw forbidden('this needs the tasks:keeper scope');
  const id = keeperPerson(ctx.db, ctx.actor), live = getUser(ctx.db, id);
  if (!live || live.disabled_at || live.role !== 'admin')
    throw forbidden('that one is for Keepers');
  return id;
}
function viewer(ctx: Ctx, asked?: unknown): string {
  const id = actorPerson(ctx.actor);
  if (!id)
    throw forbidden('a family person must be bound to this request');
  person(ctx.db, id);
  if (asked !== undefined && asked !== null && asked !== '' && asked !== id) {
    parent(ctx);
    return person(ctx.db, asked);
  }
  return id;
}
function publicTask(task: ReturnType<typeof taskById>) {
  const { worth: _private, ...rest } = task;
  return rest;
}
function todayPayload(db: DB, user: string, at = Date.now()) { const day = dayOf(at); return { day, current_part: currentPart(at), user_id: user, items: listFor(db, user, day, at) }; }
function personalList(ctx:Ctx, user:string) {
  const today=todayPayload(ctx.db,user);
  const linked=projectLinks(ctx.actor)?.tasks(ctx.db,user,today.day) ?? [];
  return {...today, items:[...today.items,...linked].sort((a,b)=>Number(a.done)-Number(b.done))};
}
function keeperPayload(ctx: Ctx) {
  const keeper = parent(ctx);
  const people = namePeople(ctx.db, family(ctx.db), keeper), user = person(ctx.db, ctx.url.searchParams.get('user') || (people.find(p => p.role === 'member')?.id ?? keeper));
  const today = todayKey();
  return { people: people.map(({ id, name, glyph }) => ({ id, name, glyph })), user_id: user, today: todayPayload(ctx.db, user), week: Array.from({ length: 7 }, (_, i) => { const day = shiftDay(today, i); return { day, items: listFor(ctx.db, user, day) }; }), tasks: tasksIn(ctx.db).map(publicTask), pin_set: !!ctx.db.query('SELECT 1 FROM tasks_pins WHERE user_id=?').get(user) };
}
function familyPayload(ctx: Ctx) {
  const keeper = parent(ctx);
  const at = Date.now(), day = dayOf(at);
  const all = namePeople(ctx.db, family(ctx.db), keeper).map(({ id, name, glyph, role }) => ({
    id, name, glyph, role, items: [...listFor(ctx.db, id, day, at), ...(projectLinks(ctx.actor)?.tasks(ctx.db,id,day) ?? [])],
  }));
  const listed = [...all.filter(p => p.role === 'member'), ...all.filter(p => p.role !== 'member' && p.items.length > 0)];
  return { day, current_part: currentPart(at), lists: listed.map(({ id, name, glyph, items }) => {
    type Item = typeof items[number];
    const isZone = (item: Item) => !('project' in item) && / zone$/i.test(item.name);
    const group = (selected: Item[]) => {
      const groups = new Map<string, { id: string; name: string; picture: string; parts: { part: Part; state: Item['state'] }[] }>();
      // listFor prioritises open/current parts; restore chronological order within a task.
      for (const part of ['morning', 'afternoon', 'evening', 'anytime'] as const) {
        for (const item of selected.filter(item => item.part === part)) {
          let row = groups.get(item.id);
          if (!row) { row = { id: item.id, name: item.name, picture: item.picture, parts: [] }; groups.set(item.id, row); }
          row.parts.push({ part, state: item.state });
        }
      }
      return [...groups.values()];
    };
    return {
      id, name, glyph, done: items.filter(item => item.done).length, total: items.length,
      habits: group(items.filter(item => item.habit)).map(task => {
        const item = items.find(item => item.id === task.id)!;
        // A habit another module keeps carries where it lives; a Keeper opens it there, never in the task editor.
        return { ...task, streak: 'streak' in item ? item.streak ?? 0 : 0, href: item.href };
      }),
      zones: group(items.filter(isZone)),
      open: items.filter(item => !item.done && !item.habit && !isZone(item)).map(item => ({ id: item.id, name: item.name, picture: item.picture, part: item.part, sent_back: item.state === 'sent_back', ...('project' in item && typeof item.project==='string' ? {project:item.project} : {}) })),
    };
  }) };
}
function recordPayload(ctx: Ctx) {
  parent(ctx);
  const user = person(ctx.db, ctx.url.searchParams.get('user'));
  const days = Array.from({ length: 14 }, (_, i) => shiftDay(todayKey(), i - 13));
  const tasks = tasksIn(ctx.db).map(task => {
    const cells = days.map(day => {
      const version = occurrenceDefinition(ctx.db, task, user, day);
      if (!version || !dueFor(ctx.db, version, user, day))
        return { day, state: 'not_due' as const, parts: [] };
      const parts = taskParts(version).map(part => ({ part, ...folded(version, eventsFor(ctx.db, version, user, day, part)) }));
      const pardon = ctx.db.query<{
        by_person: string;
        at: string;
      }, [
        string,
        string,
        string
      ]>('SELECT by_person,at FROM tasks_pardons WHERE task_id=? AND user_id=? AND day=?').get(task.id, user, day);
      return { day, state: pardon ? 'pardoned' as const : parts.every(p => p.done) ? 'done' as const : parts.some(p => p.sent_back) ? 'sent_back' as const : 'not_done' as const, parts, pardon: pardon ?? null };
    });
    return { id: task.id, name: task.name, picture: task.picture, habit: task.habit, streak: task.habit ? streakFor(ctx.db, task, user, todayKey()) : null, cells };
  }).filter(task => task.cells.some(c => c.state !== 'not_due'));
  return { user_id: user, days, tasks };
}
/**
 * A habit another module keeps ticks itself when its work is done: no tap,
 * PIN, agent or voice may tick, untick, step, send back or pardon it (ISC-94, ISC-112).
 */
function refuseProvided(id: unknown): void {
  if (isProvidedHabit(id))
    throw new HttpError(409, 'this one ticks itself when its work is done', 'ticks_itself');
}
function markTarget(ctx: Ctx, b: Record<string, unknown>, allowPast = false) {
  refuseProvided(b.task_id);
  const user = viewer(ctx, b.user_id), day = b.day ?? todayKey();
  if (!validTaskDay(day) || day > todayKey() || (!allowPast && day !== todayKey()) || (allowPast && day < shiftDay(todayKey(), -13)))
    throw badRequest(allowPast ? 'choose a day in the two-week record' : 'tick today only');
  const current = taskById(ctx.db, String(b.task_id));
  if(current.archived_at&&!allowPast)throw badRequest('that task is archived');
  if(!allowPast&&!assigned(current,user,day))throw badRequest('that task is not on their list today');
  const occurrence=occurrenceVersion(ctx.db,current,user,day,allowPast),task=occurrence?.task,part=b.part??'anytime';
  if (!task)
    throw badRequest('that task is not on their list that day');
  if (!taskParts(task).includes(part as Part) || !dueFor(ctx.db, task, user, day))
    throw badRequest('that task is not on their list today');
  const by = actorPerson(ctx.actor)!;
  if (b.step_id !== undefined && !task.steps.some(s => s.id === b.step_id))
    throw badRequest('choose a task step');
  return { task, version_seq:occurrence!.seq, user, day, part: part as Part, by };
}
/** Where a tick came from: the wall, an agent (Home Assistant, Pat) or a phone. */
function markVia(ctx: Pick<Ctx, 'actor' | 'req'>): 'wall' | 'agent' | 'phone' {
  if (ctx.actor.kind === 'agent') return 'agent';
  return new URL(ctx.req.url).pathname.startsWith('/api/panel/') || ctx.req.headers.has('x-burrow-wall-session') ? 'wall' : 'phone';
}
/** A whole task ticked or unticked: `burrow_task_done` / `burrow_task_undone` on the house bus. */
function announceMark(ctx: Ctx, marked: { user: string; task_id: string }, b: Record<string, unknown>): void {
  const by = actorPerson(ctx.actor);
  void announce(b.done === true ? 'task_done' : 'task_undone', {
    task: taskById(ctx.db, marked.task_id).name,
    for: personName(ctx.db, marked.user),
    by: personName(ctx.db, by),
    day: typeof b.day === 'string' ? b.day : todayKey(),
    part: typeof b.part === 'string' ? b.part : 'anytime',
    via: markVia(ctx),
  });
}
function mark(ctx: Ctx, b: Record<string, unknown>, kind: 'mark' | 'step' | 'send_back') {
  if (typeof b.task_id==='string' && b.task_id.startsWith('project:')) {
    const links=projectLinks(ctx.actor);
    if (!links || kind!=='mark' || b.step_id!==undefined || (b.part??'anytime')!=='anytime') throw forbidden();
    const user=viewer(ctx,b.user_id);
    links.mark(ctx,b.task_id,user,b.day??todayKey(),b.done);
    return {user,task_id:b.task_id,...personalList(ctx,user)};
  }
  if (kind === 'send_back')
    parent(ctx);
  const { task, version_seq, user, day, part, by } = markTarget(ctx, b, kind === 'send_back');
  if (kind === 'step' && typeof b.step_id !== 'string')
    throw badRequest('choose a task step');
  if (kind !== 'send_back' && typeof b.done !== 'boolean')
    throw badRequest('done must be true or false');
  if (b.note !== undefined && (typeof b.note !== 'string' || b.note.length > 240))
    throw badRequest('keep the note under 240 characters');
  ctx.db.query('INSERT INTO tasks_events(task_id,version_seq,user_id,day,part,kind,step_id,done,note,by_person,actor,at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(task.id,version_seq, user, day, part, kind, typeof b.step_id === 'string' ? b.step_id : null, kind === 'send_back' ? 0 : Number(b.done), kind === 'send_back' && typeof b.note === 'string' ? b.note : null, by, actorRef(ctx.actor), now());
  return { user, task_id: task.id, ...personalList(ctx, user) };
}
const routes: HearthModule['routes'] = [
  { method: 'GET', path: '/today', scope: 'tasks:read', handler: ctx => personalList(ctx, viewer(ctx, ctx.url.searchParams.get('user'))) },
  { method: 'GET', path: '/keeper', scope: 'tasks:read', admin: true, handler: keeperPayload },
  { method: 'GET', path: '/family', scope: 'tasks:read', admin: true, handler: familyPayload },
  { method: 'GET', path: '/record', scope: 'tasks:read', admin: true, handler: recordPayload },
  { method: 'POST', path: '/tasks', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      parent(ctx);
      const b = objectBody(await ctx.body());
      return ctx.db.transaction(() => { parent(ctx); const task = editedTask(ctx.db, b); saveTask(ctx.db, task); audit(ctx.db, ctx.actor, 'tasks.add', task.id, {}); return publicTask(task); }).immediate();
    } },
  { method: 'PATCH', path: '/tasks/:id', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      parent(ctx);
      const b = objectBody(await ctx.body());
      return ctx.db.transaction(() => { parent(ctx); const old = taskById(ctx.db, ctx.params.id!), task = editedTask(ctx.db, b, old); saveTask(ctx.db, task); audit(ctx.db, ctx.actor, 'tasks.edit', task.id, {}); return publicTask(task); }).immediate();
    } },
  { method: 'POST', path: '/tasks/:id/assign', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      parent(ctx);
      const b = objectBody(await ctx.body());
      if (Object.keys(b).some(k => !['who', 'mode', 'start_person'].includes(k)))
        throw badRequest('choose who does it');
      return ctx.db.transaction(() => { parent(ctx); const old = taskById(ctx.db, ctx.params.id!), task = editedTask(ctx.db, b, old); saveTask(ctx.db, task); audit(ctx.db, ctx.actor, 'tasks.assign', task.id, {}); return publicTask(task); }).immediate();
    } },
  { method: 'POST', path: '/tasks/:id/archive', scope: 'tasks:write', admin: true, handler: ctx => {
      parent(ctx);
      return ctx.db.transaction(() => { parent(ctx); const old = taskById(ctx.db, ctx.params.id!); const task = { ...old, archived_at: now() }; saveTask(ctx.db, task); audit(ctx.db, ctx.actor, 'tasks.archive', task.id, {}); return { ok: true }; }).immediate();
    } },
  ...(['mark', 'step', 'send_back'] as const).map(kind => ({ method: 'POST' as const, path: kind === 'mark' ? '/marks' : kind === 'step' ? '/steps' : '/send-backs', scope: 'tasks:write', ...(kind === 'send_back' ? { admin: true } : {}), handler: async (ctx: Ctx) => {
      const b = objectBody(await ctx.body());
      const marked = ctx.db.transaction(() => { const result = mark(ctx, b, kind); audit(ctx.db, ctx.actor, `tasks.${kind}`, result.task_id, { for: result.user, day: b.day ?? todayKey(), part: b.part ?? 'anytime' }); return result; }).immediate();
      // Committed: tell Home Assistant, for a phone alert (`server/house-events.ts`). Never awaited.
      if (kind === 'mark' && !marked.task_id.startsWith('project:')) announceMark(ctx, marked, b);
      return marked;
    } })),
  { method: 'POST', path: '/pardons', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      const by = parent(ctx), b = objectBody(await ctx.body());
      refuseProvided(b.task_id);
      const user = person(ctx.db, b.user_id), day = b.day;
      if (!validTaskDay(day) || day > todayKey())
        throw badRequest('choose a due day through today');
      const task = taskById(ctx.db, String(b.task_id)), version = occurrenceDefinition(ctx.db, task, user, day);
      if (!version || !dueFor(ctx.db, version, user, day))
        throw badRequest('choose one of their due days');
      return ctx.db.transaction(() => { parent(ctx); ctx.db.query('INSERT OR IGNORE INTO tasks_pardons(task_id,user_id,day,by_person,at) VALUES (?,?,?,?,?)').run(task.id, user, day, by, now()); audit(ctx.db, ctx.actor, 'tasks.pardon', task.id, { for: user, day }); return { ok: true }; }).immediate();
    } },
  { method: 'DELETE', path: '/pardons', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      parent(ctx);
      const b = objectBody(await ctx.body()), user = person(ctx.db, b.user_id);
      if (!validTaskDay(b.day) || b.day > todayKey())
        throw badRequest('choose a past day');
      return ctx.db.transaction(() => { parent(ctx); ctx.db.query('DELETE FROM tasks_pardons WHERE task_id=? AND user_id=? AND day=?').run(String(b.task_id), user, b.day as string); audit(ctx.db, ctx.actor, 'tasks.pardon.undo', String(b.task_id), { for: user, day: b.day }); return { ok: true }; }).immediate();
    } },
  { method: 'POST', path: '/people/:id/pin', scope: 'tasks:write', admin: true, handler: async (ctx) => {
      parent(ctx);
      // A PIN opens a person's list: no agent token sets one (ISC-147). A Keeper's PIN at the wall still does (ISC-134).
      if (ctx.actor.kind === 'agent') throw forbidden('a Keeper sets a PIN themselves, signed in');
      const b = objectBody(await ctx.body());
      await setPin(ctx.db, ctx.params.id!, b.pin, () => parent(ctx));
      audit(ctx.db, ctx.actor, 'tasks.pin.set', ctx.params.id!, {});
      return { ok: true };
    } },
];
/** Keepers with something on their list today are on the wall's Tasks card, unless `BURROW_WALL_ADULT_TASKS=off`. */
export function wallAdultTasks(env: Record<string, string | undefined> = process.env, db?: DB): boolean {
  if (db) {
    try {
      const row = db.query<{ value: string }, []>("SELECT value FROM map_settings WHERE key = 'wall_adult_tasks'").get();
      if (row) return JSON.parse(row.value) === true;
    } catch { /* no settings table: .env decides */ }
  }
  return wallCardDefaults(env).wall_adult_tasks;
}
/**
 * The wall's Tasks card: every member, then each Keeper who has something on
 * their list today (the same rule the family view uses).
 * `BURROW_WALL_ADULT_TASKS=off` leaves the Keepers out.
 */
function board(db: DB, at = Date.now()) {
  const day = dayOf(at);
  const all = namePeople(db, family(db), null).map(({ id, name, glyph, role }) => ({ id, name, glyph, role, items: listFor(db, id, day, at, true) }));
  const adults = wallAdultTasks(process.env, db);
  const listed = [...all.filter(p => p.role === 'member'), ...all.filter(p => adults && p.role !== 'member' && p.items.length > 0)];
  return { day, current_part: currentPart(at), lists: listed.map(({ id, name, glyph, items }) => ({ id, name, glyph, items })) };
}
async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/today')
    return json(board(ctx.db));
  if (ctx.method === 'POST' && ctx.subPath === '/open') {
    const b = objectBody(await ctx.body());
    const opened = await openWall(ctx.db, person(ctx.db, b.user_id), b.pin);
    audit(ctx.db, { kind: 'anon', scopes: [] }, 'tasks.wall.open', String(b.user_id), { state: opened.state });
    return json(opened);
  }
  const known = ctx.subPath === '/list' || ctx.subPath === '/touch' || ctx.subPath === '/close' || routes.some(r => r.method === ctx.method && matchPath(r.path, ctx.subPath));
  if (!known)
    return null;
  let wall = wallActor(ctx.db, ctx.req);
  if (ctx.method === 'GET' && ctx.subPath === '/list')
    return json({ ...todayPayload(ctx.db, wall.user), parent: wall.parent });
  if (ctx.method === 'POST' && ctx.subPath === '/touch') {
    // A transient keepalive carries no family decision to audit.
    return json({ expires_in: 60 });
  }
  if (ctx.method === 'DELETE' && ctx.subPath === '/close') {
    ctx.db.query('DELETE FROM tasks_wall_sessions WHERE token_hash=?').run(sha256(ctx.req.headers.get('x-burrow-wall-session')!));
    audit(ctx.db, wall.actor, 'tasks.wall.close', wall.user, {});
    return json({ ok: true });
  }
  const route = routes.find(r => r.method === ctx.method && matchPath(r.path, ctx.subPath));
  if (!route)
    throw notFound();
  if (route.admin && !wall.parent)
    throw forbidden('a Keeper opens the editing page');
  const bodyless=route.path==='/tasks/:id/archive';
  const b = ctx.method === 'GET' ? {} : objectBody(await ctx.body({optional:bodyless}));
  wall = wallActor(ctx.db, ctx.req);
  if (!wall.parent && typeof b.user_id === 'string' && b.user_id !== wall.user)
    throw forbidden('tick your own list');
  if (!wall.parent && !['/marks', '/steps'].includes(ctx.subPath) && ctx.method !== 'GET')
    throw forbidden('open your own list');
  const url = new URL(ctx.req.url);
  if (!wall.parent)
    url.searchParams.set('user', wall.user);
  // PIN-opened identity is the actor; the handler owns the ordinary audit row.
  const result = await route.handler({ db: ctx.db, actor: wall.actor, req: ctx.req, url, ip: ctx.ip, params: matchPath(route.path, ctx.subPath)!, body: async <T>() => ({ ...b, ...(!wall.parent ? { user_id: wall.user } : {}) }) as T });
  if (result instanceof Response)
    return result;
  return json(result);
}
export const tasks: HearthModule = { id: 'tasks', title: 'Tasks', nav: { label: 'Tasks', glyph: '✅', href: '/tasks', order: 72 }, migrations: [{ name: 'tasks/001_schema.sql', sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8'), afterSchema: db=>{
  // Core 006 owns grants. Legacy rehearsals apply module table SQL before
  // that core migration, so retire its obsolete grants only after the schema.
  db.query("DELETE FROM module_grants WHERE module_id='chores'").run();
  seedTasks(db);
} }],
  routes, widget: ({ db, userId, today, projects }) => {
    const list=todayPayload(db,userId,today.getTime());
    const linked=projects ? projectWidgets()?.tasks(db,userId,list.day) ?? [] : [];
    return {...list,items:[...list.items,...linked].sort((a,b)=>Number(a.done)-Number(b.done))};
  }, panel: ({ db, today }) => board(db, today.getTime()), panelApi, exportContent: exportTasks, restore: restoreTasks };
export type TasksKeeperPayload = ReturnType<typeof keeperPayload>;
export type TasksFamilyPayload = ReturnType<typeof familyPayload>;
export type TasksRecordPayload = ReturnType<typeof recordPayload>;
export type SavedTask = ReturnType<typeof publicTask>;
