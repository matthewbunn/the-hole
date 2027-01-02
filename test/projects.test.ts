import { previewCsv } from '../client/src/screens/projects/import.ts';
import { searchIssues } from '../client/src/screens/projects/search.ts';
import type { Rule } from '../server/modules/projects/model.ts';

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

const stateUrl = '/api/m/projects/state';
const rule: Rule = {
  name: '__fixture_rule__',
  enabled: true,
  kind: 'Bug',
  trigger: 'created',
  status: null,
  assignee: nora,
  priority: 'Highest',
  dueIn: 0,
  addLabel: 'triage',
};

test('restricted access is applied to reads, writes, attachments, Home, Tasks, Calendar and restore', async () => {
  const { app, call, read, change, json, tasks, events } = await setup();
  await change({ op: 'issue', fields: { title: '__private_card__', assignee: nora, due: today } });
  const config = { op: 'settings' as const, name: read().name, columns: read().columns, archived: false, access: [] };
  await change(config, 403);
  await change(config, 200, 'Sam');
  const upload = {
    op: 'attach' as const,
    number: 1,
    name: '__fixture__.pdf',
    data: Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
  };
  const revision = read().revision;
  await change(upload, 404);
  await change({ ...upload, data: 'not a file' }, 400, 'Alex');
  await change({ ...upload, name: '../a.pdf' }, 400, 'Alex');
  await change({ ...upload, data: Buffer.from('<html>').toString('base64') }, 400, 'Alex');
  expect(read().revision).toBe(revision);
  await change(upload, 200, 'Sam');
  const state = await json(stateUrl, 'Sam');
  const id = state.files[0].id;
  const url = '/api/m/projects/files/' + id;
  expect((await call('Nora', url)).status).toBe(404);
  expect(await json(stateUrl)).toMatchObject({ boards: [], files: [] });
  expect(await tasks()).toEqual([]);
  expect(await events()).toEqual([]);
  expect(JSON.stringify(await json('/api/home'))).not.toContain('__private_card__');
  expect((await call('Nora', '/api/m/tasks/marks', 'POST', { task_id: issue, done: true, day: today })).status).toBe(
    403,
  );
  await change({ op: 'comment', number: 1, text: '__no_access__' }, 404);
  await change({ ...config, rules: [rule] }, 400, 'Alex');
  await change({ ...config, access: [nora], rules: [rule] }, 200, 'Alex');
  expect(await tasks()).toHaveLength(1);
  expect(await events()).toHaveLength(1);
  const file = await call('Nora', url);
  expect(file.headers.get('cache-control')).toContain('no-store');
  expect(file.headers.get('content-type')).toBe('application/pdf');
  expect(await file.text()).toBe('%PDF-1.4\n%%EOF');
  const target = house().app.db;
  const files = exportBoards(app.db);
  const damaged = files.map((f) =>
    f.path.endsWith('attachments.json') ? { ...f, content: f.content!.replace('"issue":1', '"issue":7') } : f,
  );
  expect(() => restoreBoards(target, damaged, peopleInDb(target))).toThrow('Orphaned');
  expect(target.query('SELECT * FROM projects_boards').all()).toEqual([]);
  restoreBoards(target, files, peopleInDb(target));
  expect(exportBoards(target)).toEqual(files);
  expect(load(target, 'ZZTEST')).toEqual(read());
  await change({ op: 'detach', id, number: 1 });
  expect((await call('Sam', url)).status).toBe(404);
});

test('rules affect the linked task and deadline, run on moves from Tasks and preserve explicit dates', async () => {
  const { call, change, read, events, tasks } = await setup();
  const rules: Rule[] = [
    rule,
    { ...rule, name: '__comment__', trigger: 'commented', priority: 'Low', dueIn: 7, addLabel: 'noted' },
    { ...rule, name: '__finish__', trigger: 'moved', status: 'done', addLabel: 'closed', priority: null },
    { ...rule, name: '__disabled__', enabled: false, addLabel: 'never' },
  ];
  await change({ op: 'settings', name: read().name, columns: read().columns, archived: false, rules }, 200, 'Sam');
  await change({ op: 'issue', fields: { title: '__bug__', kind: 'Bug' } });
  expect(read().issues[0]).toMatchObject({ assignee: nora, due: today, priority: 'Highest', labels: ['triage'] });
  expect(await tasks()).toHaveLength(1);
  expect(await events()).toHaveLength(1);
  await change({ op: 'comment', number: 1, text: '__note__' });
  expect(read().issues[0]).toMatchObject({ due: today, priority: 'Low', labels: ['triage', 'noted'] });
  expect((await call('Nora', '/api/m/tasks/marks', 'POST', { task_id: issue, day: today, done: true })).status).toBe(
    200,
  );
  expect(read().issues[0]!.labels).toContain('closed');
  expect(await events()).toEqual([]);
  expect(read().history.filter((h) => h.text.startsWith('Rule ·'))).toHaveLength(3);
  await change({ op: 'issue', fields: { title: '__other__' } });
  expect(read().issues[1]!.assignee).toBeNull();
});

