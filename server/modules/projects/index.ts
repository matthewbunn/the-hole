import type { Ctx, HearthModule } from '../../module.ts';
import { actorPerson, getUser, keeperPerson } from '../../actor.ts';
import { audit } from '../../audit.ts';
import { namePeople } from '../../lib/guests.ts';
import { forbidden, HttpError } from '../../lib/http.ts';
import { family, person } from '../tasks/model.ts';
import { dayOf } from '../calendar/time.ts';
import { changeBoard, changeSchema, createSchema, newBoard, parse } from './model.ts';
import { boards, exportBoards, insert, load, restoreBoards, save } from './store.ts';
import { links } from './links.ts';

function viewer(ctx: Ctx) {
  if (!ctx.actor.scopes.some((s) => s === '*' || s === 'projects:read') || !actorPerson(ctx.actor)) throw forbidden();
  return person(ctx.db, actorPerson(ctx.actor));
}

function requireKeeper(ctx: Ctx) {
  const id = keeperPerson(ctx.db, ctx.actor);
  const live = getUser(ctx.db, id);
  if (!live || live.disabled_at || live.role !== 'admin') throw forbidden();
  if (ctx.actor.kind === 'agent' && !ctx.actor.scopes.includes('projects:keeper')) throw forbidden();
}

function state(ctx: Ctx) {
  const user = viewer(ctx);
  const people = namePeople(ctx.db, family(ctx.db), user).map(({ id, name }) => ({ id, name }));
  return { user, people, today: dayOf(Date.now()), boards: boards(ctx.db) };
}
export type ProjectsState = ReturnType<typeof state>;

export const projects: HearthModule = {
  id: 'projects',
  title: 'Projects',
  nav: { label: 'Projects', href: '/projects', glyph: '📋', order: 73 },
  migrations: [
    {
      name: 'projects/001_boards.sql',
      sql: `
    CREATE TABLE projects_boards (
      code TEXT PRIMARY KEY,
      data TEXT NOT NULL CHECK(json_valid(data) AND json_extract(data,'$.key')=code)
    );`,
    },
  ],
  routes: [
    { method: 'GET', path: '/state', scope: 'projects:read', handler: state },
    {
      method: 'POST',
      path: '/boards',
      scope: 'projects:write',
      admin: true,
      handler: async (ctx) => {
        const input = parse(createSchema, await ctx.body());
        return ctx.db
          .transaction(() => {
            const board = newBoard(input, viewer(ctx));
            requireKeeper(ctx);
            insert(ctx.db, board);
            audit(ctx.db, ctx.actor, 'projects.create', board.key, {});
            return state(ctx);
          })
          .immediate();
      },
    },
    {
      method: 'PATCH',
      path: '/boards/:key',
      scope: 'projects:write',
      handler: async (ctx) => {
        const { action, revision } = parse(changeSchema, await ctx.body());
        return ctx.db
          .transaction(() => {
            const by = viewer(ctx);
            if (action.op === 'settings') {
              requireKeeper(ctx);
            }
            const board = load(ctx.db, ctx.params.key!);
            if (board.revision !== revision)
              throw new HttpError(409, 'This project changed. Refresh before saving.', 'conflict');
            changeBoard(
              board,
              action,
              by,
              family(ctx.db).map((p) => p.id),
            );
            save(ctx.db, board);
            audit(ctx.db, ctx.actor, 'projects.' + action.op, board.key, {
              revision: board.revision,
              issue: board.history.at(-1)?.issue,
            });
            return state(ctx);
          })
          .immediate();
      },
    },
  ],
  projectLinks: links,
  widget: ({ db, userId, today }) => {
    const day = dayOf(today.getTime());
    const open = links.tasks(db, userId, day).filter((i) => !i.done);
    return { open: open.length, overdue: open.filter((i) => i.due && i.due < day).length };
  },
  exportContent: exportBoards,
  restore: restoreBoards,
};
