import { z } from 'zod';
import { badRequest, HttpError, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { validDay } from '../../lib/restore.ts';
import { dayOf } from '../calendar/time.ts';

const title = z.string().trim().min(1).max(160);
const day = z.string().refine(validDay, 'Choose a real date');
const key = z.string().regex(/^[A-Z][A-Z0-9]{1,9}$/, 'Use 2–10 letters or digits, starting with a letter');
const id = z.string().regex(/^[a-z][a-z0-9_]{0,40}$/);
const number = z.int().positive();
const person = z.string().min(1);
const column = z.strictObject({ id, name: title.max(32), limit: z.int().min(0).max(999) });
const columns = z.array(column).min(2).max(12);
const sprintInput = z.strictObject({ name: title, goal: z.string().max(500), start: day, end: day });
const sprint = sprintInput.extend({
  id,
  state: z.enum(['planned', 'active', 'closed']),
  result: z
    .strictObject({ committed: z.int().min(0), delivered: z.int().min(0), completed: z.array(number) })
    .nullable(),
});
const fields = z.strictObject({
  title,
  description: z.string().max(12000),
  kind: z.enum(['Epic', 'Story', 'Task', 'Bug', 'Subtask']),
  priority: z.enum(['Lowest', 'Low', 'Medium', 'High', 'Highest']),
  status: id,
  assignee: person.nullable(),
  due: day.nullable(),
  start: day.nullable(),
  points: z.int().min(0).max(999),
  estimate: z.int().min(0).max(1000000),
  labels: z.array(title.max(40)).max(24),
  release: z.string().trim().max(80),
  parent: number.nullable(),
  blockedBy: z.array(number).max(100),
  sprint: id.nullable(),
  archived: z.boolean(),
  checklist: z.array(z.strictObject({ name: title, done: z.boolean() })).max(60),
  links: z.array(z.url({ protocol: /^https?$/ }).max(2000)).max(30),
});
const issue = fields.extend({
  number,
  reporter: person,
  created: z.iso.datetime(),
  finished: day.nullable(),
  resume: id.nullable(),
});
const history = z.strictObject({
  by: person,
  at: z.iso.datetime(),
  issue: number.nullable(),
  text: z.string().min(1).max(6000),
  type: z.enum(['change', 'comment', 'work']),
  minutes: z.int().min(0).max(1440),
});
const filter = z.strictObject({
  query: z.string().max(200),
  who: z.string().max(160),
  kind: z.string().max(20),
  priority: z.string().max(20),
  sprint: z.string().max(50),
  due: z.string().max(15),
  archived: z.boolean(),
});
export const boardSchema = z.strictObject({
  filters: z.array(z.strictObject({ name: title.max(48), values: filter })).max(40),
  key,
  name: title,
  revision: number,
  archived: z.boolean(),
  columns,
  sprints: z.array(sprint),
  issues: z.array(issue),
  history: z.array(history),
});
export type Board = z.infer<typeof boardSchema>;
export type Issue = z.infer<typeof issue>;
export type Fields = z.infer<typeof fields>;

export const createSchema = z.strictObject({ key: z.string().trim().toUpperCase().pipe(key), name: title });
const action = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('settings'), name: title, columns, archived: z.boolean() }),
  z.strictObject({ op: z.literal('sprint'), input: sprintInput }),
  z.strictObject({ op: z.literal('start'), id }),
  z.strictObject({ op: z.literal('close'), id }),
  z.strictObject({
    op: z.literal('issue'),
    number: number.optional(),
    fields: fields.partial(),
    before: number.nullable().optional(),
  }),
  z.strictObject({ op: z.literal('filter'), name: title.max(48), values: filter.nullable() }),
  z.strictObject({
    op: z.literal('bulk'),
    numbers: z.array(number).min(1).max(100),
    fields: fields
      .pick({ assignee: true, status: true, priority: true, sprint: true, archived: true })
      .partial()
      .refine((f) => Object.keys(f).length > 0, 'Choose a bulk change'),
  }),
  z.strictObject({ op: z.literal('comment'), number, text: z.string().trim().min(1).max(6000) }),
  z.strictObject({ op: z.literal('work'), number, text: title, minutes: z.int().min(1).max(1440) }),
]);
export const changeSchema = z.strictObject({ revision: number, action });
export type Change = z.infer<typeof action>;

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const problem = parsed.error.issues[0]!;
  throw badRequest([problem.path.join('.'), problem.message].filter(Boolean).join(' · '));
}