test('Jira CSV handles repeated columns, quoted newlines and forward parent references atomically', async () => {
  const { read, change, json } = await setup();
  const { people } = await json(stateUrl);
  const csv =
    '\uFEFFIssue key,Issue id,Summary,Parent,Description,Labels,Labels,Issue Type,Status,Priority,Due Date,Assignee,Story Points\r\n' +
    'SRC-9,90,"Test, ""one""",10,"a\nb",red,blue,Sub-task,In progress,High,25/Oct/26,Nora,3\r\n' +
    'SRC-1,10,__epic__,,,,,Epic,Open,Low,,__unknown__,0';
  const { rows, warnings } = previewCsv(csv, read(), people);
  expect(warnings).toHaveLength(1);
  expect(rows[0]!.fields).toMatchObject({
    title: 'Test, "one"',
    labels: ['red', 'blue'],
    kind: 'Subtask',
    due: tomorrow,
    assignee: nora,
    description: 'a\nb',
    points: 3,
    status: 'doing',
  });
  const before = read();
  await change({ op: 'import', rows }, 403);
  await change({ op: 'import', rows: [rows[1]!, { ...rows[0]!, parent: 'SRC-99' }] }, 400, 'Sam');
  expect(read()).toEqual(before);
  await change({ op: 'import', rows }, 200, 'Sam');
  expect(read().issues[0]).toMatchObject({ external: 'SRC-9', parent: 2 });
  expect(read().revision).toBe(before.revision + 1);
  await change({ op: 'import', rows }, 400, 'Sam');
  expect(read().issues).toHaveLength(2);
  expect(() => previewCsv(csv, read(), people)).toThrow('Duplicate');
  expect(() => previewCsv('Key,Summary\nSRC-5,"open', read(), people)).toThrow('Unclosed quote');
});

test('local JQL supports nested predicates, dates, sorting, empty fields and errors', async () => {
  const { change, read, json } = await setup();
  await change({
    op: 'issue',
    fields: {
      title: '__one__',
      assignee: nora,
      due: tomorrow,
      priority: 'Low',
      labels: ['one'],
      points: 2,
      status: 'doing',
    },
  });
  await change({ op: 'issue', fields: { title: '__two__', priority: 'Highest', labels: ['two'], points: 10 } });
  const state = await json(stateUrl);
  const search = (q: string) => searchIssues(read(), state, 'jql: ' + q);
  const ids = (q: string) => search(q).items.map((i) => i.number);
  expect(ids('assignee != currentUser()')).toEqual([]);
  expect(ids('assignee NOT IN (currentUser()) OR assignee IS EMPTY')).toEqual([2]);
  expect(ids('assignee=currentUser() AND due > today() AND due <= 1d')).toEqual([1]);
  expect(ids('NOT (status="In progress" OR labels IN (a, one)) AND assignee IS EMPTY')).toEqual([2]);
  expect(ids('labels IN (one,two) ORDER BY priority DESC')).toEqual([2, 1]);
  expect(ids('points>=10 OR (text ~ one AND due IS NOT EMPTY) ORDER BY points ASC')).toEqual([1, 2]);
  for (const q of [
    '',
    'foo = 1',
    '__proto__ = 1',
    'status IN ()',
    '(labels = a',
    'labels ~ "oops',
    'summary = a extra',
  ])
    expect(search(q).error).toBeTruthy();
  expect(searchIssues(read(), state, '__one__').items).toHaveLength(1);
  expect(read().issues[0]!.number).toBe(1);
});

