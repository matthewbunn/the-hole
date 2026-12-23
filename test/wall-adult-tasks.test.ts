// Keepers on the wall's Tasks card when they have something to do today.
// Every task here is made up.
import { afterEach, expect, test } from 'bun:test';
import { cleanupTasks } from './fixtures/tasks.ts';
import { taskHouse } from './fixtures/task-house.ts';
import { userId } from '../server/seed.ts';

afterEach(() => { delete process.env.BURROW_WALL_ADULT_TASKS; cleanupTasks(); });

type Board = { lists: { id: string; name: string; items: { id: string }[] }[] };
const board = async (h: ReturnType<typeof taskHouse>) => (await (await h.panel('/today')).json()) as Board;

test('switched off, a Keeper with a task stays off the card', async () => {
  process.env.BURROW_WALL_ADULT_TASKS = 'off';
  const h = taskHouse();
  await h.task({ name: 'Take the made-up bins out', who: [userId('Sam')] });
  expect((await board(h)).lists.map((l) => l.name)).not.toContain('Sam');
});

test('by default a Keeper with nothing today stays off the card; with a task they join after everyone else', async () => {
  const h = taskHouse();
  const before = await board(h);
  expect(before.lists.map((l) => l.name)).not.toContain('Sam');
  const others = before.lists.map((l) => l.name);

  const id = await h.task({ name: 'Take the made-up bins out', who: [userId('Sam')] });
  const after = await board(h);
  expect(after.lists.map((l) => l.name)).toEqual([...others, 'Sam']);
  const sam = after.lists.find((l) => l.name === 'Sam')!;
  expect(sam.items.map((i) => i.id)).toContain(id);
});

test('a Keeper ticks their own task at the wall with their own PIN', async () => {
  const h = taskHouse();
  const id = await h.task({ name: 'Take the made-up bins out', who: [userId('Sam')] });
  const session = await h.wall('Sam');
  const res = await h.panel('/marks', 'POST', { task_id: id, user_id: userId('Sam'), part: 'anytime', done: true }, session);
  expect(res.status).toBe(200);
});