export function newBoard(input: z.infer<typeof createSchema>, by: string): Board {
  return {
    ...input,
    revision: 1,
    archived: false,
    columns: [
      { id: 'todo', name: 'To do', limit: 0 },
      { id: 'doing', name: 'In progress', limit: 0 },
      { id: 'waiting', name: 'Waiting', limit: 0 },
      { id: 'done', name: 'Done', limit: 0 },
    ],
    filters: [],
    issues: [],
    sprints: [],
    history: [{ by, at: now(), issue: null, type: 'change', minutes: 0, text: 'Created project' }],
  };
}

function distinct(values: (string | number)[], what: string) {
  if (new Set(values).size !== values.length) throw badRequest('Duplicate ' + what);
}

// Validate the same invariants for user edits and for a restored export.
export function checkBoard(board: Board) {
  const { columns, issues, sprints } = board;
  distinct(
    board.filters.map((f) => f.name),
    'filter',
  );
  distinct(
    columns.map((c) => c.id),
    'column',
  );
  distinct(
    columns.map((c) => c.name.toLowerCase()),
    'column name',
  );
  if (columns[0]?.id !== 'todo' || columns.at(-1)?.id !== 'done' || columns.some((c) => c.id === 'backlog'))
    throw badRequest('Keep To do first and Done last');
  const statuses = new Set(['backlog', ...columns.map((c) => c.id)]);
  const byNumber = new Map(issues.map((i) => [i.number, i]));
  distinct(
    issues.map((i) => i.number),
    'issue number',
  );
  distinct(
    sprints.map((s) => s.id),
    'sprint',
  );
  if (sprints.filter((s) => s.state === 'active').length > 1) throw badRequest('Finish the active sprint first');
  for (const s of sprints) {
    if (s.start > s.end) throw badRequest('Sprint ends before it starts');
    if ((s.state === 'closed') !== !!s.result || s.result?.completed.some((n) => !byNumber.has(n)))
      throw badRequest('Invalid sprint result');
  }
  for (const c of columns) {
    if (c.limit && issues.filter((i) => !i.archived && i.status === c.id).length > c.limit)
      throw badRequest(c.name + ' has reached its work limit');
  }
  for (const i of issues) {
    if (!statuses.has(i.status)) throw badRequest('Move all issues out of a column before removing it');
    if ((i.status === 'done') !== !!i.finished) throw badRequest('Invalid completion date');
    if (i.start && i.due && i.start > i.due) throw badRequest('Due date is before the start');
    if (i.sprint && !sprints.some((s) => s.id === i.sprint)) throw badRequest('Unknown sprint');
    if (i.kind === 'Subtask' && !i.parent) throw badRequest('Choose a parent issue');
    distinct(i.blockedBy, 'dependency');
  }
  for (const event of board.history)
    if (event.issue && !byNumber.has(event.issue)) throw badRequest('Unknown history item');
  // Hierarchy and dependency are independent directed graphs.
  for (const edges of [(i: Issue) => (i.parent ? [i.parent] : []), (i: Issue) => i.blockedBy]) {
    const checked = new Set<number>(),
      path = new Set<number>();
    function visit(n: number) {
      if (checked.has(n)) return;
      if (path.has(n)) throw badRequest('That would create a circular link');
      const item = byNumber.get(n);
      if (!item) throw badRequest('Linked issue does not exist in this project');
      path.add(n);
      for (const link of edges(item)) visit(link);
      path.delete(n);
      checked.add(n);
    }
    for (const i of issues) visit(i.number);
  }
}

export function issueOf(board: Board, number: number): Issue {
  const issue = board.issues.find((i) => i.number === number);
  if (!issue) throw notFound('Issue not found');
  return issue;
}

