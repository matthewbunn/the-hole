import type { Ctx, HearthModule } from '../../module.ts';
import { actorPerson, getUser, keeperPerson } from '../../actor.ts';
import { audit } from '../../audit.ts';
import { namePeople } from '../../lib/guests.ts';
import { badRequest, forbidden, HttpError, notFound } from '../../lib/http.ts';
import { family, person } from '../tasks/model.ts';
import { dayOf } from '../calendar/time.ts';
import { changeBoard, changeSchema, createSchema, newBoard, parse } from './model.ts';
import { download, listFiles, updateFiles } from './files.ts';
import { allowed, boards, exportBoards, insert, load, restoreBoards, save } from './store.ts';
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

function visible(ctx: Ctx, user: string) {
  return boards(ctx.db).filter((board) => allowed(ctx.db, board).includes(user));
}

function state(ctx: Ctx) {
  const user = viewer(ctx);
  const people = namePeople(ctx.db, family(ctx.db), user).map(({ id, name, role }) => ({
    id,
    name,
    keeper: role === 'admin',
  }));
  const boards = visible(ctx, user);
  for (const board of boards) board.inboxes = board.inboxes?.filter((entry) => entry.user === user);
  return {
    user,
    people,
    today: dayOf(Date.now()),
    boards,
    files: listFiles(ctx.db, new Set(boards.map((b) => b.key))),
  };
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
    {
      name: 'projects/002_files.sql',
      sql: `
      CREATE TABLE projects_files (
        id TEXT PRIMARY KEY, code TEXT NOT NULL REFERENCES projects_boards(code),
        issue INTEGER NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL
      );`,
    },
  ],
  routes: [
    {
      method: 'GET',
      path: '/files/:id',
      scope: 'projects:read',
      handler: (ctx) => {
        const user = viewer(ctx);
        return download(ctx.db, ctx.params.id!, new Set(visible(ctx, user).map((b) => b.key)));
      },
    },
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
            if (action.op === 'settings' || action.op === 'import') {
              requireKeeper(ctx);
            }
            const board = load(ctx.db, ctx.params.key!);
            if (!allowed(ctx.db, board).includes(by)) throw notFound('Project not found');
            if (action.op === 'settings' && action.access?.some((id) => !family(ctx.db).some((p) => p.id === id)))
              throw badRequest('Choose active household members');
            const access = action.op === 'settings' && action.access !== undefined ? action.access : board.access;
            if (board.revision !== revision)
              throw new HttpError(409, 'This project changed. Refresh before saving.', 'conflict');
            changeBoard(board, action, by, allowed(ctx.db, { access }));
            updateFiles(ctx.db, board.key, action);
            save(ctx.db, board);
            audit(ctx.db, ctx.actor, 'projects.' + action.op, board.key, {
              revision: board.revision,
              issue: 'number' in action ? action.number : board.history.at(-1)?.issue,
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
