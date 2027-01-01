import { useState } from 'react';
import type { Board } from '../../../../server/modules/projects/model.ts';
import type { ProjectsState } from '../../api.ts';
import type { Submit } from './Editor.tsx';
import { previewCsv } from './import.ts';

type Props = { board: Board; state: ProjectsState; submit: Submit };
export function ImportIssues({ board, state, submit }: Props) {
  const [preview, setPreview] = useState<ReturnType<typeof previewCsv>>();
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  return (
    <details>
      <summary>Import Jira CSV</summary>
      <p>
        Choose a UTF-8 CSV up to 2 MiB with up to 500 rows with Issue key and Summary. Other supported columns include
        type, priority, status, assignee, parent, description, due date, labels, story points and first fix version.
        Other fields and history are skipped. Rules won’t run.
      </p>
      <label>
        Preview CSV
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={reading}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            setPreview(undefined);
            setError('');
            if (!file) return;
            setReading(true);
            try {
              if (file.size > 2 * 1024 * 1024) throw Error('Choose a CSV up to 2 MiB');
              setPreview(
                previewCsv(
                  new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()),
                  board,
                  state.people,
                ),
              );
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Cannot read CSV');
            } finally {
              setReading(false);
            }
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <p>
            {preview.rows.length} new {preview.rows.length === 1 ? 'issue' : 'issues'} in {board.name} ·{' '}
            {board.access ? 'Restricted' : 'Household'}
          </p>
          {preview.warnings.length > 0 && (
            <details open>
              <summary>Review {preview.warnings.length} mapping warnings</summary>
              <ul>
                {preview.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </details>
          )}
          <details>
            <summary>Review issues</summary>
            {preview.rows.map(({ key, fields: f }) => (
              <p key={key}>
                <b>{key}</b> · {f.title} · {f.kind} · {board.columns.find((c) => c.id === f.status)?.name ?? 'Backlog'}{' '}
                · {state.people.find((p) => p.id === f.assignee)?.name ?? 'Unassigned'} {f.due}
              </p>
            ))}
          </details>
          <button type="button" className="pj-cta" onClick={() => void submit({ op: 'import', rows: preview.rows })}>
            Import {preview.rows.length} into {board.key}
          </button>
        </>
      )}
    </details>
  );
}
export function Attachments({ board, state, submit, issue }: Props & { issue: number }) {
  const files = state.files.filter((f) => f.code === board.key && f.issue === issue);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  return (
    <details>
      <summary>Attachments · {files.length}</summary>
      {files.map((file) => (
        <div key={file.id} className="pj-row">
          <a href={'/api/m/projects/files/' + file.id} download>
            {file.name}
          </a>
          <button
            type="button"
            onClick={() => {
              if (window.confirm('Remove ' + file.name + '?'))
                void submit({ op: 'detach', number: issue, id: file.id }, true);
            }}
          >
            Remove
          </button>
        </div>
      ))}
      <label>
        Attach a PDF, image or audio file up to 5 MiB
        <input
          type="file"
          disabled={reading}
          accept="application/pdf,image/png,image/jpeg,image/gif,image/webp,audio/*"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            setError('');
            if (!file) return;
            if (file.size > 5 * 1024 * 1024) {
              setError('Choose a file up to 5 MiB');
              return;
            }
            const reader = new FileReader();
            setReading(true);
            reader.onerror = () => {
              setError('Cannot read file');
              setReading(false);
            };
            reader.onload = async () => {
              const data = String(reader.result).split(',')[1] ?? '';
              await submit({ op: 'attach', number: issue, name: file.name, data }, true);
              setReading(false);
            };
            reader.readAsDataURL(file);
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
