import type { DB } from '../../db.ts';
import type { ExportFile, RestorePeople } from '../../module.ts';
import { peopleInDb } from '../../lib/restore.ts';
import { HttpError, notFound } from '../../lib/http.ts';
import { boardSchema, checkBoard, type Board } from './model.ts';

export function boards(db: DB): Board[] {
  return db
    .query<{ data: string }, []>('SELECT data FROM projects_boards ORDER BY code')
    .all()
    .map((r) => JSON.parse(r.data));
}

export function load(db: DB, key: string): Board {
  const row = db.query<{ data: string }, [string]>('SELECT data FROM projects_boards WHERE code=?').get(key);
  if (!row) throw notFound('Project not found');
  return JSON.parse(row.data);
}

export function insert(db: DB, board: Board) {
  if (
    !db.query('INSERT OR IGNORE INTO projects_boards(code,data) VALUES(?,?)').run(board.key, JSON.stringify(board))
      .changes
  )
    throw new HttpError(409, 'That project key is taken');
}

// Call only inside the same immediate transaction as load().
export function save(db: DB, board: Board) {
  db.query('UPDATE projects_boards SET data=? WHERE code=?').run(JSON.stringify(board), board.key);
}

// A restored person's id can change. Carry their name with each id, keeping
// former accounts distinct even if a person has since left the household.
function remap(board: Board, map: (id: string) => string) {
  for (const issue of board.issues) {
    if (issue.assignee) issue.assignee = map(issue.assignee);
    issue.reporter = map(issue.reporter);
  }
  for (const { values } of board.filters) if (values.who && values.who !== 'none') values.who = map(values.who);
  for (const event of board.history) event.by = map(event.by);
}

export function portable(db: DB) {
  const people = new Map(peopleInDb(db).list.map((p) => [p.id, p.name]));
  return boards(db).map((board) => {
    remap(board, (id) => (people.has(id) ? 'person:' + people.get(id) : 'former:' + id));
    return boardSchema.parse(board);
  });
}

const path = 'projects/boards.json';
export function exportBoards(db: DB): ExportFile[] {
  return db.transaction(() => [{ path, content: JSON.stringify(portable(db), null, 2) + '\n' }])();
}

export function restoreBoards(db: DB, files: readonly ExportFile[], people: RestorePeople) {
  if (!files.length) return;
  try {
    if (files.length !== 1 || files[0]?.path !== path) throw new Error('Unexpected files');
    const rows = boardSchema.array().parse(JSON.parse(files[0].content!));
    db.transaction(() => {
      for (const board of rows) {
        remap(board, (ref) => {
          if (ref.startsWith('former:') && ref.length > 7 && !people.hasId(ref.slice(7))) return ref.slice(7);
          const person = ref.startsWith('person:') && people.byName(ref.slice(7));
          if (!person) throw new Error('Unknown person');
          return person;
        });
        checkBoard(board);
        insert(db, board);
      }
    })();
  } catch (error) {
    throw new Error(path + ': ' + String(error));
  }
}