test('existing SQLite boards and backups without access metadata retain household visibility', async () => {
  const { app, json, read, change } = await setup();
  const [{ content, path }] = exportBoards(app.db) as [{ content: string; path: string }];
  const legacy = (board: object) => {
    const copy = { ...board } as Record<string, unknown>;
    delete copy.rules;
    delete copy.access;
    return copy;
  };
  app.db.query('UPDATE projects_boards SET data=? WHERE code=?').run(JSON.stringify(legacy(read())), 'ZZTEST');
  expect((await json(stateUrl)).boards[0]).toMatchObject({ access: null, rules: [] });
  const target = house().app.db;
  restoreBoards(target, [{ path, content: JSON.stringify([legacy(JSON.parse(content)[0])]) }], peopleInDb(target));
  expect(load(target, 'ZZTEST')).toEqual(read());
  await change({ op: 'issue', fields: { title: '__legacy__', assignee: nora } });
  expect(read().issues[0]!.assignee).toBe(nora);
});

test('typed custom fields validate, survive rename and cannot silently discard values', async () => {
  const { read, change, json } = await setup();
  const definitions = [
    { id: 'cf_budget', name: 'Part cost', type: 'number' as const, choices: [] },
    { id: 'cf_area', name: 'Area', type: 'choice' as const, choices: ['Shop', 'House'] },
    { id: 'cf_day', name: 'Inspect', type: 'date' as const, choices: [] },
  ];
  const config = { op: 'settings' as const, name: read().name, columns: read().columns, archived: false, definitions };
  await change(config, 403);
  await change(config, 200, 'Sam');
  const custom = { cf_budget: '100.50', cf_area: 'Shop', cf_day: tomorrow };
  for (const bad of [
    { cf_budget: '123a' },
    { cf_area: 'Hall' },
    { cf_day: '2026-02-29' },
    { cf_unknown: 'test' },
  ] as Record<string, string>[]) {
    await change({ op: 'issue', fields: { title: '__field__', custom: bad } }, 400);
  }
  await change({ op: 'issue', fields: { title: '__field__', custom } });
  await change({ ...config, definitions: [] }, 400, 'Sam');
  await change({ ...config, definitions: definitions.map((d) => ({ ...d, type: 'text' as const })) }, 400, 'Sam');
  definitions[0]!.name = 'Unit cost';
  await change(config, 200, 'Sam');
  expect(read().issues[0]!.custom).toEqual(custom);
  const state = await json(stateUrl);
  expect(searchIssues(read(), state, 'jql: "Unit cost" > 98 AND "Area" = Shop AND "Inspect" = 1d').items).toHaveLength(
    1,
  );
  expect(searchIssues(read(), state, 'jql: "Unit cost" < 98').items).toHaveLength(0);
  expect(searchIssues(read(), state, 'shop').items).toHaveLength(1);
});

test('sprint snapshots capture scope changes, task completion and reopening, then freeze at close', async () => {
  const { read, change, call, app } = await setup();
  await change({ op: 'sprint', input: { name: '__track__', goal: '', start: today, end: tomorrow } });
  const sprint = read().sprints[0]!.id;
  const samples = () => read().sprints[0]!.samples!;
  await change({ op: 'issue', fields: { title: '__first__', assignee: nora, sprint, points: 3 } });
  await change({ op: 'start', id: sprint });
  expect(samples()).toEqual([{ day: today, total: 1, open: 1, points: 3, remaining: 3 }]);
  await change({ op: 'issue', fields: { title: '__second__', sprint, points: 5 } });
  expect(samples().at(-1)).toMatchObject({ total: 2, remaining: 8 });
  for (const done of [true, false]) {
    expect((await call('Nora', '/api/m/tasks/marks', 'POST', { task_id: issue, done, day: today })).status).toBe(200);
    expect(samples().at(-1)!.remaining).toBe(done ? 5 : 8);
  }
  setSystemTime(new Date(tomorrow + 'T16:00:00Z'));
  await change({ op: 'bulk', fields: { status: 'done' }, numbers: [2] });
  await change({ op: 'close', id: sprint });
  const frozen = samples();
  expect(frozen.at(-1)).toMatchObject({ day: tomorrow, remaining: 3, open: 1 });
  await change({ op: 'issue', number: 2, fields: { points: 12, status: 'todo' } });
  expect(samples()).toEqual(frozen);
  const target = house().app.db;
  restoreBoards(target, exportBoards(app.db), peopleInDb(target));
  expect(load(target, 'ZZTEST')).toEqual(read());
});

