import { inbox, notify, nextDates, snapshot } from './tracking.ts';
import { z } from 'zod';
import { badRequest, HttpError, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { validDay } from '../../lib/restore.ts';
import { dayOf, shiftDay } from '../calendar/time.ts';

const title = z.string().trim().min(1).max(160);
const day = z.string().refine(validDay, 'Choose a real date');
const key = z.string().regex(/^[A-Z][A-Z0-9]{1,9}$/, 'Use 2–10 letters or digits, starting with a letter');
const id = z.string().regex(/^[a-z][a-z0-9_]{0,40}$/);
const number = z.int().positive();
const person = z.string().min(1);
const column = z.strictObject({ id, name: title.max(32), limit: z.int().min(0).max(999) });
const columns = z.array(column).min(2).max(12);
const sprintInput = z.strictObject({ name: title, goal: z.string().max(500), start: day, end: day });
const count = z.int().nonnegative();
const sample = z
  .strictObject({ day, total: count, open: count, points: count, remaining: count })
  .refine((v) => v.open <= v.total && v.remaining <= v.points);
const definitions = z
  .array(
    z.strictObject({
      id: z.string().regex(/^cf_[a-z0-9_]{1,35}$/),
      name: title.max(40).regex(/^[^"\\]+$/),
      type: z.enum(['text', 'number', 'date', 'choice']),
      choices: z.array(title.max(60)).max(40),
    }),
  )
  .max(24);
const sprint = sprintInput.extend({
  samples: z.array(sample).optional(),
  id,
  state: z.enum(['planned', 'active', 'closed']),
  result: z
    .strictObject({ committed: z.int().min(0), delivered: z.int().min(0), completed: z.array(number) })
    .nullable(),
});
const fields = z.strictObject({
  custom: z.record(z.string().regex(/^cf_[a-z0-9_]{1,35}$/), title.max(240)).optional(),
  repeat: z.enum(['daily', 'weekly', 'monthly']).nullable().optional(),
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
const externalKey = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9_]{0,63}-[1-9]\d{0,11}$/);
const issue = fields.extend({
  external: externalKey.optional(),
  anchor: z.int().min(1).max(31).optional(),
  next: number.optional(),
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
const access = z.array(person).max(200).nullable();
const rules = z
  .array(
    z.strictObject({
      name: title.max(64),
      enabled: z.boolean(),
      trigger: z.enum(['created', 'moved', 'commented']),
      status: id.nullable(),
      kind: fields.shape.kind.nullable(),
      priority: fields.shape.priority.nullable(),
      assignee: person.nullable(),
      addLabel: title.max(40).nullable(),
      dueIn: z.int().min(0).max(3650).nullable(),
    }),
  )
  .max(30);
export type Rule = z.infer<typeof rules>[number];

export const boardSchema = z.strictObject({
  definitions: definitions.default([]),
  inboxes: z
    .array(z.strictObject({ user: person, watching: z.array(number), unread: z.array(count).max(100) }))
    .optional(),
  access: access.default(null),
  rules: rules.default([]),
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

export const createSchema = z.strictObject({
  private: z.boolean().optional(),
  key: z.string().trim().toUpperCase().pipe(key),
  name: title,
});
const action = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('settings'),
    definitions: definitions.optional(),
    name: title,
    columns,
    archived: z.boolean(),
    access: access.optional(),
    rules: rules.optional(),
  }),
  z.strictObject({
    op: z.literal('import'),
    rows: z
      .array(
        z.strictObject({
          key: externalKey,
          parent: externalKey.nullable(),
          fields: fields
            .pick({
              title: true,
              kind: true,
              description: true,
              status: true,
              priority: true,
              due: true,
              assignee: true,
              labels: true,
              points: true,
              release: true,
            })
            .partial()
            .required({ title: true }),
        }),
      )
      .min(1)
      .max(500),
  }),
  z.strictObject({ op: z.literal('watch'), number, enabled: z.boolean() }),
  z.strictObject({ op: z.literal('seen'), number: number.optional() }),
  z.strictObject({ op: z.literal('attach'), number, name: title, data: z.string().max(6990508) }),
  z.strictObject({ op: z.literal('detach'), number, id }),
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
    key: input.key,
    name: input.name,
    access: input.private ? [] : null,
    rules: [],
    definitions: [],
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
  distinct(
    issues.flatMap((i) => (i.external ? [i.external] : [])),
    'source key',
  );
  if (board.access) distinct(board.access, 'member');
  distinct(
    board.rules.map((r) => r.name.toLowerCase()),
    'rule name',
  );
  for (const r of board.rules) {
    if (r.status && !statuses.has(r.status)) throw badRequest('Choose an existing workflow status for ' + r.name);
    if (!r.priority && !r.assignee && !r.addLabel && r.dueIn === null)
      throw badRequest('Choose an action for ' + r.name);
  }
  distinct(
    board.definitions.map((d) => d.id),
    'custom field',
  );
  distinct(
    board.definitions.map((d) => d.name.toLowerCase()),
    'field name',
  );
  for (const d of board.definitions) {
    if (d.type === 'choice' && !d.choices.length) throw badRequest('Add options for ' + d.name);
    distinct(
      d.choices.map((c) => c.toLowerCase()),
      'field option',
    );
  }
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
    if (i.repeat && !i.due) throw badRequest('Set a due date for repeating work');
    if (i.next && (!byNumber.has(i.next) || i.next <= i.number)) throw badRequest('Invalid next occurrence');
    for (const [id, value] of Object.entries(i.custom ?? {})) {
      const d = board.definitions.find((d) => d.id === id);
      if (!d) throw badRequest('Clear the field on all issues before removing it');
      if (
        d.type === 'number' &&
        (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(Number(value)))
      )
        throw badRequest('Enter a number for ' + d.name);
      if (d.type === 'date' && !validDay(value)) throw badRequest('Choose a date for ' + d.name);
      if (d.type === 'choice' && !d.choices.includes(value))
        throw badRequest('Keep or replace the option used on ' + board.key + '-' + i.number + ' for ' + d.name);
    }
    distinct(i.blockedBy, 'dependency');
  }
  distinct(
    (board.inboxes ?? []).map((e) => e.user),
    'inbox',
  );
  for (const entry of board.inboxes ?? []) {
    distinct(entry.watching, 'watch');
    if (entry.watching.some((n) => !byNumber.has(n)) || entry.unread.some((index) => !board.history[index]?.issue))
      throw badRequest('Invalid project notification');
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

// Local actions only. A matching rule never emits another trigger.
function automate(board: Board, item: Issue, trigger: Rule['trigger'], by: string, at: string, members: string[]) {
  if (item.archived) return;
  for (const rule of board.rules) {
    if (
      !rule.enabled ||
      rule.trigger !== trigger ||
      (rule.status && item.status !== rule.status) ||
      (rule.kind && item.kind !== rule.kind)
    )
      continue;
    const changes: string[] = [];
    if (rule.priority && item.priority !== rule.priority) {
      item.priority = rule.priority;
      changes.push('priority');
    }
    if (rule.assignee && item.assignee !== rule.assignee && members.includes(rule.assignee)) {
      item.assignee = rule.assignee;
      changes.push('assignee');
    }
    if (rule.addLabel && !item.labels.includes(rule.addLabel) && item.labels.length < 24) {
      item.labels.push(rule.addLabel);
      changes.push('label');
    }
    if (rule.dueIn !== null && !item.due) {
      const today = dayOf(Date.parse(at));
      item.due = shiftDay(item.start && item.start > today ? item.start : today, rule.dueIn);
      changes.push('due date');
    }
    if (changes.length)
      board.history.push({
        by,
        at,
        issue: item.number,
        type: 'change',
        minutes: 0,
        text: 'Rule · ' + rule.name + ' · ' + changes.join(', '),
      });
  }
}

export function changeBoard(board: Board, op: Change, by: string, members: string[]) {
  if (board.archived && op.op !== 'settings') throw new HttpError(409, 'Restore the project first');
  const at = now();
  if (op.op === 'watch' || op.op === 'seen') {
    if (op.number) issueOf(board, op.number);
    const entry = inbox(board, by);
    if (op.op === 'watch') {
      entry.watching = entry.watching.filter((n) => n !== op.number);
      if (op.enabled) entry.watching.push(op.number);
    } else entry.unread = entry.unread.filter((index) => op.number && board.history[index]?.issue !== op.number);
    return;
  }
  const from = board.history.length;
  snapshot(board, at, op.op === 'close');
  apply(board, op, by, members, at);
  snapshot(board, at);
  notify(board, from, members);
  checkBoard(board);
  board.revision++;
}

function apply(board: Board, op: Change, by: string, members: string[], at: string, importing = false) {
  function record(
    text: string,
    issue: number | null = null,
    type: 'change' | 'work' | 'comment' = 'change',
    minutes = 0,
  ) {
    board.history.push({ by, at, issue, text, type, minutes });
  }
  switch (op.op) {
    case 'attach':
    case 'detach':
      issueOf(board, op.number);
      record(op.op === 'attach' ? 'Attached ' + op.name : 'Removed attachment', op.number);
      break;
    case 'import': {
      const keys = new Map(board.issues.flatMap((i) => (i.external ? [[i.external, i.number] as const] : [])));
      let last = board.issues.reduce((largest, i) => Math.max(largest, i.number), 0);
      for (const row of op.rows) {
        if (keys.has(row.key)) throw badRequest('Already imported or duplicate key ' + row.key);
        keys.set(row.key, ++last);
      }

      for (const row of op.rows) {
        if (row.parent && !keys.has(row.parent)) throw badRequest('Unknown parent ' + row.parent + ' for ' + row.key);
        apply(
          board,
          { op: 'issue', fields: { ...row.fields, parent: row.parent ? keys.get(row.parent)! : null } },
          by,
          members,
          at,
          true,
        );
        board.issues.at(-1)!.external = row.key;
      }

      record('Imported ' + op.rows.length + ' issues');
      break;
    }
    case 'settings':
      if (op.definitions) {
        for (const field of op.definitions) {
          const current = board.definitions.find((d) => d.id === field.id);
          if (current && current.type !== field.type && board.issues.some((i) => i.custom?.[field.id]))
            throw badRequest('Clear values before changing the type of ' + current.name);
        }
        board.definitions = op.definitions;
      }
      if (op.access !== undefined) board.access = op.access;
      if (op.rules) {
        for (const rule of op.rules)
          if (rule.assignee && !members.includes(rule.assignee))
            throw badRequest('Choose a project member for ' + rule.name);
        board.rules = op.rules;
      }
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
        for (const i of scope)
          if (i.status === 'backlog') {
            i.status = 'todo';
            automate(board, i, 'moved', by, at, members);
          }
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
            automate(board, i, 'moved', by, at, members);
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

      for (const number of op.numbers) apply(board, { op: 'issue', number, fields: op.fields }, by, members, at);
      record('Bulk edit · ' + op.numbers.length + ' issues');
      break;
    }
    case 'comment':
    case 'work':
      issueOf(board, op.number);
      record(op.text, op.number, op.op, op.op === 'work' ? op.minutes : 0);
      if (op.op === 'comment') automate(board, issueOf(board, op.number), 'commented', by, at, members);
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
      if (item.repeat === 'monthly' && item.due) {
        if (old?.repeat !== 'monthly' || item.due !== old.due || !item.anchor) item.anchor = Number(item.due.slice(-2));
      } else delete item.anchor;
      if (item.repeat && old?.status === 'done' && item.status === 'done' && !old.repeat)
        throw badRequest('Reopen the issue to start a repeat');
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
      if (!old || changes.length || op.before !== undefined)
        record(
          !old ? 'Created ' + item.title : changes.length ? 'Updated ' + changes.join(', ') : 'Reordered issue',
          n,
        );
      if (!importing && (!old || old.status !== item.status))
        automate(board, item, old ? 'moved' : 'created', by, at, members);
      if (item.repeat && item.status === 'done' && old?.status !== 'done' && !item.next && !item.archived) {
        if (!item.due) throw badRequest('Set a due date for repeating work');
        const dates = nextDates(item, dayOf(Date.parse(at)));
        const limit = board.columns[0]!.limit;
        const full = limit && board.issues.filter((i) => !i.archived && i.status === 'todo').length >= limit;
        const copy = fields.strip().parse(item);
        apply(
          board,
          {
            op: 'issue',
            fields: {
              ...copy,
              ...dates,
              status: full ? 'backlog' : 'todo',
              sprint: null,
              blockedBy: [],
              assignee: item.assignee && members.includes(item.assignee) ? item.assignee : null,
              checklist: item.checklist.map((step) => ({ ...step, done: false })),
            },
          },
          by,
          members,
          at,
        );
        const next = board.issues.at(-1)!;
        if (item.anchor) next.anchor = item.anchor;
        item.next = next.number;
        record('Scheduled ' + board.key + '-' + next.number + ' for ' + next.due + (full ? ' in backlog' : ''), n);
        record('Repeats ' + board.key + '-' + n, next.number);
      }
      break;
    }
  }
}
