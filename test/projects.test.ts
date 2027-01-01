import { afterEach, expect, test, setSystemTime } from 'bun:test';
import { mintToken } from '../server/auth.ts';
import { userId } from '../server/seed.ts';
import { peopleInDb } from '../server/lib/restore.ts';
import { exportBoards, restoreBoards, load } from '../server/modules/projects/store.ts';
import type { Change } from '../server/modules/projects/model.ts';
import { house, cleanupTasks } from './fixtures/tasks.ts';
afterEach(cleanupTasks);

const path = '/api/m/projects/boards';
const today = '2026-10-24';
const tomorrow = '2026-10-25';
const range = '/api/m/calendar/events?from=' + today + '&to=' + tomorrow;
const taskPath = '/api/m/tasks/today';
const issue = 'project:ZZTEST-1';
const nora = userId('Nora');

async function setup() {
  const { app, call } = house();
  const read = () => load(app.db, 'ZZTEST');
  const create = { key: 'zztest', name: '__fixture_projects__' };
  expect((await call('Maya', path, 'POST', create)).status).toBe(403);
  expect((await call('Sam', path, 'POST', create)).status).toBe(200);
  expect((await call('Alex', path, 'POST', create)).status).toBe(409);
  const change = async (action: Change, status = 200, who = 'Nora', revision = read().revision) => {
    const res = await call(who, path + '/ZZTEST', 'PATCH', { revision, action });
    expect(res.status, await res.text()).toBe(status);
  };
  const json = async (url: string, who = 'Nora') => (await call(who, url)).json();
  const tasks = async (who = 'Nora') => (await json(taskPath, who)).items.filter((i: { id: string }) => i.id === issue);
  const events = async () => (await json(range)).events.filter((i: { id: string }) => i.id === issue);
  return { app, call, read, change, json, tasks, events };
}

test('one issue across Tasks, Calendar and Home, including undo, reassign and archive', async () => {
  const { app, call, change, read, tasks, events, json } = await setup();
  const ledger = () => app.db.query('SELECT * FROM tasks_events').all();
  const before = ledger();
  await change({ op: 'issue', fields: { title: '__linked_fixture__', status: 'doing', due: today, assignee: nora } });
  expect(await tasks()).toMatchObject([{ done: false, project: '/projects/ZZTEST-1' }]);
  expect(await tasks('Leo')).toEqual([]);
  expect(await events()).toMatchObject([
    { all_day: true, start_date: today, end_date: tomorrow, project: '/projects/ZZTEST-1' },
  ]);
  const home = (await json('/api/home')).widgets;
  expect(home.projects.open).toBe(1);
  expect(home.calendar.events.some((e: { id: string }) => e.id === issue)).toBeTrue();
  expect(home.tasks.items.some((e: { id: string }) => e.id === issue)).toBeTrue();
  const mark = (who: string, done: boolean) =>
    call(who, '/api/m/tasks/marks', 'POST', { task_id: issue, done, day: today });
  expect((await mark('Leo', true)).status).toBe(400);
  expect((await mark('Nora', true)).status).toBe(200);
  expect(read().issues[0]!.status).toBe('done');
  expect(await events()).toEqual([]);
  expect(await tasks()).toMatchObject([{ done: true }]);
  expect((await mark('Nora', false)).status).toBe(200);
  expect(read().issues[0]!.status).toBe('doing');
  expect(ledger()).toEqual(before);
  await change({ op: 'issue', number: 1, fields: { assignee: userId('Maya'), due: tomorrow, start: tomorrow } });
  expect(await events()).toMatchObject([{ start_date: tomorrow }]);
  expect(await tasks()).toEqual([]);
  expect(await tasks('Maya')).toEqual([]);
  setSystemTime(new Date(tomorrow + 'T16:00:00Z'));
  expect(await tasks('Maya')).toHaveLength(1);
  await change({ op: 'issue', number: 1, fields: { status: 'done' } });
  expect(await tasks('Maya')).toMatchObject([{ done: true }]);
  await change({ op: 'issue', number: 1, fields: { status: 'todo', archived: true } });
  expect(await tasks('Maya')).toEqual([]);
  expect(await events()).toEqual([]);
  expect(app.db.query('SELECT * FROM calendar_events WHERE id=?').get(issue)).toBeNull();
});

