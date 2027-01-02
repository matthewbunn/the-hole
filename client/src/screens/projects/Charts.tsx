import { useState } from 'react';
import type { Board, Issue } from '../../../../server/modules/projects/model.ts';

const day = (key: string) => Date.parse(key + 'T12:00:00Z') / 86400000;
const shift = (key: string, n: number) => new Date((day(key) + n) * 86400000).toISOString().slice(0, 10);
const short = (key: string) =>
  new Date(day(key) * 86400000).toLocaleDateString(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric' });
const first = (i: Issue) => i.start ?? i.due;
const last = (i: Issue) => i.due ?? i.start;

export function Timeline({ board, today, editIssue }: { board: Board; today: string; editIssue: (i: Issue) => void }) {
  const [from, move] = useState(today);
  const [hideDone, hide] = useState(true);
  const span = 28;
  const through = shift(from, span - 1);
  const items = board.issues.filter((i) => !i.archived && (!hideDone || i.status !== 'done'));
  const dated = items.filter((i) => first(i)).sort((a, b) => first(a)!.localeCompare(first(b)!));
  const shown = dated.filter((i) => last(i)! >= from && first(i)! <= through);
  const unscheduled = items.filter((i) => !first(i));
  const todayAt = day(today) - day(from);
  return (
    <section className="pj-paper">
      <h2>Timeline</h2>
      <div className="pj-progress">
        <button aria-label="Previous four weeks" onClick={() => move(shift(from, -span))}>
          ←
        </button>
        <input
          aria-label="Timeline start"
          type="date"
          value={from}
          onChange={(e) => {
            if (e.target.value) move(e.target.value);
          }}
        />
        <button aria-label="Next four weeks" onClick={() => move(shift(from, span))}>
          →
        </button>
        <button onClick={() => move(today)}>Today</button>
      </div>
      <label className="pj-check">
        <input type="checkbox" checked={hideDone} onChange={(e) => hide(e.target.checked)} />
        Hide completed issues
      </label>
      <div className="pj-ticks">
        {[0, 7, 14, 21].map((n) => (
          <span key={n}>{short(shift(from, n))}</span>
        ))}
      </div>
      {shown.map((i) => {
        const left = Math.max(0, day(first(i)!) - day(from));
        const right = Math.min(span, day(last(i)!) - day(from) + 1);
        const blockers = i.blockedBy.filter((n) =>
          board.issues.some((b) => b.number === n && !b.archived && b.status !== 'done'),
        );
        return (
          <button className="pj-period" key={i.number} onClick={() => editIssue(i)}>
            <span>
              <b>
                {board.key}-{i.number}
              </b>{' '}
              {i.title} · {i.start && short(i.start)}
              {i.start && i.due ? ' to ' : ''}
              {i.due ? short(i.due) : ' start'}
              {i.status === 'done' ? ' · Done' : i.due && i.due < today ? ' · Overdue' : ''}
              {blockers.length > 0 && ' · Blocked by ' + blockers.map((n) => board.key + '-' + n).join(', ')}
            </span>
            <span className="pj-track" aria-hidden="true">
              <span
                data-blocked={!!blockers.length}
                style={{ left: (left * 100) / span + '%', width: ((right - left) * 100) / span + '%' }}
              />
              {todayAt >= 0 && todayAt < span && <i style={{ left: ((todayAt + 0.5) * 100) / span + '%' }} />}
            </span>
          </button>
        );
      })}
      {!shown.length && (
        <p>
          No scheduled work from {from} to {through}.
        </p>
      )}
      <details>
        <summary>Outside these weeks · {dated.length - shown.length}</summary>
        {dated
          .filter((i) => !shown.includes(i))
          .map((i) => (
            <button key={i.number} className="pj-link" onClick={() => move(first(i)!)}>
              {first(i)} · {i.title}
            </button>
          ))}
      </details>
      <details>
        <summary>Unscheduled · {unscheduled.length}</summary>
        {unscheduled.map((i) => (
          <button key={i.number} className="pj-link" onClick={() => editIssue(i)}>
            {board.key}-{i.number} · {i.title}
          </button>
        ))}
      </details>
    </section>
  );
}

type Sprint = Board['sprints'][number];
export function Burndown({ board, today }: { board: Board; today: string }) {
  const options = board.sprints.filter((s) => s.samples?.length).reverse();
  const [id, choose] = useState('');
  const [issues, byIssue] = useState(false);
  const sprint = options.find((s) => s.id === id) ?? options.find((s) => s.state === 'active') ?? options[0];
  return (
    <section className="pj-paper">
      <h2>Sprint burndown</h2>
      {sprint ? (
        <>
          <div className="pj-grid">
            <label>
              Sprint
              <select value={sprint.id} onChange={(e) => choose(e.target.value)}>
                {options.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Measure
              <select value={issues ? 'issues' : 'points'} onChange={(e) => byIssue(e.target.value === 'issues')}>
                <option value="points">Story points</option>
                <option value="issues">Issue count</option>
              </select>
            </label>
          </div>
          <BurnLine sprint={sprint} today={today} issues={issues} />
        </>
      ) : (
        <p>Start a sprint to record its remaining work. Existing active sprints begin tracking with the next change.</p>
      )}
    </section>
  );
}

function BurnLine({ sprint, today, issues }: { sprint: Sprint; today: string; issues: boolean }) {
  const log = sprint.samples!;
  const first = log[0]!,
    latest = log.at(-1)!;
  const remaining = issues ? 'open' : 'remaining';
  const total = issues ? 'total' : 'points';
  const unit = issues ? 'issues' : 'points';
  const end = sprint.state === 'closed' ? latest.day : today;
  const until = end > sprint.end ? end : sprint.end;
  const duration = Math.max(1, day(until) - day(first.day) + 1);
  const max = Math.max(1, ...log.map((s) => s[total]));
  const y = (v: number) => 126 - (v * 112) / max;
  const x = (date: string) => 12 + (416 * Math.max(0, day(date) - day(first.day) + 1)) / duration;
  const path =
    'M12 ' +
    y(first[remaining]) +
    log
      .slice(1)
      .map((s) => ' H' + x(s.day) + ' V' + y(s[remaining]))
      .join('') +
    ' H' +
    x(end);
  return (
    <>
      <p>
        <b>
          {latest[remaining]} of {latest[total]} {unit} remaining
        </b>{' '}
        · Started tracking with {first[total]} {unit}
      </p>
      <svg
        className="pj-burn"
        viewBox="0 0 440 140"
        role="img"
        aria-label={
          'Remaining ' +
          unit +
          ' from ' +
          first[remaining] +
          ' to ' +
          latest[remaining] +
          '. See the change log for exact values.'
        }
      >
        <path d="M12 10V126H428" fill="none" stroke="currentColor" />
        <path
          d={'M12 ' + y(first[remaining]) + ' L' + x(sprint.end) + ' 126'}
          strokeDasharray="5 5"
          stroke="currentColor"
          fill="none"
          strokeWidth="2"
        />
        <path d={path} stroke="var(--accent-ink)" fill="none" strokeWidth="3" />
        <circle cx={x(end)} cy={y(latest[remaining])} r="4" fill="var(--accent-ink)" />
      </svg>
      <div className="pj-line">
        <span>{first.day}</span>
        <span>{until}</span>
      </div>
      <p>Solid line shows work remaining. Dashes show a steady pace to {sprint.end}.</p>
      {!issues && !latest.points && <p>No story points estimated. Choose Issue count to see progress.</p>}
      <details>
        <summary>Change log · {log.length}</summary>
        {[...log].reverse().map((s, n) => (
          <div key={n} className="pj-event">
            {s.day} · {s[remaining]} remaining of {s[total]} {unit}
          </div>
        ))}
      </details>
    </>
  );
}