export function changeBoard(board: Board, op: Change, by: string, members: string[]) {
  if (board.archived && op.op !== 'settings') throw new HttpError(409, 'Restore the project first');
  const at = now();
  function record(
    text: string,
    issue: number | null = null,
    type: 'change' | 'work' | 'comment' = 'change',
    minutes = 0,
  ) {
    board.history.push({ by, at, issue, text, type, minutes });
  }
  switch (op.op) {
    case 'settings':
      board.columns = op.columns;
      board.name = op.name;
      board.archived = op.archived;
      for (const item of board.issues)
        if (item.resume && !op.columns.some((c) => c.id === item.resume)) item.resume = 'todo';
      record(op.archived ? 'Archived project' : 'Updated project settings');
      break;
    case 'sprint':
      board.sprints.push({ ...op.input, id: rid('sprint'), state: 'planned', result: null });
      record('Planned ' + op.input.name);
      break;
    case 'start':
    case 'close': {
      const sprint = board.sprints.find((s) => s.id === op.id);
      if (!sprint || sprint.state !== (op.op === 'start' ? 'planned' : 'active'))
        throw badRequest('Choose a valid sprint');
      const scope = board.issues.filter((i) => i.sprint === sprint.id && !i.archived);
      if (op.op === 'start') {
        sprint.state = 'active';
        for (const i of scope) if (i.status === 'backlog') i.status = 'todo';
        record('Started ' + sprint.name);
      } else {
        sprint.state = 'closed';
        const done = scope.filter((i) => i.status === 'done');
        const points = (rows: Issue[]) => rows.reduce((sum, i) => sum + i.points, 0);
        sprint.result = { committed: points(scope), delivered: points(done), completed: done.map((i) => i.number) };
        for (const i of scope)
          if (i.status !== 'done') {
            i.sprint = null;
            i.status = 'backlog';
          }
        record('Closed ' + sprint.name + ' · ' + done.length + ' of ' + scope.length + ' done');
      }
      break;
    }
    case 'filter': {
      if (op.values && op.values.who && op.values.who !== 'none' && !members.includes(op.values.who))
        throw badRequest('Choose an active assignee');
      board.filters = board.filters.filter((f) => f.name !== op.name);
      if (op.values) board.filters.push({ name: op.name, values: op.values });
      if (board.filters.length > 40) throw badRequest('Remove a saved filter first');
      record((op.values ? 'Saved filter ' : 'Removed filter ') + op.name);
      break;
    }
    case 'bulk': {
      // The route saves only after every change succeeds, under one revision.
      distinct(op.numbers, 'issue');
      const before = board.revision;
      for (const number of op.numbers) changeBoard(board, { op: 'issue', number, fields: op.fields }, by, members);
      board.revision = before;
      record('Bulk edit · ' + op.numbers.length + ' issues');
      break;
    }
    case 'comment':
    case 'work':
      issueOf(board, op.number);
      record(op.text, op.number, op.op, op.op === 'work' ? op.minutes : 0);
      break;
    case 'issue': {
      const old = op.number ? issueOf(board, op.number) : null;
      const n = old?.number ?? board.issues.reduce((max, i) => Math.max(i.number, max), 0) + 1;
      const item = parse(issue, {
        kind: 'Task',
        priority: 'Medium',
        status: 'todo',
        description: '',
        assignee: null,
        due: null,
        start: null,
        points: 0,
        estimate: 0,
        labels: [],
        release: '',
        parent: null,
        blockedBy: [],
        sprint: null,
        archived: false,
        checklist: [],
        links: [],
        number: n,
        reporter: by,
        created: at,
        finished: null,
        resume: null,
        ...old,
        ...op.fields,
      });
      if (item.assignee && item.assignee !== old?.assignee && !members.includes(item.assignee))
        throw badRequest('Choose someone in the household');
      if (
        item.sprint &&
        item.sprint !== old?.sprint &&
        board.sprints.some((s) => s.id === item.sprint && s.state === 'closed')
      )
        throw badRequest('Choose an open sprint');
      if (item.status !== old?.status) {
        item.finished = item.status === 'done' ? dayOf(Date.parse(at)) : null;
        item.resume = item.finished ? (old?.status ?? 'todo') : null;
      }
      const changed = (Object.keys(op.fields) as (keyof Fields)[]).filter(
        (k) => JSON.stringify(old?.[k]) !== JSON.stringify(item[k]),
      );
      if (old) board.issues.splice(board.issues.indexOf(old), 1, item);
      else board.issues.push(item);
      if (op.before !== undefined) {
        if (op.before === n) throw badRequest('Choose another position');
        board.issues.splice(board.issues.indexOf(item), 1);
        const before = op.before ? issueOf(board, op.before) : null;
        if (before && before.status !== item.status) throw badRequest('Choose an issue in this column');
        board.issues.splice(before ? board.issues.indexOf(before) : board.issues.length, 0, item);
      }
      const label = (id: string) => board.columns.find((c) => c.id === id)?.name ?? 'Backlog';
      const changes = changed.map((k) => (k === 'status' && old ? label(old.status) + ' → ' + label(item.status) : k));
      record(!old ? 'Created ' + item.title : changes.length ? 'Updated ' + changes.join(', ') : 'Reordered issue', n);
      break;
    }
  }
  checkBoard(board);
  board.revision++;
}
