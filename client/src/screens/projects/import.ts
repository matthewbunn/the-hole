import type { Board, Change } from '../../../../server/modules/projects/model.ts';
import type { ProjectsState } from '../../api.ts';

type Rows = Extract<Change, { op: 'import' }>['rows'];
// Jira repeats columns (especially Labels). Keep the column order, quoted
// line breaks and doubled quotes rather than collapsing each row into an object.
function csv(source: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    text = '',
    quoted = false,
    closed = false;
  source = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n';
  for (let n = 0; n < source.length; n++) {
    const c = source[n]!;
    if (quoted) {
      if (c !== '"') text += c;
      else if (source[n + 1] === '"') {
        text += '"';
        n++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === ',' || c === '\n') {
      row.push(text.trim());
      text = '';
      closed = false;
      if (row.length > 2000) throw Error('Too many columns');
      if (c === '\n') {
        if (row.some(Boolean)) rows.push(row);
        if (rows.length > 501) throw Error('Choose up to 500 issues per import');
        row = [];
      }
    } else if (closed || (c === '"' && text)) throw Error('Unexpected quote or text after a closing quote');
    else if (c === '"') quoted = true;
    else text += c;
  }
  if (quoted) throw Error('Unclosed quote in CSV');
  return rows;
}
function date(input: string) {
  if (!input) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(input)) return input;
  const parts = /^(\d{1,2})\/([a-z]{3})\/(\d{2}|\d{4})(?:\s+\d{1,2}:\d{2}(?:\s?[ap]m)?)?$/i.exec(input);
  if (!parts) throw Error('Use YYYY-MM-DD dates or 03/Feb/27');
  const month = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(parts[2]!.toLowerCase()) + 1;
  return [parts[3]!.padStart(4, '20'), String(month).padStart(2, '0'), parts[1]!.padStart(2, '0')].join('-');
}
const fold = (s: string) => s.toLowerCase();
export function previewCsv(input: string, board: Board, people: ProjectsState['people']) {
  const data = csv(input),
    header = data.shift()?.map(fold) ?? [];
  if (!header.includes('summary') || !header.some((h) => ['issue key', 'key'].includes(h)) || !data.length)
    throw Error('Include Issue key and Summary with at least one issue');
  const records = data.map((row, index) => {
    if (row.length !== header.length) throw Error('Check column count in record ' + (index + 1));
    const all = (key: string) => row.filter((cell, n) => cell && header[n] === key);
    const get = (...keys: string[]) => keys.map((k) => row[header.indexOf(k)]).find(Boolean) ?? '';
    return { all, get, key: get('issue key', 'key').toUpperCase() };
  });
  const ids = new Map<string, string>();
  const keys = new Set(board.issues.map((i) => i.external));
  for (const { key, get } of records) {
    if (!key || !get('summary')) throw Error('Every issue needs a key and summary');
    if (keys.has(key)) throw Error('Duplicate or previously imported key ' + key);
    keys.add(key);
    const id = get('issue id');
    if (id) {
      if (ids.has(id)) throw Error('Duplicate issue id ' + id);
      ids.set(id, key);
    }
  }
  const warnings = new Set<string>();
  const rows: Rows = records.map(({ key, get, all }) => {
    const parent = get('parent key', 'parent', 'epic link', 'custom field (epic link)').toUpperCase();
    const parentKey = ids.get(parent) ?? parent;
    if (parentKey && !keys.has(parentKey))
      throw Error('Unknown parent for ' + key + '. Include the parent or use its imported key.');
    const type = fold(get('issue type', 'type')).replace(/[- ]/g, '');
    const kind = (['Task', 'Bug', 'Epic', 'Story', 'Subtask'] as const).find((t) => fold(t) === type);
    if (type && !kind) warnings.add('Unknown issue type ' + type + ' becomes Task.');
    const urgency = fold(get('priority'));
    const priority = (['Lowest', 'Low', 'Medium', 'High', 'Highest'] as const).find((p) => fold(p) === urgency);
    if (urgency && !priority) warnings.add('Unknown priority ' + urgency + ' becomes Medium.');
    const stage = fold(get('status'));
    const aliases = new Map([
      ['open', 'todo'],
      ['closed', 'done'],
      ['resolved', 'done'],
      ['backlog', 'backlog'],
    ]);
    const status = board.columns.find((c) => fold(c.name) === stage || c.id === stage)?.id ?? aliases.get(stage);
    if (stage && !status) warnings.add('Unknown status ' + stage + ' becomes To do.');
    const name = fold(get('assignee'));
    const matches = people.filter(
      (p) => fold(p.name) === name && (p.keeper || !board.access || board.access.includes(p.id)),
    );
    if (name && matches.length !== 1) warnings.add('No unique member for ' + name + '. Left unassigned.');
    const releases = [...all('fix version/s'), ...all('fix version')];
    if (releases.length > 1) warnings.add('Only the first fix version is kept.');
    const points = Number(get('story points', 'custom field (story points)', 'custom field (story point estimate)'));
    if (!Number.isInteger(points) || points < 0 || points > 999)
      throw Error('Use whole story points from 0 to 999 for ' + key);
    return {
      key,
      parent: parentKey || null,
      fields: {
        title: get('summary'),
        description: get('description'),
        kind: kind ?? 'Task',
        priority: priority ?? 'Medium',
        status: status ?? 'todo',
        points,
        due: date(get('due date', 'duedate')),
        assignee: matches.length === 1 ? matches[0]!.id : null,
        release: releases[0] ?? '',
        labels: [
          ...new Set(
            all('labels')
              .flatMap((l) => l.split(/[,\s]+/))
              .filter(Boolean),
          ),
        ],
      },
    };
  });
  return { rows, warnings: [...warnings] };
}
