import { useState } from 'react';
import type { Board, Issue } from '../../../../server/modules/projects/model.ts';
import type { ProjectsState } from '../../api.ts';
import { personName, type Submit } from './Editor.tsx';

type Definitions = Board['definitions'];
export function CustomFields({
  values,
  set,
  board,
}: {
  values: Definitions;
  set: (fields: Definitions) => void;
  board: Board;
}) {
  return (
    <details>
      <summary>Custom fields · {values.length}</summary>
      <p>Fields are optional. Clear values on all issues, including archived ones, before removing a field.</p>
      {values.map((field) => {
        const used = board.issues.some((i) => i.custom?.[field.id]);
        function patch(change: Partial<typeof field>) {
          set(values.map((d) => (d === field ? { ...d, ...change } : d)));
        }
        return (
          <section key={field.id}>
            <div className="pj-grid">
              <label>
                Field name
                <input required maxLength={40} value={field.name} onChange={(e) => patch({ name: e.target.value })} />
              </label>
              <label>
                Field type
                <select
                  disabled={used}
                  value={field.type}
                  onChange={(e) => patch({ type: e.target.value as typeof field.type, choices: [] })}
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="date">Date</option>
                  <option value="choice">Dropdown</option>
                </select>
              </label>
            </div>
            {field.type === 'choice' && (
              <label>
                Options, one per line
                <textarea
                  required
                  rows={3}
                  value={field.choices.join('\n')}
                  onChange={(e) => patch({ choices: e.target.value.split('\n') })}
                />
              </label>
            )}
            <button type="button" disabled={used} onClick={() => set(values.filter((d) => d !== field))}>
              {used ? 'Field in use' : 'Remove field'}
            </button>
          </section>
        );
      })}
      <button
        disabled={values.length >= 24}
        type="button"
        onClick={() => set([...values, { id: 'cf_' + Date.now(), type: 'text', name: '', choices: [] }])}
      >
        ＋ Field
      </button>
    </details>
  );
}
export function CustomValues({ board, item }: { board: Board; item?: Issue }) {
  if (!board.definitions.length) return null;
  return (
    <details open>
      <summary>Custom fields</summary>
      <div className="pj-grid">
        {board.definitions.map((d) => (
          <label key={d.id}>
            {d.name}
            {d.type === 'choice' ? (
              <select name={d.id} defaultValue={item?.custom?.[d.id] ?? ''}>
                <option value="">Unspecified</option>
                {d.choices.map((choice) => (
                  <option key={choice}>{choice}</option>
                ))}
              </select>
            ) : (
              <input
                name={d.id}
                type={d.type}
                step={d.type === 'number' ? 'any' : undefined}
                maxLength={240}
                defaultValue={item?.custom?.[d.id] ?? ''}
              />
            )}
          </label>
        ))}
      </div>
    </details>
  );
}

type Props = { board: Board; state: ProjectsState; submit: Submit };
export function Notifications({ board, state, submit, open }: Props & { open: (item: Issue) => void }) {
  const unread = board.inboxes?.find((entry) => entry.user === state.user)?.unread ?? [];
  if (!unread.length) return null;
  return (
    <details key={board.key} className="pj-paper">
      <summary>Notifications · {unread.length} unread</summary>
      <button onClick={() => void submit({ op: 'seen' })}>Mark all read</button>
      {[...unread].reverse().map((index) => {
        const event = board.history[index]!;
        const issue = board.issues.find((i) => i.number === event.issue)!;
        return (
          <button key={index} className="pj-link" onClick={() => open(issue)}>
            <strong>
              {board.key}-{issue.number} · {issue.title}
            </strong>
            <br />
            {personName(state, event.by)} · {new Date(event.at).toLocaleString()}
            <br />
            {event.text.slice(0, 180)}
            {event.text.length > 180 ? '…' : ''}
          </button>
        );
      })}
    </details>
  );
}
export function Watch({ board, state, submit, item }: Props & { item: Issue }) {
  const entry = board.inboxes?.find((e) => e.user === state.user);
  const watching = entry?.watching.includes(item.number) ?? false;
  const automatic = item.reporter === state.user || item.assignee === state.user;
  const unread = entry?.unread.filter((index) => board.history[index]?.issue === item.number).length ?? 0;
  return (
    <>
      <div className="pj-progress">
        <button
          type="button"
          aria-pressed={watching}
          onClick={() => void submit({ op: 'watch', number: item.number, enabled: !watching }, true)}
        >
          {watching ? 'Stop watching' : 'Watch issue'}
        </button>
        {unread > 0 && (
          <button type="button" onClick={() => void submit({ op: 'seen', number: item.number }, true)}>
            Mark {unread} read
          </button>
        )}
      </div>
      <p>
        {automatic
          ? 'Reporters and assignees receive updates automatically.'
          : 'Watch for updates from other members in Projects.'}
      </p>
    </>
  );
}
