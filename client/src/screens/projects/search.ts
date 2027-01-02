import type { Board, Issue } from '../../../../server/modules/projects/model.ts';
import type { ProjectsState } from '../../api.ts';

// A small, deliberately local subset of JQL. Parse once per search, without
// evaluating user code or sending the expression to SQLite.
type Test = (item: Issue) => boolean;
const fold = (value: string) => value.toLowerCase();
const priorities = ['lowest', 'low', 'medium', 'high', 'highest'];
type Source = (i: Issue) => string[];
const one =
  (get: (i: Issue) => string | number | null | undefined): Source =>
  (i) => {
    const v = get(i);
    return v == null || v === '' ? [] : [String(v)];
  };

export function searchIssues(board: Board, state: ProjectsState, query: string) {
  const plain = query.trim();
  if (!/^jql:/i.test(plain)) {
    const text = fold(plain);
    return {
      items: board.issues.filter((i) =>
        fold(
          [
            board.key + '-' + i.number,
            i.external,
            i.title,
            i.description,
            i.release,
            ...i.labels,
            ...Object.values(i.custom ?? {}),
          ].join(' '),
        ).includes(text),
      ),
      error: '',
      sorted: false,
    };
  }
  try {
    const input = plain.slice(4).trim();
    if (input.length > 200) throw new Error('Keep searches under 200 characters');
    const tokens: string[] = [];
    const lexer = /\s+|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|!=|!~|<=|>=|[=<>~(),]|[^\s=<>~!(),"'\\]+/gy;
    while (lexer.lastIndex < input.length) {
      const m = lexer.exec(input);
      if (!m) throw new Error('Check quotes and operators');
      if (m[0].trim()) tokens.push(m[0]);
    }
    let pos = 0;
    const peek = () => fold(tokens[pos] ?? '');
    function take() {
      const token = tokens[pos++];
      if (token === undefined) throw new Error('Incomplete search');
      return token;
    }
    function accept(word: string) {
      if (peek() !== word) return false;
      pos++;
      return true;
    }
    function expect(word: string) {
      if (!accept(word)) throw new Error('Expected ' + word);
    }
    const who = (id: string | null) => state.people.find((p) => p.id === id)?.name ?? id;
    const sources: Record<string, Source> = {
      key: one((i) => board.key + '-' + i.number),
      project: one(() => board.key),
      summary: one((i) => i.title),
      text: one((i) => i.title + ' ' + i.description),
      description: one((i) => i.description),
      labels: (i) => i.labels,
      status: one((i) => board.columns.find((c) => c.id === i.status)?.name ?? 'Backlog'),
      type: one((i) => i.kind),
      priority: one((i) => i.priority),
      due: one((i) => i.due),
      start: one((i) => i.start),
      created: one((i) => i.created.slice(0, 10)),
      resolved: one((i) => i.finished),
      assignee: one((i) => who(i.assignee)),
      reporter: one((i) => who(i.reporter)),
      points: one((i) => i.points),
      sprint: one((i) => board.sprints.find((s) => s.id === i.sprint)?.name),
      fixversion: one((i) => i.release),
      parent: one((i) => (i.parent ? board.key + '-' + i.parent : null)),
      repeat: one((i) => i.repeat),
      external: one((i) => i.external),
    };
    const numeric = new Set(['points']);
    const dates = new Set(['start', 'due', 'created', 'resolved']);
    for (const d of board.definitions) {
      const key = '"' + fold(d.name) + '"';
      sources[key] = one((i) => i.custom?.[d.id]);
      if (d.type === 'number') numeric.add(key);
      if (d.type === 'date') dates.add(key);
    }
    function field() {
      let name = fold(take());
      if (name === 'issuetype') name = 'type';
      if (name === 'duedate') name = 'due';
      if (!Object.hasOwn(sources, name)) throw new Error('Unknown field ' + name);
      const source = sources[name]!;
      const compare = (a: string, b: string) => {
        if (numeric.has(name)) return Number(a) - Number(b);
        if (name === 'priority') return priorities.indexOf(fold(a)) - priorities.indexOf(fold(b));
        return fold(a).localeCompare(fold(b), 'en', { numeric: true });
      };
      return { source, compare, name };
    }
    function value(name: string) {
      const t = take();
      if (/^['"]/.test(t)) return t.slice(1, -1).replace(/\\(.)/g, '$1');
      if (accept('(')) {
        expect(')');
        if (fold(t) === 'currentuser') return who(state.user)!;
        if (['startofday', 'today'].includes(fold(t))) return state.today;
        throw new Error('Unsupported function ' + t);
      }
      if (dates.has(name) && /^[+-]?\d{1,4}d$/i.test(t)) {
        const date = new Date(state.today + 'T00:00:00Z');
        date.setUTCDate(date.getUTCDate() + Number(t.slice(0, -1)));
        return date.toISOString().slice(0, 10);
      }
      if (/[=<>~!(),]/.test(t)) throw new Error('Expected a value for ' + name);
      return t;
    }
    function clause(): Test {
      if (accept('not')) {
        const test = clause();
        return (i) => !test(i);
      }
      if (accept('(')) {
        const test = or();
        expect(')');
        return test;
      }
      const { name, source, compare } = field();
      if (accept('is')) {
        const negate = accept('not');
        expect('empty');
        return (i) => (source(i).length === 0) !== negate;
      }
      const negate = accept('not');
      if (accept('in')) {
        expect('(');
        const choices = [value(name)];
        while (accept(',')) choices.push(value(name));
        expect(')');
        return (i) => {
          const values = source(i);
          return values.length > 0 && values.some((a) => choices.some((b) => fold(a) === fold(b))) !== negate;
        };
      }
      if (negate) throw new Error('Expected IN');
      const op = take();
      if (!['=', '!=', '~', '!~', '<', '>', '<=', '>='].includes(op))
        throw new Error('Expected a comparison after ' + name);
      const b = value(name);
      if (name === 'priority' && ['>', '<', '>=', '<='].includes(op) && !priorities.includes(fold(b)))
        throw new Error('Choose a priority from Lowest to Highest');
      if (numeric.has(name) && !Number.isFinite(Number(b))) throw new Error('Use a number for ' + name);
      return (i) => {
        const values = source(i);
        if (!values.length) return false;
        const found = values.some((a) => {
          if (op === '=' || op === '!=') return numeric.has(name) ? compare(a, b) === 0 : fold(a) === fold(b);
          if (op === '~' || op === '!~') return fold(a).includes(fold(b));
          const order = compare(a, b);
          return op === '<' ? order < 0 : op === '>' ? order > 0 : op === '<=' ? order <= 0 : order >= 0;
        });
        return op.startsWith('!') ? !found : found;
      };
    }
    function and(): Test {
      const terms = [clause()];
      while (accept('and')) terms.push(clause());
      return (i) => terms.every((t) => t(i));
    }
    function or(): Test {
      const terms = [and()];
      while (accept('or')) terms.push(and());
      return (i) => terms.some((t) => t(i));
    }
    const test = peek() === 'order' ? () => true : or();
    const items = board.issues.filter(test);
    const sorted = accept('order');
    if (sorted) {
      expect('by');
      const { source, compare } = field();
      const desc = accept('desc');
      if (!desc) accept('asc');
      items.sort((x, y) => {
        const a = source(x)[0],
          b = source(y)[0];
        if (!a || !b) return Number(!a) - Number(!b);
        return (desc ? -1 : 1) * compare(a, b);
      });
    }
    if (pos !== tokens.length) throw new Error('Unexpected word ' + peek() + '. Quote values with spaces.');
    return { items, error: '', sorted };
  } catch (error) {
    return { items: [], error: error instanceof Error ? error.message : 'Invalid query', sorted: false };
  }
}
