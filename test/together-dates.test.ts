import { afterEach, beforeEach, expect, test } from 'bun:test';
import { openDb } from '../server/db.ts';
import { calendar } from '../server/modules/calendar/index.ts';
import { instantOf } from '../server/modules/calendar/time.ts';
import type { TogetherContext } from '../server/modules/map/together/core.ts';
import { read, act, validate, weatherForDate } from '../server/modules/map/together/dates.ts';

const day = '2026-10-31';
let ctx: TogetherContext;
let state: unknown;
beforeEach(() => {
  const db = openDb(':memory:', calendar.migrations);
  const people = ['alex', 'sam'].map(username => ({ username, id: username, name: username, glyph: '*', birthday: null }));
  state = undefined;
  ctx = {
    db, people, me: people[0], wall: false, now: instantOf(day, '16:00:00'), config: {},
    load: <T>(fallback: T) => structuredClone(state ?? fallback) as T,
    save: data => { expect(validate(data)).toBe(true); state = data; },
  };
});
afterEach(() => ctx.db.close());

test('date ideas avoid all-day and timed conflicts across both calendars in house time and recheck when chosen', () => {
  for (const feed of ['family', 'work']) {
    ctx.db.query("INSERT INTO calendar_feeds(id,label,state,updated_at) VALUES(?,?,'connected','now')").run(feed, feed);
  }
  ctx.db.exec(`INSERT INTO calendar_events(id,feed_id,title,all_day,start_date,end_date,updated_at)
    VALUES('a','family','secret-calendar-title',1,'2026-10-31','2026-11-01','now')`);
  const block = ctx.db.query(`INSERT INTO calendar_events(id,feed_id,title,all_day,start_at,end_at,updated_at)
    VALUES(?,'work','secret-calendar-title',0,?,?,'now')`);
  block.run('b', instantOf('2026-11-01', '15:00:00'), instantOf('2026-11-01', '18:01:00'));
  const favorite = { title: 'Sushi bar', kind: 'restaurant', cost: 45, minutes: 75, outdoors: false };
  act(ctx, 'favorite', favorite);
  const view = read(ctx);
  expect(JSON.stringify(view)).not.toContain('secret-calendar-title');
  expect(view.suggestion).toMatchObject({ title: 'Sushi bar', day: '2026-11-01', start: instantOf('2026-11-01', '18:30:00') });
  expect(new Set(view.suggestions.map(s => s.kind)).size).toBe(4);
  block.run('c', view.suggestion!.start, view.suggestion!.end);
  expect(() => act(ctx, 'plan', view.suggestion!)).toThrow('no longer available');
  const next = read(ctx).suggestion!;
  act(ctx, 'plan', next);
  expect(read(ctx).next?.title).toBe(favorite.title);
  expect(() => act(ctx, 'plan', next)).toThrow();
  act(ctx, 'cancel', { id: read(ctx).next!.id });
  expect(read(ctx).next).toBeNull();
});

test('weather prefers indoors in rain and ignores stale observations', () => {
  const view = {
    forecast_at: null, forecast: [{ day: '2026-11-01', high: null, low: null, condition: 'lightning-rainy' }],
    now: { condition: 'pouring', stale: false, temperature: null, unit: null, observed_at: null },
  };
  expect(weatherForDate(view, day, day).indoors).toBe(true);
  view.now.stale = true;
  expect(weatherForDate(view, day, day)).toEqual({ condition: null, indoors: false });
  expect(weatherForDate(view, '2026-11-01', day).indoors).toBe(true);
});

test('zero-cost dates, private favorites and restore validation', () => {
  act(ctx, 'budget', { budget: 0 });
  const choices = read(ctx).suggestions;
  expect(choices.length).toBeGreaterThan(0);
  expect(choices.every(c => c.cost === 0)).toBe(true);
  expect(() => act(ctx, 'budget', { budget: -1 })).toThrow();
  expect(() => act({ ...ctx, me: null, wall: true }, 'plan', choices[0]!)).toThrow();
  expect(validate({ budget: 1, plans: [null], ideas: [] })).toBe(false);
  expect(validate(null)).toBe(false);
});

test('the personal calendar copy escapes punctuation and folds long UTF-8 titles by bytes', () => {
  const title = 'Café, pasta; ' + 'é'.repeat(60);
  act(ctx, 'favorite', { title, cost: 0, minutes: 60, kind: 'restaurant', outdoors: false });
  const idea = read(ctx).suggestions.find(item => item.title === title)!;
  act(ctx, 'plan', { id: idea.id, start: idea.slots[1]!.start });
  const plan = read(ctx).plans[0]!;
  expect(plan.day).toBe(idea.slots[1]!.day);
  expect(plan.ical.split('\r\n').every(line => Buffer.byteLength(line) <= 75)).toBe(true);
  expect(plan.ical.replaceAll('\r\n ', '')).toContain('SUMMARY:Café\\, pasta\\; ' + 'é'.repeat(60));
  expect(JSON.stringify(read({ ...ctx, wall: true, me: null }))).not.toContain('BEGIN:VCALENDAR');
  expect(() => act(ctx, 'favorite', { title: 'a\r\nUID:bad', kind: 'movie', minutes: 90, cost: 0, outdoors: false })).toThrow();
});
