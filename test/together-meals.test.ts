import { afterEach, beforeEach, expect, test } from 'bun:test';
import { openDb } from '../server/db.ts';
import { grocery } from '../server/modules/grocery/index.ts';
import type { TogetherContext } from '../server/modules/map/together/core.ts';
import { read, act, validate } from '../server/modules/map/together/meals.ts';

let ctx: TogetherContext;
let state: unknown;
beforeEach(() => {
  const db = openDb(':memory:', grocery.migrations);
  const people = ['alex', 'sam'].map(username => ({ username, id: username, name: username, glyph: '*', birthday: null }));
  for (const { username } of people) {
    db.query(`INSERT INTO users(id,slug,username,name,role,auth_kind,glyph,sort,created_at)
      VALUES(?,?,?,?,'admin','password','*',1,'now')`).run(username, username, username, username);
  }
  state = undefined;
  ctx = {
    db, people, me: people[0], wall: false, now: Date.parse('2026-01-10T15:00:00Z'), config: {},
    load: <T>(fallback: T) => structuredClone(state ?? fallback) as T,
    save: data => { expect(validate(data)).toBe(true); state = data; },
  };
});
afterEach(() => ctx.db.close());

test('both people can like a dish once, plan tonight and shop only for what is missing', () => {
  act(ctx, 'save', { name: 'Tacos', ingredients: ['Tortillas', 'Avocado', 'avocado'] });
  const id = read(ctx).meals[0]!.id;
  act(ctx, 'save', { name: 'Pancakes', ingredients: ['Flour'] });
  for (const me of [...ctx.people, ctx.me]) act({ ...ctx, me }, 'like', { id, liked: true });
  const { suggestion, meals, today } = read(ctx);
  expect(suggestion).toBe('Tacos');
  expect(meals[0]).toMatchObject({ likes: 2, liked: true, needed: ['Tortillas', 'avocado'] });
  act(ctx, 'stock', { name: 'Tortillas', stocked: true });
  act(ctx, 'dinner', { id, shop: true, today, previous: null });
  act(ctx, 'shop', { id });
  expect(read(ctx).tonight).toBe('Tacos');
  expect(read(ctx).suggestion).toBe('Pancakes');
  expect(ctx.db.query('SELECT name,added_by FROM grocery_items').all()).toEqual([{ name: 'avocado', added_by: 'alex' }]);
  expect(() => act(ctx, 'dinner', { id, today, previous: null })).toThrow('Dinner changed');
  expect(ctx.db.query("SELECT target FROM audit_log WHERE action='grocery.dinner.set'").get()).toEqual({ target: today });
});

test('EAN and UPC on one package restock once and never disclose barcodes to a wall', () => {
  act(ctx, 'stock', { code: '036000291452', name: 'Pasta', stocked: true });
  act(ctx, 'stock', { code: '0036000291452', stocked: false });
  expect(read(ctx).pantry).toEqual([{ name: 'Pasta', stocked: false, code: '00036000291452' }]);
  expect(read({ ...ctx, wall: true, me: null }).pantry).toEqual([]);
  expect(ctx.db.query('SELECT name FROM grocery_items').all()).toEqual([{ name: 'Pasta' }]);
  expect(() => act(ctx, 'stock', { code: '036000291453', stocked: false })).toThrow('barcode');
  expect(() => act(ctx, 'save', { name: '<!--', ingredients: [] })).toThrow();
  expect(validate({ meals: [null], pantry: [] })).toBe(false);
});

test('pantry and groceries roll back together if storage fails', () => {
  const failed = { ...ctx, save: () => { throw new Error('write failed'); } };
  expect(() => act(failed, 'stock', { name: 'Eggs', stocked: false })).toThrow('write failed');
  expect(ctx.db.query('SELECT * FROM grocery_items').all()).toEqual([]);
  expect(ctx.db.query('SELECT * FROM audit_log').all()).toEqual([]);
});
