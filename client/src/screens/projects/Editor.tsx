import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CustomFields, CustomValues, Watch } from './Tracking.tsx';
import { Attachments, ImportIssues } from './Transfer.tsx';
import { placed } from '../../base.ts';
import type { ProjectsState, Change } from '../../api.ts';
import type { Board, Issue, Fields } from '../../../../server/modules/projects/model.ts';

export type Submit = (change: Change, stay?: boolean) => Promise<boolean>;
export const kinds = ['Task', 'Epic', 'Story', 'Bug', 'Subtask'] as const;
export const priorities = ['Highest', 'High', 'Medium', 'Low', 'Lowest'] as const;
export function personName(state: ProjectsState, id: string | null) {
  return !id ? 'Unassigned' : (state.people.find((p) => p.id === id)?.name ?? 'Former member');
}
export function Modal({
  title,
  close,
  children,
  busy,
  problem,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  busy: boolean;
  problem: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="pj-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-labelledby="pj-dialog-title"
    >
      <header>
        <div className="pj-line">
          <h2 id="pj-dialog-title">{title}</h2>
          <button disabled={busy} type="button" onClick={close}>
            Close
          </button>
        </div>
        {problem && <p role="alert">{problem}</p>}
      </header>
      <fieldset disabled={busy}>{children}</fieldset>
    </dialog>
  );
}

