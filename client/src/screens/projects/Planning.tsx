import { Timeline, Burndown } from './Charts.tsx';
import type { Board, Issue } from '../../../../server/modules/projects/model.ts';
import type { ProjectsState } from '../../api.ts';
import { personName, type Submit } from './Editor.tsx';

function totals(items: Issue[]) {
  const done = items.filter((i) => i.status === 'done');
  const points = (rows: Issue[]) => rows.reduce((sum, i) => sum + i.points, 0);
  return (
    <div className="pj-progress">
      <progress value={done.length} max={items.length || 1} />
      {done.length}/{items.length} done · {points(done)}/{points(items)} points
    </div>
  );
}

export function Sprints({ board, submit, open }: { board: Board; submit: Submit; open: (item: Issue) => void }) {
  return (
    <div className="pj-stack">
      <form
        className="pj-paper"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          const get = (key: string) => String(data.get(key));
          if (
            await submit({
              op: 'sprint',
              input: { name: get('name'), goal: get('goal'), start: get('start'), end: get('end') },
            })
          )
            form.reset();
        }}
      >
        <h2>Plan a sprint</h2>
        <div className="pj-grid">
          <label>
            Sprint name
            <input required name="name" maxLength={160} />
          </label>
          <label>
            Goal
            <input name="goal" maxLength={500} />
          </label>
          <label>
            Starts
            <input name="start" type="date" required />
          </label>
          <label>
            Ends
            <input name="end" type="date" required />
          </label>
        </div>
        <button className="pj-cta">Plan sprint</button>
      </form>
      <p>
        Assign issues in the issue editor. Starting a sprint moves its backlog into To do. Closing it returns unfinished
        work to the backlog.
      </p>
      {[...board.sprints].reverse().map((s) => {
        const items = board.issues.filter((i) => i.sprint === s.id && !i.archived);
        return (
          <section className="pj-paper" key={s.id}>
            <div className="pj-line">
              <h2>{s.name}</h2>
              <b>{s.state}</b>
            </div>
            <p>
              {s.start} to {s.end} · {s.goal}
            </p>
            {s.result ? (
              <p>
                {s.result.completed.length} completed · {s.result.delivered}/{s.result.committed} points at close
              </p>
            ) : (
              totals(items)
            )}
            {items.map((i) => (
              <button className="pj-link" key={i.number} onClick={() => open(i)}>
                {board.key}-{i.number} · {i.title}
              </button>
            ))}
            {s.state !== 'closed' && (
              <button
                className="pj-cta"
                disabled={s.state === 'planned' && board.sprints.some((s) => s.state === 'active')}
                onClick={() => {
                  if (s.state === 'planned') void submit({ op: 'start', id: s.id });
                  else if (window.confirm('Close this sprint and return unfinished issues to the backlog?'))
                    void submit({ op: 'close', id: s.id });
                }}
              >
                {s.state === 'planned' ? 'Start sprint' : 'Close sprint'}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function Reports({
  board,
  state,
  editIssue,
}: {
  board: Board;
  state: ProjectsState;
  editIssue: (item: Issue) => void;
}) {
  const all = board.issues.filter((i) => !i.archived);
  const open = all.filter((i) => i.status !== 'done');
  const closed = board.sprints.filter((s) => s.result);
  return (
    <div className="pj-stack">
      <section className="pj-paper">
        <h2>Project progress</h2>
        {totals(all)}
        <p>
          {open.filter((i) => i.due && i.due < state.today).length} overdue ·{' '}
          {open.filter((i) => blocked(i, board)).length} blocked
        </p>
        <p>
          {board.history.reduce((sum, h) => sum + h.minutes, 0)} minutes logged (including archived work) ·{' '}
          {all.reduce((sum, i) => sum + i.estimate, 0)} estimated on current issues
        </p>
      </section>
      <Timeline board={board} today={state.today} editIssue={editIssue} />
      <Burndown board={board} today={state.today} />
      <section className="pj-paper">
        <h2>Workload</h2>
        {[...new Set(all.map((i) => i.assignee))].map((id) => (
          <div key={id ?? 'none'}>
            {personName(state, id)}
            {totals(all.filter((i) => i.assignee === id))}
          </div>
        ))}
      </section>
      <section className="pj-paper">
        <h2>Velocity</h2>
        {!closed.length && <p>Close a sprint to see completed story points here.</p>}
        {closed.map((s) => (
          <div key={s.id}>
            {s.name}
            <div className="pj-progress">
              <progress value={s.result!.delivered} max={Math.max(1, ...closed.map((c) => c.result!.delivered))} />
              {s.result!.delivered} pts
            </div>
          </div>
        ))}
      </section>
      <section className="pj-paper">
        <h2>Releases</h2>
        {[...new Set(all.map((i) => i.release))].map((r) => (
          <div key={r}>
            {r || 'Unscheduled'}
            {totals(all.filter((i) => i.release === r))}
          </div>
        ))}
      </section>
      <section className="pj-paper">
        <h2>Recent changes</h2>
        {board.history
          .slice(-30)
          .reverse()
          .map((h, n) => (
            <div className="pj-event" key={n}>
              <small>
                {personName(state, h.by)} · {new Date(h.at).toLocaleString()}
              </small>
              <div>
                {h.issue && (
                  <a href={'/projects/' + board.key + '-' + h.issue}>
                    {board.key}-{h.issue} ·{' '}
                  </a>
                )}
                {h.text}
              </div>
            </div>
          ))}
      </section>
    </div>
  );
}

export function blocked(item: Issue, board: Board) {
  return item.blockedBy.some((n) => board.issues.some((i) => i.number === n && !i.archived && i.status !== 'done'));
}
