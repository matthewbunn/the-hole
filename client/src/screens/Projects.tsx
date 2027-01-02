import { useEffect, useRef, useState } from 'react';
import { api, isRefusal, type ProjectsState, type Person } from '../api.ts';
import type { Issue } from '../../../server/modules/projects/model.ts';
import { Editor, Settings, Modal, kinds, priorities, personName, type Submit } from './projects/Editor.tsx';
import { Notifications } from './projects/Tracking.tsx';
import { blocked, Reports, Sprints } from './projects/Planning.tsx';
import { searchIssues } from './projects/search.ts';
import '../projects.css';

type Popup = { type: 'new' | 'settings' } | { type: 'issue'; number?: number; status: string };
const tabs = ['Board', 'Backlog', 'Sprints', 'Reports'] as const;
const defaults = { query: '', who: '', kind: '', priority: '', sprint: '', due: '', archived: false };
function shortDate(day: string) {
  return new Date(day + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function Projects({ me, initial }: { me: Person; initial: string }) {
  const [fromCalendar, setDate] = useState(() => {
    const raw = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('due');
    return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : '';
  });
  const [key, choose] = useState(initial.split('-')[0] ?? '');
  const [state, setState] = useState<ProjectsState | null>(null);
  const [tab, setTab] = useState<(typeof tabs)[number]>('Board');
  const [popup, setPopup] = useState<Popup | null>(null);
  const [problem, setProblem] = useState('');
  const [filters, filter] = useState(defaults);
  const [more, expand] = useState(false);
  const [busy, lock] = useState(false);
  const [over, highlight] = useState('');
  const generation = useRef(0);
  const admin = me.role === 'admin';
  const board = state?.boards.find((b) => b.key === key) ?? state?.boards.find((b) => !b.archived) ?? state?.boards[0];
  const active = board?.issues.filter((i) => !i.archived) ?? [];

  function failed(error: unknown) {
    if (isRefusal(error) || (error instanceof Error && 'status' in error && error.status === 404)) {
      setState(null);
      setPopup(null);
    }
    setProblem(error instanceof Error ? error.message : 'Unable to reach Projects');
  }
  async function refresh(deepLink = false) {
    const token = ++generation.current;
    try {
      const data = await api.projects();
      if (token !== generation.current) return;
      setState(data);
      setProblem('');
      if (deepLink && initial.includes('-')) {
        const b = data.boards.find((b) => b.key === key);
        const item = b?.issues.find((i) => i.number === Number(initial.split('-')[1]));
        if (item && !b?.archived) open(item);
        else setProblem('This issue is unavailable or the project is archived.');
      }
    } catch (error) {
      if (token === generation.current) failed(error);
    }
  }
  useEffect(() => {
    void refresh(true);
    return () => {
      generation.current++;
    };
  }, []);
  useEffect(() => {
    if (popup || busy || problem) return;
    const onFocus = () => {
      if (!document.hidden) void refresh();
    };
    const timer = window.setInterval(onFocus, 30000);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [popup, busy, problem]);

  function show(p: Popup | null) {
    generation.current++;
    setProblem('');
    setPopup(p);
  }
  function open(item: Issue) {
    show({ type: 'issue', number: item.number, status: item.status });
  }
  function switchTo(code: string) {
    choose(code);
    setTab('Board');
    filter(defaults);
    expand(false);
    show(null);
  }
  async function write(request: () => Promise<ProjectsState>, stay = false) {
    if (busy) return false;
    generation.current++;
    lock(true);
    setProblem('');
    try {
      setState(await request());
      if (!stay) show(null);
      return true;
    } catch (error) {
      failed(error);
      return false;
    } finally {
      lock(false);
    }
  }
  const submit: Submit = async (action, stay) => {
    if (!board) return false;
    const saved = await write(() => api.updateProject(board.key, board.revision, action), stay);
    if (saved && action.op === 'issue' && !action.number) setDate('');
    return saved;
  };
  function drop(raw: string, status: string, before: number | null) {
    highlight('');
    const item = active.find((i) => raw === board?.key + '-' + i.number);
    if (!item || item.number === before) return;
    void submit({ op: 'issue', number: item.number, fields: { status }, before });
  }
  const alert = problem && !popup && (
    <p role="alert">
      {problem} <button onClick={() => void refresh()}>Refresh</button>
    </p>
  );
  if (!state) return <div className="pj">{alert || <p role="status">Opening projects…</p>}</div>;
  const current = state;
  const editing = popup?.type === 'issue' ? board?.issues.find((i) => i.number === popup.number) : undefined;
  const modal = popup && (
    <Modal
      title={
        popup.type === 'new'
          ? 'New project'
          : popup.type === 'settings'
            ? 'Project settings'
            : editing
              ? board?.key + '-' + editing.number
              : 'New issue'
      }
      busy={busy}
      problem={problem}
      close={() => {
        show(null);
        void refresh();
      }}
    >
      {popup.type === 'new' ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const code = String(data.get('code')).trim().toUpperCase();
            if (await write(() => api.createProject(String(data.get('name')), code, data.has('private'))))
              switchTo(code);
          }}
        >
          <label>
            Project name
            <input name="name" required maxLength={160} autoFocus placeholder="Workshop refit" />
          </label>
          <label>
            Project key
            <input name="code" required pattern="[a-zA-Z][a-zA-Z0-9]{1,9}" placeholder="WKS" maxLength={10} />
          </label>
          <p>
            Use 2 to 10 letters or digits, starting with a letter. By default the household can see and edit issues.
          </p>
          <label className="pj-check">
            <input name="private" type="checkbox" />
            Keepers only for now
          </label>
          <button className="pj-cta">Create project</button>
        </form>
      ) : (
        board &&
        (popup.type === 'settings' ? (
          <Settings state={state} board={board} submit={submit} />
        ) : popup.type === 'issue' ? (
          <Editor
            due={editing ? undefined : fromCalendar}
            board={board}
            state={state}
            item={editing}
            status={popup.status}
            submit={submit}
          />
        ) : null)
      )}
    </Modal>
  );
  if (!board)
    return (
      <div className="pj">
        {alert}
        <h1>Projects</h1>
        <section className="pj-paper">
          <h2>Start your first board</h2>
          <p>Assign issues to put them on personal task lists. Add due dates to see them on the household calendar.</p>
          {admin ? (
            <button className="pj-cta" onClick={() => show({ type: 'new' })}>
              ＋ New project
            </button>
          ) : (
            <p>A Keeper can create the first project.</p>
          )}
        </section>
        {modal}
      </div>
    );

  const search = searchIssues(board, state, filters.query);
  const visible = search.items.filter(
    (i) =>
      i.archived === filters.archived &&
      (!filters.who || (i.assignee ?? 'none') === filters.who) &&
      (!filters.kind || i.kind === filters.kind) &&
      (!filters.priority || i.priority === filters.priority) &&
      (!filters.sprint || (i.sprint ?? 'none') === filters.sprint) &&
      (!filters.due ||
        (filters.due === 'blocked' ? blocked(i, board) : i.due && i.due < state.today && i.status !== 'done')),
  );
  const columns = tab === 'Backlog' ? [{ id: 'backlog', name: 'Backlog', limit: 0 }] : board.columns;
  const matches = visible.filter((i) => columns.some((c) => c.id === i.status));
  const lane = (id: string, name: string, limit: number) => {
    const items = visible.filter((i) => i.status === id);
    return (
      <section
        className="pj-lane"
        key={id}
        data-over={over === id}
        onDragOver={(e) => {
          e.preventDefault();
          highlight(id);
        }}
        onDragLeave={() => highlight('')}
        onDrop={(e) => {
          e.preventDefault();
          drop(e.dataTransfer.getData('text/plain'), id, null);
        }}
      >
        <div className="pj-line">
          <h2>{name}</h2>
          <span>
            {items.length}
            {limit ? ' / ' + limit : ''}
          </span>
        </div>
        {items.map((i) => {
          const code = board.key + '-' + i.number;
          const done = i.status === 'done';
          const late = !done && i.due && i.due < current.today;
          return (
            <button
              key={code}
              className="pj-ticket"
              draggable={!i.archived && !search.sorted}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', code);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => highlight('')}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                drop(e.dataTransfer.getData('text/plain'), id, i.number);
              }}
              onClick={() => open(i)}
            >
              <span className="pj-line">
                <b>
                  {code}
                  {i.external && ' · ' + i.external}
                </b>
                <em>{!done && blocked(i, board) ? 'Blocked' : i.priority.startsWith('High') ? i.priority : i.kind}</em>
              </span>
              <strong>{i.title}</strong>
              {(i.labels.length > 0 || i.points > 0 || i.checklist.length > 0) && (
                <span className="pj-meta">
                  {[
                    ...i.labels,
                    i.points ? i.points + ' pts' : '',
                    i.checklist.length
                      ? '✓ ' + i.checklist.filter((s) => s.done).length + '/' + i.checklist.length
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
              <span className="pj-line pj-foot">
                {personName(current, i.assignee)}
                <span>{done ? '✓ Done' : i.due ? (late ? 'Late ' : 'Due ') + shortDate(i.due) : ''}</span>
              </span>
            </button>
          );
        })}
        {!filters.archived && (
          <button className="pj-add" onClick={() => show({ type: 'issue', status: id })}>
            ＋ Add issue
          </button>
        )}
        {filters.archived && !items.length && <p>No archived issues</p>}
      </section>
    );
  };
  return (
    <div className="pj">
      <div className="pj-line">
        <small>Projects &nbsp; / &nbsp; {board.key}</small>
        {admin && (
          <button className="pj-config" onClick={() => show({ type: 'settings' })}>
            Settings
          </button>
        )}
      </div>
      <div className="pj-line">
        <h1>
          <select
            aria-label="Project"
            value={board.key}
            onChange={(e) => (e.target.value === '+' ? show({ type: 'new' }) : switchTo(e.target.value))}
          >
            {state.boards.map((b) => (
              <option key={b.key} value={b.key}>
                {b.name}
                {b.inboxes?.[0]?.unread.length ? ' (' + b.inboxes[0].unread.length + ' unread)' : ''}
                {b.archived ? ' (archived)' : ''}
              </option>
            ))}
            {admin && <option value="+">＋ New project</option>}
          </select>
        </h1>
        {!board.archived && (
          <button
            className="pj-cta"
            onClick={() => show({ type: 'issue', status: tab === 'Backlog' ? 'backlog' : 'todo' })}
          >
            ＋ Issue
          </button>
        )}
      </div>
      {alert}
      {fromCalendar && (
        <p>
          Choose the project, then add an issue due {fromCalendar}. <button onClick={() => setDate('')}>Dismiss</button>
        </p>
      )}
      {board.archived ? (
        <p>Archived project. A Keeper can restore it in Settings.</p>
      ) : (
        <>
          <nav aria-label="Project views">
            {tabs.map((t) => (
              <button key={t} aria-pressed={t === tab} onClick={() => setTab(t)}>
                {t}
              </button>
            ))}
          </nav>
          <fieldset disabled={busy}>
            <Notifications board={board} state={state} open={open} submit={submit} />
            {tab === 'Reports' ? (
              <Reports key={board.key} board={board} state={state} editIssue={open} />
            ) : tab === 'Sprints' ? (
              <Sprints board={board} submit={submit} open={open} />
            ) : (
              <>
                <div className="pj-tools">
                  <input
                    aria-label="Find an issue"
                    placeholder="Find an issue…"
                    maxLength={200}
                    type="search"
                    value={filters.query}
                    onChange={(e) => filter({ ...filters, query: e.target.value })}
                  />
                  <button
                    aria-pressed={filters.who === me.id}
                    onClick={() => filter({ ...filters, who: filters.who === me.id ? '' : me.id })}
                  >
                    Mine
                  </button>
                  <button aria-expanded={more} onClick={() => expand(!more)}>
                    Filters {more ? '⌃' : '⌄'}
                  </button>
                  <span>
                    {active.filter((i) => i.status === 'done').length} of {active.length} done
                  </span>
                </div>
                {search.error && <p role="alert">{search.error}</p>}
                {search.sorted && <p>Search order applies within each column. Clear sorting to drag cards.</p>}
                {more && (
                  <>
                    <details>
                      <summary>Advanced search</summary>
                      <p>
                        Start with jql: in the search box. Combine fields with AND, OR and parentheses. Quote names with
                        spaces.
                      </p>
                      <button
                        onClick={() =>
                          filter({
                            ...filters,
                            query: 'jql: assignee = currentUser() AND resolved IS EMPTY ORDER BY priority DESC',
                          })
                        }
                      >
                        Try my open issues by priority
                      </button>
                      <p>
                        Search key, external, summary, text, status, labels, type, priority, assignee, reporter, points,
                        sprint, fixVersion, parent, created, resolved, repeat, start or due. Put custom field names in
                        double quotes, such as <code>"Cost" &gt; 25</code>. For example,{' '}
                        <code>jql: due &lt;= 7d AND labels IN (home, shop)</code>.
                      </p>
                    </details>
                    <div className="pj-grid">
                      <label>
                        Assignee
                        <select value={filters.who} onChange={(e) => filter({ ...filters, who: e.target.value })}>
                          <option value="">Everyone</option>
                          <option value="none">Unassigned</option>
                          {state.people.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Type
                        <select value={filters.kind} onChange={(e) => filter({ ...filters, kind: e.target.value })}>
                          <option value="">All</option>
                          {kinds.map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Priority
                        <select
                          value={filters.priority}
                          onChange={(e) => filter({ ...filters, priority: e.target.value })}
                        >
                          <option value="">All</option>
                          {priorities.map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Sprint
                        <select value={filters.sprint} onChange={(e) => filter({ ...filters, sprint: e.target.value })}>
                          <option value="">All</option>
                          <option value="none">No sprint</option>
                          {board.sprints.map((s) => (
                            <option value={s.id} key={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Attention
                        <select value={filters.due} onChange={(e) => filter({ ...filters, due: e.target.value })}>
                          <option value="">All</option>
                          <option value="late">Overdue</option>
                          <option value="blocked">Blocked</option>
                        </select>
                      </label>
                      <label className="pj-check">
                        <input
                          type="checkbox"
                          checked={filters.archived}
                          onChange={(e) => filter({ ...filters, archived: e.target.checked })}
                        />{' '}
                        Archived only
                      </label>
                    </div>
                    <div className="pj-row">
                      <label>
                        Shared filters
                        <select
                          value=""
                          onChange={(e) => {
                            const saved = board.filters.find((f) => f.name === e.target.value);
                            if (saved) filter(saved.values);
                          }}
                        >
                          <option value="">Apply a filter…</option>
                          {board.filters.map((f) => (
                            <option key={f.name}>{f.name}</option>
                          ))}
                        </select>
                      </label>
                      <button
                        disabled={!!search.error}
                        onClick={() => {
                          const name = window.prompt('Save this filter for everyone as…')?.trim();
                          if (
                            name &&
                            (!board.filters.some((f) => f.name === name) ||
                              window.confirm('Replace this shared filter?'))
                          )
                            void submit({ op: 'filter', name, values: filters });
                        }}
                      >
                        Save filter
                      </button>
                    </div>
                    {board.filters.map((f) => (
                      <button
                        key={f.name}
                        className="pj-config"
                        onClick={() => {
                          if (window.confirm('Remove this shared filter?'))
                            void submit({ op: 'filter', name: f.name, values: null });
                        }}
                      >
                        Remove {f.name} ×&nbsp;
                      </button>
                    ))}
                    {matches.length > 0 && matches.length <= 100 && (
                      <details key={board.key + tab}>
                        <summary>Bulk edit {matches.length} matching issues</summary>
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const form = e.currentTarget;
                            const data = new FormData(form);
                            const status = String(data.get('status') || '');
                            const assignee = String(data.get('assignee') || '');
                            const sprint = String(data.get('sprint') || '');
                            const fields = {
                              ...(status ? { status } : {}),
                              ...(assignee ? { assignee: assignee === 'none' ? null : assignee } : {}),
                              ...(sprint ? { sprint: sprint === 'none' ? null : sprint } : {}),
                            };
                            if (
                              window.confirm('Apply these changes to all ' + matches.length + ' matching issues?') &&
                              (await submit({ op: 'bulk', numbers: matches.map((i) => i.number), fields }))
                            )
                              form.reset();
                          }}
                        >
                          <div className="pj-grid">
                            <label>
                              Move to
                              <select name="status">
                                <option value="">Keep status</option>
                                <option value="backlog">Backlog</option>
                                {board.columns.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Assign to
                              <select name="assignee">
                                <option value="">Keep assignee</option>
                                <option value="none">Unassigned</option>
                                {state.people
                                  .filter((p) => p.keeper || !board.access || board.access.includes(p.id))
                                  .map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name}
                                    </option>
                                  ))}
                              </select>
                            </label>
                            <label>
                              Set sprint
                              <select name="sprint">
                                <option value="">Keep sprint</option>
                                <option value="none">No sprint</option>
                                {board.sprints
                                  .filter((s) => s.state !== 'closed')
                                  .map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.name}
                                    </option>
                                  ))}
                              </select>
                            </label>
                          </div>
                          <button>Apply to {matches.length} issues</button>
                        </form>
                      </details>
                    )}
                  </>
                )}
                {Object.values(filters).some(Boolean) && (
                  <button className="pj-config" onClick={() => filter(defaults)}>
                    Clear filters · {matches.length} shown
                  </button>
                )}
                <div className="pj-lanes" data-list={tab === 'Backlog'}>
                  {columns.map((c) => lane(c.id, c.name, c.limit))}
                </div>
              </>
            )}
          </fieldset>
        </>
      )}
      {modal}
    </div>
  );
}