export function Settings({ board, state, submit }: { board: Board; state: ProjectsState; submit: Submit }) {
  const [dirty, setDirty] = useState(false);
  const [access, setAccess] = useState(
    board.access?.filter((id) => state.people.some((p) => p.id === id && !p.keeper)) ?? null,
  );
  const [definitions, setDefinitions] = useState(board.definitions);
  const [rules, setRules] = useState(board.rules);
  const members = state.people.filter((p) => p.keeper || !access || access.includes(p.id));
  const [columns, set] = useState(board.columns);
  function swap(index: number, step: number) {
    const copy = [...columns];
    [copy[index], copy[index + step]] = [copy[index + step]!, copy[index]!];
    set(copy);
  }
  return (
    <>
      <form
        onChange={() => setDirty(true)}
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void submit({
            op: 'settings',
            name: String(data.get('name')),
            columns,
            access,
            rules,
            definitions: definitions.map((d) => ({ ...d, choices: d.choices.map((c) => c.trim()).filter(Boolean) })),
            archived: data.has('archived'),
          });
        }}
      >
        <label>
          Project name
          <input name="name" defaultValue={board.name} required maxLength={160} />
        </label>
        <details>
          <summary>Project access · {access ? 'Restricted' : 'Household'}</summary>
          <label className="pj-check">
            <input
              type="checkbox"
              checked={access !== null}
              onChange={(e) => setAccess(e.target.checked ? [] : null)}
            />
            Limit to Keepers and selected members
          </label>
          {access &&
            state.people
              .filter((p) => !p.keeper)
              .map((p) => (
                <label className="pj-check" key={p.id}>
                  <input
                    type="checkbox"
                    checked={access.includes(p.id)}
                    onChange={(e) =>
                      setAccess(e.target.checked ? [...access, p.id] : access.filter((id) => id !== p.id))
                    }
                  />
                  {p.name}
                </label>
              ))}
          <p>
            Access covers attachments, Tasks, Home and Calendar. Removing access keeps past assignments on the board.
          </p>
        </details>
        <CustomFields values={definitions} set={setDefinitions} board={board} />
        <h3>Workflow</h3>
        <p>First is To do. Last is Done. Set a work limit of 0 for unlimited issues.</p>
        {columns.map((c, index) => (
          <div className="pj-row" key={c.id}>
            <label>
              Column
              <input
                value={c.name}
                required
                maxLength={32}
                onChange={(e) => set(columns.map((x) => (x === c ? { ...x, name: e.target.value } : x)))}
              />
            </label>
            <label>
              Limit
              <input
                type="number"
                min={0}
                max={999}
                required
                value={c.limit}
                onChange={(e) => set(columns.map((x) => (x === c ? { ...x, limit: Number(e.target.value) } : x)))}
              />
            </label>
            {index > 0 && index < columns.length - 1 && (
              <>
                <button
                  type="button"
                  aria-label="Move column left"
                  disabled={index === 1}
                  onClick={() => swap(index, -1)}
                >
                  ←
                </button>
                <button
                  type="button"
                  aria-label="Move column right"
                  disabled={index === columns.length - 2}
                  onClick={() => swap(index, 1)}
                >
                  →
                </button>
                <button type="button" aria-label="Remove column" onClick={() => set(columns.filter((x) => x !== c))}>
                  ×
                </button>
              </>
            )}
          </div>
        ))}
        <button
          type="button"
          disabled={columns.length >= 12}
          onClick={() =>
            set([...columns.slice(0, -1), { id: 'col_' + Date.now(), name: 'New column', limit: 0 }, columns.at(-1)!])
          }
        >
          ＋ Column
        </button>
        <details>
          <summary>
            Automation · {rules.length} {rules.length === 1 ? 'rule' : 'rules'}
          </summary>
          <p>
            Rules run once in order. Choose at least one action. A due date fills only when missing, counting from today
            or a later start date.
          </p>
          {rules.map((r, index) => {
            function update(patch: Partial<typeof r>) {
              setRules(rules.map((rule) => (rule === r ? { ...rule, ...patch } : rule)));
            }
            return (
              <section key={index}>
                <h3>Rule {index + 1}</h3>
                <label>
                  Rule name
                  <input required value={r.name} maxLength={64} onChange={(e) => update({ name: e.target.value })} />
                </label>
                <label className="pj-check">
                  <input type="checkbox" checked={r.enabled} onChange={(e) => update({ enabled: e.target.checked })} />
                  Enabled
                </label>
                <div className="pj-grid">
                  <label>
                    When
                    <select value={r.trigger} onChange={(e) => update({ trigger: e.target.value as typeof r.trigger })}>
                      <option value="created">Issue created</option>
                      <option value="moved">Status changed</option>
                      <option value="commented">Comment posted</option>
                    </select>
                  </label>
                  <label>
                    If type
                    <select
                      value={r.kind ?? ''}
                      onChange={(e) => update({ kind: (e.target.value || null) as typeof r.kind })}
                    >
                      <option value="">Any type</option>
                      {kinds.map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    If status
                    <select value={r.status ?? ''} onChange={(e) => update({ status: e.target.value || null })}>
                      <option value="">Any status</option>
                      <option value="backlog">Backlog</option>
                      {r.status && r.status !== 'backlog' && !columns.some((c) => c.id === r.status) && (
                        <option value={r.status}>Removed column</option>
                      )}
                      {columns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Set priority
                    <select
                      value={r.priority ?? ''}
                      onChange={(e) => update({ priority: (e.target.value || null) as typeof r.priority })}
                    >
                      <option value="">Keep priority</option>
                      {priorities.map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Assign to
                    <select value={r.assignee ?? ''} onChange={(e) => update({ assignee: e.target.value || null })}>
                      <option value="">Keep assignee</option>
                      {r.assignee && !members.some((p) => p.id === r.assignee) && (
                        <option value={r.assignee}>Unavailable</option>
                      )}
                      {members.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Due in days
                    <input
                      type="number"
                      min={0}
                      max={3650}
                      value={r.dueIn ?? ''}
                      onChange={(e) => update({ dueIn: e.target.value === '' ? null : Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    Add label
                    <input
                      maxLength={40}
                      pattern="[^,]+"
                      value={r.addLabel ?? ''}
                      onChange={(e) => update({ addLabel: e.target.value || null })}
                    />
                  </label>
                </div>
                <button type="button" onClick={() => setRules(rules.filter((rule) => rule !== r))}>
                  Remove rule
                </button>
              </section>
            );
          })}
          <button
            type="button"
            disabled={rules.length >= 30}
            onClick={() =>
              setRules([
                ...rules,
                {
                  name: '',
                  enabled: true,
                  trigger: 'created',
                  kind: null,
                  status: null,
                  priority: null,
                  assignee: null,
                  dueIn: null,
                  addLabel: null,
                },
              ])
            }
          >
            ＋ Rule
          </button>
        </details>
        <label className="pj-check">
          <input type="checkbox" name="archived" defaultChecked={board.archived} /> Archive project and hide its tasks
          and deadlines
        </label>
        <button className="pj-cta">Save settings</button>
      </form>
      {!board.archived &&
        (dirty || definitions !== board.definitions || columns !== board.columns || rules !== board.rules ? (
          <p>Save settings before importing a Jira CSV.</p>
        ) : (
          <ImportIssues board={board} state={state} submit={submit} />
        ))}
    </>
  );
}

export function Editor({
  board,
  state,
  item,
  status,
  submit,
  due,
}: {
  due?: string;
  board: Board;
  state: ProjectsState;
  item?: Issue;
  status: string;
  submit: Submit;
}) {
  const members = state.people.filter((p) => p.keeper || !board.access || board.access.includes(p.id));
  // Untouched fields follow comment rules while the editor stays open.
  const [draft, edit] = useState<Partial<Record<'assignee' | 'labels' | 'due' | 'priority', string>>>({});
  const [steps, setSteps] = useState(item?.checklist ?? []);
  const [column, setColumn] = useState(status);
  const others = board.issues.filter((i) => i !== item);
  const history = item ? board.history.filter((e) => e.issue === item.number).reverse() : [];
  const [copied, setCopied] = useState('');
  const href = '/projects/' + board.key + '-' + item?.number;
  const options = (rows: Issue[]) =>
    rows.map((i) => (
      <option key={i.number} value={i.number}>
        {board.key}-{i.number} · {i.title}
      </option>
    ));
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const value = (key: string) => String(data.get(key) ?? '');
          const fields: Fields = {
            title: value('title'),
            custom: board.definitions.length
              ? Object.fromEntries(
                  board.definitions.map((d) => [d.id, value(d.id).trim()] as const).filter(([, v]) => v),
                )
              : undefined,
            repeat: item?.next
              ? item.repeat
              : ((value('repeat') || (item?.repeat ? null : undefined)) as Fields['repeat']),
            description: value('description'),
            kind: value('kind') as Fields['kind'],
            priority: value('priority') as Fields['priority'],
            status: column,
            assignee: value('assignee') || null,
            due: value('due') || null,
            start: value('start') || null,
            sprint: value('sprint') || null,
            points: Number(value('points')),
            parent: Number(value('parent')) || null,
            blockedBy: data.getAll('blockedBy').map(Number),
            labels: value('labels')
              .split(',')
              .map((l) => l.trim())
              .filter(Boolean),
            estimate: Number(value('estimate')),
            release: value('release'),
            links: value('links').split(/\s+/).filter(Boolean),
            checklist: steps.filter((s) => s.name.trim()),
            archived: data.has('archived'),
          };
          const rank = value('rank');
          void submit({ op: 'issue', number: item?.number, fields, ...(rank ? { before: Number(rank) || null } : {}) });
        }}
      >
        <label>
          Summary
          <input name="title" defaultValue={item?.title} required maxLength={160} autoFocus />
        </label>
        <div className="pj-grid">
          <label>
            Status
            <select aria-label="Status" value={column} onChange={(e) => setColumn(e.target.value)}>
              <option value="backlog">Backlog</option>
              {board.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Assignee
            <select
              name="assignee"
              value={draft.assignee ?? item?.assignee ?? ''}
              onChange={(e) => edit({ ...draft, assignee: e.target.value })}
            >
              <option value="">Unassigned</option>
              {item?.assignee && !members.some((p) => p.id === item.assignee) && (
                <option value={item.assignee}>{personName(state, item.assignee)} · No access</option>
              )}
              {members.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Type
            <select name="kind" defaultValue={item?.kind ?? 'Task'}>
              {kinds.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select
              name="priority"
              value={draft.priority ?? item?.priority ?? 'Medium'}
              onChange={(e) => edit({ ...draft, priority: e.target.value })}
            >
              {priorities.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Start date
            <input type="date" name="start" defaultValue={item?.start ?? ''} />
          </label>
          <label>
            Due date
            <input
              type="date"
              name="due"
              value={draft.due ?? item?.due ?? due ?? ''}
              onChange={(e) => edit({ ...draft, due: e.target.value })}
            />
          </label>
          <label>
            Sprint
            <select name="sprint" defaultValue={item?.sprint ?? ''}>
              <option value="">No sprint</option>
              {board.sprints
                .filter((s) => s.state !== 'closed' || s.id === item?.sprint)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.state}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Story points
            <input type="number" name="points" min={0} max={999} defaultValue={item?.points ?? 0} />
          </label>
        </div>
        {item?.next ? (
          <p>
            Next occurrence ·{' '}
            <a href={'/projects/' + board.key + '-' + item.next}>
              {board.key}-{item.next}
            </a>
          </p>
        ) : (
          <details open={!!item?.repeat}>
            <summary>Repeat on completion</summary>
            <label>
              Repeat
              <select name="repeat" defaultValue={item?.repeat ?? ''}>
                <option value="">Never</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </label>
            <p>
              Choose a due date. Completing the issue schedules the next one, skipping missed dates. Reopening keeps the
              scheduled copy.
            </p>
          </details>
        )}
        <CustomValues board={board} item={item} />
        <label>
          Description
          <textarea rows={4} name="description" defaultValue={item?.description} maxLength={12000} />
        </label>
        <label>
          Labels, separated by commas
          <input
            name="labels"
            value={draft.labels ?? item?.labels.join(', ') ?? ''}
            onChange={(e) => edit({ ...draft, labels: e.target.value })}
          />
        </label>
        <details open={!!item?.parent || !!item?.blockedBy.length}>
          <summary>Hierarchy, dependencies and position</summary>
          <label>
            Parent issue
            <select name="parent" defaultValue={item?.parent ?? ''}>
              <option value="">None</option>
              {options(others)}
            </select>
          </label>
          {item &&
            others
              .filter((i) => i.parent === item.number)
              .map((i) => (
                <p key={i.number}>
                  Child · <a href={'/projects/' + board.key + '-' + i.number}>{i.title}</a>
                </p>
              ))}
          <label>
            Blocked by
            <select multiple name="blockedBy" defaultValue={item?.blockedBy.map(String) ?? []}>
              {options(others)}
            </select>
          </label>
          <label>
            Place before
            <select name="rank" key={column}>
              <option value="">Keep position</option>
              {options(others.filter((i) => !i.archived && i.status === column))}
              <option value="end">End of column</option>
            </select>
          </label>
        </details>
        <details open={!!steps.length}>
          <summary>
            Checklist · {steps.filter((s) => s.done).length}/{steps.length}
          </summary>
          {steps.map((step, index) => (
            <div className="pj-row" key={index}>
              <input
                aria-label={'Step ' + (index + 1) + ' done'}
                type="checkbox"
                checked={step.done}
                onChange={(e) => setSteps(steps.map((s) => (s === step ? { ...s, done: e.target.checked } : s)))}
              />
              <input
                aria-label={'Step ' + (index + 1)}
                value={step.name}
                maxLength={160}
                onChange={(e) => setSteps(steps.map((s) => (s === step ? { ...s, name: e.target.value } : s)))}
              />
              <button type="button" aria-label="Remove step" onClick={() => setSteps(steps.filter((s) => s !== step))}>
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            disabled={steps.length >= 60}
            onClick={() => setSteps([...steps, { name: '', done: false }])}
          >
            ＋ Step
          </button>
        </details>
        <details open={!!item?.links.length}>
          <summary>Release, estimate and links</summary>
          <label>
            Release
            <input name="release" defaultValue={item?.release} maxLength={80} />
          </label>
          <label>
            Estimate in minutes
            <input name="estimate" type="number" min={0} max={1000000} defaultValue={item?.estimate ?? 0} />
          </label>
          <label>
            Web links, one per line
            <textarea name="links" defaultValue={item?.links.join('\n')} />
          </label>
          {item?.links.map((link, i) => (
            <p key={i}>
              <a href={link} target="_blank" rel="noreferrer">
                {link}
              </a>
            </p>
          ))}
        </details>
        {item && (
          <label className="pj-check">
            <input type="checkbox" name="archived" defaultChecked={item.archived} /> Archive issue
          </label>
        )}
        <div className="pj-line">
          <button className="pj-cta">{item ? 'Save changes' : 'Create issue'}</button>
          {item && (
            <button
              type="button"
              onClick={async () => {
                const url = new URL(placed(href), window.location.origin).href;
                try {
                  await navigator.clipboard.writeText(url);
                  setCopied('Copied');
                } catch {
                  setCopied(url);
                }
              }}
            >
              Copy link
            </button>
          )}
        </div>
        {copied && <p role="status">{copied}</p>}
      </form>
      {item && (
        <>
          {item.external && <p>Imported from {item.external}</p>}
          <Attachments board={board} state={state} issue={item.number} submit={submit} />
          <Watch board={board} state={state} submit={submit} item={item} />
          <h3>Activity</h3>
          <p>
            Reported by {personName(state, item.reporter)} · {history.reduce((sum, e) => sum + e.minutes, 0)} min logged
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              const text = String(data.get('note')),
                minutes = Number(data.get('minutes'));
              if (
                await submit(
                  minutes
                    ? { op: 'work', number: item.number, text, minutes }
                    : { op: 'comment', number: item.number, text },
                  true,
                )
              )
                form.reset();
            }}
          >
            <label>
              Comment or work note
              <textarea name="note" required maxLength={6000} />
            </label>
            <div className="pj-row">
              <label>
                Minutes worked (optional)
                <input type="number" name="minutes" min={1} max={1440} />
              </label>
              <button>Post</button>
            </div>
          </form>
          {history.map((entry, index) => (
            <div className="pj-event" key={index}>
              <small>
                {personName(state, entry.by)} · {new Date(entry.at).toLocaleString()} · {entry.type}
              </small>
              <div>
                {entry.minutes ? entry.minutes + ' min · ' : ''}
                {entry.text}
              </div>
            </div>
          ))}
        </>
      )}
    </>
  );
}
