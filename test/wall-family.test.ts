/**
 * FAMILY on the kitchen wall (run ISA wall-command-center: ISC-3 behind the
 * doors). Words through the real components.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TaskItem, TasksBoard } from '../client/src/api.ts';
import { TasksBoardView } from '../client/src/screens/TasksBoard.tsx';
import { TaskStreak } from '../client/src/screens/TaskList.tsx';
import { OpenWallList } from '../client/src/screens/TasksWall.tsx';
import type { WallPanel } from '../client/src/wall/contract.ts';
import { WallViewHost } from '../client/src/wall/views/WallViewHost.tsx';

const CSS = readFileSync(join(import.meta.dir, '../client/src/wall/wall-views.css'), 'utf8');
/** The declarations of the rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const at = CSS.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  return CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at));
}

describe('room, as the live wall had it (the look before release)', () => {
  const tasks = readFileSync(join(import.meta.dir, '../client/src/tasks.css'), 'utf8');
  const decl = (css: string, selector: string) => {
    const at = css.indexOf(`\n${selector} {`);
    expect(at, selector).toBeGreaterThan(-1);
    return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
  };
  const px = (rule: string, prop: string) => Number(new RegExp(`(?:^|;)\\s*${prop}:\\s*(-?\\d+(?:\\.\\d+)?)px`).exec(rule)?.[1] ?? NaN);

  test('room: a board row\'s picture takes the row\'s 36 px of room, so rows stay 44 px apart and a wall card keeps three', () => {
    // The look: 40 px pictures made each row 48 px, and every card dropped its third row.
    const row = decl(tasks, '.tasks-board-row');
    expect(px(row, 'min-height')).toBe(44);
    const room = 44 - 2 * Number(/padding:\s*(\d+)px 0/.exec(row)?.[1]);
    expect(room).toBe(36);
    const board = readFileSync(join(import.meta.dir, '../client/src/screens/TasksBoard.tsx'), 'utf8');
    const size = Number(/<TaskPictureMark picture=\{item\.picture\} name=\{item\.name\} size=\{(\d+)\}\/>/.exec(board)?.[1]);
    expect(size).toBe(40);
    expect(size + 2 * px(decl(tasks, '.tasks-board-row .tasks-kit-picture'), 'margin-block')).toBe(room);
  });
});

describe('empty', () => {
  const EMPTY: TasksBoard = { day: '2026-11-22', current_part: 'morning', lists: [] };

  test('empty: FAMILY\'s Tasks page with no task lists says so in words', () => {
    const panel = { today: '2026-11-22T15:00:00.000Z', season: { name: 'base' }, blocks: { tasks: EMPTY } } as unknown as WallPanel;
    const html = renderToStaticMarkup(createElement(WallViewHost, { view: 'family', panel, reload: async () => {}, onHome: () => {}, focusPerson: null }));
    expect(html).toContain('No task lists today.');
  });

  test('empty: a board with lists draws no empty line', () => {
    const one: TasksBoard = { ...EMPTY, lists: [{ id: 'u1', name: 'Alma', glyph: '🦊', items: [] }] };
    const html = renderToStaticMarkup(createElement(TasksBoardView, { board: one, onFace: () => {}, onKeeper: () => {}, fit: true }));
    expect(html).toContain('Alma');
    expect(html).not.toContain('No task lists today.');
  });
});

describe('small print', () => {
  /** The size the wall sets for one selector inside a rule's selector list. */
  function size(selector: string): number {
    const at = CSS.indexOf(selector);
    expect(at, selector).toBeGreaterThan(-1);
    return Number(/font-size: (\d+)px/.exec(CSS.slice(at, CSS.indexOf('}', at)))?.[1]);
  }

});

describe('streak', () => {
  const habit = (streak: number): TaskItem => ({
    id: 't1', name: 'Make your bed', picture: '🛏️', part: 'morning', day: '2026-11-22', done: false, state: 'to_do',
    steps: [], note: null, habit: true, streak, your_turn: false, repeat: 'every day',
  });

  test('streak: one day reads "1 day", more read "days"', () => {
    const one = renderToStaticMarkup(createElement(TaskStreak, { item: habit(1) }));
    expect(one).toContain('<b>1</b><span>day</span>');
    expect(one).not.toContain('days');
    expect(renderToStaticMarkup(createElement(TaskStreak, { item: habit(3) }))).toContain('<b>3</b><span>days</span>');
  });
});

describe('ISC-4 behind FAMILY: every control in the hosted Tasks board is a finger\'s size', () => {
  test('controls: one rule takes every control the hosted board and what it opens draw to 64 by 64 px', () => {
    const all = rule('.tasks-wall-hosted :is(button, summary, select, input, textarea, a[href])');
    expect(all).toContain('min-width: 64px;');
    expect(all).toContain('min-height: 64px;');
  });

  test('controls: a Keeper\'s button over an open list is a button, so that rule reaches it', () => {
    const html = renderToStaticMarkup(createElement(OpenWallList, {
      session: { token: 'wall-1', parent: true, user: 'u-sam' }, person: { id: 'u-alma', name: 'Alma', glyph: '🦊' },
      request: (async () => ({})) as never, left: 60, onClose: () => {}, onEdit: () => {}, paged: true,
    }));
    expect(html).toContain('>Change family lists</button>');
  });

  test('controls: her two weeks, a finger\'s width a day, widen the editor\'s column so no day is drawn off its card', () => {
    const page = rule('.tasks-wall-hosted .tasks-wall-keeper .tasks-page:has(.tasks-record)');
    expect(page).toContain('max-width: none;');
    expect(page).toContain('width: fit-content;');
  });
});
