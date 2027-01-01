import type { DB } from '../../db.ts';
import type { Ctx } from '../../module.ts';
import { actorPerson } from '../../actor.ts';
import { badRequest, forbidden } from '../../lib/http.ts';
import { dayOf, shiftDay } from '../calendar/time.ts';
import type { CalendarEvent } from '../calendar/types.ts';
import { changeBoard, issueOf, type Issue } from './model.ts';
import { load, save } from './store.ts';

function onList(item: Issue, user: string, day: string) {
  return (
    item.assignee === user &&
    item.status !== 'backlog' &&
    !item.archived &&
    (item.status === 'done' ? item.finished === day : !item.start || item.start <= day)
  );
}

// Read just the current issues. Comments and history never travel with a task.
function active(db: DB) {
  return db
    .query<{ code: string; items: string }, []>(
      `
    SELECT code,json_extract(data,'$.issues') AS items FROM projects_boards
    WHERE json_extract(data,'$.archived')=0 ORDER BY code`,
    )
    .all()
    .flatMap((row) =>
      (JSON.parse(row.items) as Issue[])
        .filter((i) => !i.archived)
        .map((item) => {
          const key = row.code + '-' + item.number;
          return { item, key, href: '/projects/' + key };
        }),
    );
}

export const links = {
  tasks(db: DB, user: string, day: string) {
    return active(db)
      .filter(({ item }) => onList(item, user, day))
      .map(({ item, key, href }) => {
        const done = item.status === 'done';
        return {
          id: 'project:' + key,
          name: key + ' · ' + item.title,
          picture: '📋',
          part: 'anytime' as const,
          day,
          done,
          state: done ? ('done' as const) : ('to_do' as const),
          steps: [],
          note: null,
          habit: false,
          streak: null,
          your_turn: false,
          repeat: 'Project',
          href: undefined,
          project: href,
          due: item.due,
        };
      });
  },
  calendar(db: DB, from: string, to: string): CalendarEvent[] {
    return active(db).flatMap(({ item, key, href }) => {
      const day = item.due;
      if (!day || day < from || day > to || item.status === 'done') return [];
      return [
        {
          id: 'project:' + key,
          feed: 'family',
          title: 'Due · ' + key + ' · ' + item.title,
          location: null,
          all_day: true,
          start: null,
          end: null,
          start_date: day,
          end_date: shiftDay(day, 1),
          days: [day],
          start_label: null,
          end_label: null,
          project: href,
        },
      ];
    });
  },
  mark(ctx: Ctx, task: string, user: string, day: unknown, done: unknown) {
    const who = actorPerson(ctx.actor);
    if (!who || !ctx.actor.scopes.some((s) => s === '*' || s === 'projects:write')) throw forbidden();
    const parts = /^project:([A-Z][A-Z0-9]{1,9})-([1-9]\d*)$/.exec(task);
    if (!parts || typeof done !== 'boolean' || day !== dayOf(Date.now()))
      throw badRequest('Choose a project task for today');
    const board = load(ctx.db, parts[1]!);
    const item = issueOf(board, Number(parts[2]));
    if (board.archived || !onList(item, user, day)) throw badRequest('That issue is no longer on this list');
    if ((item.status === 'done') !== done) {
      changeBoard(
        board,
        { op: 'issue', number: item.number, fields: { status: done ? 'done' : (item.resume ?? 'todo') } },
        who,
        [],
      );
      save(ctx.db, board);
    }
  },
};