test('monthly repeat from Tasks preserves month end, resets checklist, and does not duplicate after undo', async () => {
  const { read, change, call, json } = await setup();
  setSystemTime(new Date('2027-01-31T16:00:00Z'));
  await change({
    op: 'issue',
    fields: {
      title: '__repeat__',
      due: '2027-01-31',
      start: '2027-01-30',
      assignee: nora,
      repeat: 'monthly',
      checklist: [{ name: '__step__', done: true }],
    },
  });
  for (const done of [true, false, true])
    expect((await call('Nora', '/api/m/tasks/marks', 'POST', { task_id: issue, done, day: '2027-01-31' })).status).toBe(
      200,
    );
  expect(read().issues).toHaveLength(2);
  expect(read().issues[0]!.next).toBe(2);
  expect(read().issues[1]).toMatchObject({
    due: '2027-02-28',
    start: '2027-02-27',
    assignee: nora,
    status: 'todo',
    checklist: [{ name: '__step__', done: false }],
  });
  expect(JSON.stringify(await json(taskPath))).not.toContain('project:ZZTEST-2');
  expect(JSON.stringify(await json('/api/m/calendar/events?from=2027-02-27&to=2027-03-01'))).toContain(
    'project:ZZTEST-2',
  );
  setSystemTime(new Date('2027-02-27T16:00:00Z'));
  expect(JSON.stringify(await json(taskPath))).toContain('project:ZZTEST-2');
  await change({ op: 'issue', number: 2, fields: { status: 'done' } });
  expect(read().issues[2]!.due).toBe('2027-03-31');
});

test('overdue repeat skips missed weeks and respects work limits', async () => {
  const { read, change } = await setup();
  await change({ op: 'issue', fields: { title: '__repeat__', repeat: 'weekly' } }, 400);
  const columns = read().columns;
  columns[0]!.limit = 1;
  await change({ op: 'settings', name: read().name, columns, archived: false }, 200, 'Sam');
  await change({ op: 'issue', fields: { title: '__full__' } });
  await change({ op: 'issue', fields: { title: '__repeat__', repeat: 'weekly', due: '2026-10-03', status: 'doing' } });
  await change({ op: 'issue', number: 2, fields: { status: 'done' } });
  expect(read().issues[2]).toMatchObject({ due: '2026-10-31', start: '2026-10-31', status: 'backlog' });
});

test('notifications are per member, portable, and removed when project access is revoked', async () => {
  const { read, change, app, json } = await setup();
  const entry = async (who: string) => (await json(stateUrl, who)).boards[0].inboxes?.[0];
  await change({ op: 'issue', fields: { title: '__notice__', assignee: userId('Maya') } });
  expect((await entry('Maya')).unread).toHaveLength(1);
  expect(await entry('Nora')).toBeUndefined();
  const revision = read().revision;
  await change({ op: 'watch', number: 1, enabled: true }, 200, 'Leo');
  expect(read().revision).toBe(revision);
  await change({ op: 'comment', number: 1, text: '__comment__' });
  const leo = await entry('Leo');
  expect(leo.unread).toHaveLength(1);
  expect(leo.watching).toEqual([1]);
  expect((await entry('Maya')).unread).toHaveLength(2);
  expect((await json(stateUrl, 'Maya')).boards[0].inboxes).toHaveLength(1);
  await change({ op: 'seen', number: 1 }, 200, 'Maya');
  expect((await entry('Maya')).unread).toEqual([]);
  expect((await entry('Leo')).unread).toHaveLength(1);
  const target = house().app.db;
  restoreBoards(target, exportBoards(app.db), peopleInDb(target));
  expect(load(target, 'ZZTEST')).toEqual(read());
  await change(
    { op: 'settings', name: read().name, archived: false, columns: read().columns, access: [nora] },
    200,
    'Sam',
  );
  expect(read().inboxes).toEqual([]);
  await change({ op: 'watch', number: 1, enabled: true }, 404, 'Leo');
});