test('a calendar and tasks token cannot infer or change issues without project scopes', async () => {
  const { app, change, read } = await setup();
  await change({ op: 'issue', fields: { title: '__scope_fixture__', assignee: nora, due: today } });
  const token = mintToken(
    app.db,
    '__scope_fixture__',
    ['core:read', 'tasks:read', 'tasks:write', 'calendar:read'],
    nora,
  ).token;
  const request = (route: string, body?: unknown) =>
    app.fetch(
      new Request('http://hearth.local' + route, {
        headers: { host: 'hearth.local', authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      }),
    );
  for (const route of [taskPath, range, '/api/home', '/api/m/calendar/today']) {
    const res = await request(route);
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain('__scope_fixture__');
  }
  expect((await request('/api/m/tasks/marks', { task_id: issue, done: true })).status).toBe(403);
  expect((await request('/api/m/projects/state')).status).toBe(403);
  expect(read().revision).toBe(2);
});

test('order and WIP constraints survive stale writes and invalid links without partial changes', async () => {
  const { read, change } = await setup();
  const columns = read().columns;
  columns[1]!.limit = 1;
  const config = { op: 'settings' as const, columns, name: '__settings_fixture__', archived: false };
  await change(config, 403);
  await change(config, 200, 'Sam');
  await change({ op: 'issue', fields: { title: '__first__', status: 'doing' } });
  await change({ op: 'issue', fields: { title: '__second__', blockedBy: [1], parent: 1 } });
  const before = read();
  await change({ op: 'issue', number: 2, fields: { status: 'doing' } }, 400);
  await change({ op: 'issue', number: 1, fields: { blockedBy: [2] } }, 400);
  await change({ op: 'issue', number: 1, fields: { parent: 2 } }, 400);
  await change({ op: 'issue', number: 1, fields: { due: '2026-02-29' } }, 400);
  await change({ op: 'issue', number: 1, fields: { links: ['javascript:alert(1)'] } }, 400);
  await change({ op: 'issue', number: 1, fields: { title: 'stale' } }, 409, 'Alex', 1);
  expect(read()).toEqual(before);
  await change({ op: 'issue', number: 1, fields: { status: 'todo' }, before: null });
  expect(read().issues.map((i) => i.number)).toEqual([2, 1]);
  await change({ op: 'issue', number: 1, fields: {}, before: 2 });
  expect(read().issues.map((i) => i.number)).toEqual([1, 2]);
});

test('sprint completion preserves delivered points, activity and unfinished work through restore', async () => {
  const { app, read, change } = await setup();
  await change({ op: 'sprint', input: { name: '__fixture_sprint__', goal: 'test', start: today, end: tomorrow } });
  const id = read().sprints[0]!.id;
  for (const n of [1, 2])
    await change({ op: 'issue', fields: { title: '__fixture__' + n, status: 'backlog', points: 3, sprint: id } });
  await change({ op: 'start', id });
  expect(read().issues.map((i) => i.status)).toEqual(['todo', 'todo']);
  await change({ op: 'comment', number: 1, text: '__fixture_comment__' });
  await change({ op: 'work', number: 1, text: '__fixture_work__', minutes: 35 });
  await change({ op: 'issue', number: 1, fields: { status: 'done' } });
  await change({ op: 'close', id });
  expect(read().issues[1]).toMatchObject({ status: 'backlog', sprint: null });
  expect(read().sprints[0]!.result).toEqual({ committed: 6, delivered: 3, completed: [1] });
  const files = exportBoards(app.db);
  const target = house().app.db;
  const people = peopleInDb(target);
  const row = JSON.parse(files[0]!.content!)[0];
  expect(() =>
    restoreBoards(
      target,
      [
        {
          path: files[0]!.path,
          content: JSON.stringify([row, { ...row, key: 'ZZOTHER', columns: row.columns.slice(1) }]),
        },
      ],
      people,
    ),
  ).toThrow('projects/boards.json');
  expect(target.query('SELECT * FROM projects_boards').all()).toEqual([]);
  restoreBoards(target, files, people);
  expect(exportBoards(target)).toEqual(files);
  expect(load(target, 'ZZTEST')).toEqual(read());
});

test('shared filters and bulk moves are durable and respect column limits atomically', async () => {
  const { app, change, read, json } = await setup();
  await change({
    op: 'filter',
    name: '__team_filter__',
    values: { query: 'fixture', who: nora, kind: '', priority: '', sprint: '', due: '', archived: false },
  });
  const columns = read().columns;
  columns[1]!.limit = 1;
  await change({ op: 'settings', name: '__bulk_fixture__', archived: false, columns }, 200, 'Sam');
  for (const n of [1, 2]) await change({ op: 'issue', fields: { title: '__bulk_fixture__' + n } });
  const before = read();
  await change({ op: 'bulk', numbers: [1, 2], fields: { status: 'doing' } }, 400);
  expect(read()).toEqual(before);
  await change({ op: 'bulk', numbers: [1, 2], fields: { assignee: nora } });
  expect(read().revision).toBe(before.revision + 1);
  const family = await json('/api/m/tasks/family', 'Sam');
  expect(
    family.lists.find((p: { id: string }) => p.id === nora).open.filter((i: { project?: string }) => i.project),
  ).toHaveLength(2);
  const target = house().app.db;
  restoreBoards(target, exportBoards(app.db), peopleInDb(target));
  expect(load(target, 'ZZTEST')).toEqual(read());
});
