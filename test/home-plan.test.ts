/**
 * THE HOME DAY PLAN: the pure logic under the home page.
 *
 * `planDay` decides what the home page says: one Up next, the rest of today in
 * order, and, for a Keeper only, the Keepers' list. These tests use only the
 * payload shapes the server already sends.
 */
import { describe, expect, test } from 'bun:test';
import type { HomeWidgets } from '../client/src/api.ts';
import { birthdayLine, doneLine, greeting, homeDateLine, joinWords, planDay, type DayPlan, type HomeItem } from '../client/src/home-plan.ts';

/** Saturday 26 September 2026, 8:00 in the morning, local time. */
const MORNING = new Date(2026, 8, 26, 8, 0);
const EVENING = new Date(2026, 8, 26, 19, 0);

function plan(widgets: HomeWidgets, role: 'admin' | 'member' | 'guest' = 'member'): DayPlan {
  return planDay({ role, widgets });
}

const EMPTY: DayPlan = { next: null, today: [], invitations: [], done: [], keepers: [], toGo: 0 };

describe('ISC-11 one Up next: the first unfinished thing today', () => {
  test('a waiting letter is up next, with its one button', () => {
    const day = plan({ owlery: { sealed: 1 } });
    expect(day.next).toMatchObject({ key: 'letters', title: 'A letter is waiting for you', href: '/owlery', cta: 'Open your letter', letter: true });
    expect(day.toGo).toBe(1);
    expect(day.today).toEqual([]);
  });

  test('several letters are counted in words, never listed one by one', () => {
    const day = plan({ owlery: { sealed: 3 } });
    expect(day.next?.title).toBe('3 letters are waiting for you');
    expect(day.next?.cta).toBe('Open your letters');
    expect(day.toGo).toBe(1);
  });

  test("a guest's empty payload plans an empty day and throws nothing", () => {
    expect(plan({}, 'guest')).toEqual(EMPTY);
  });

  test('a module with nothing for this person says nothing at all', () => {
    expect(plan({ owlery: { sealed: 0 }, grocery: { needs: 0 } }, 'admin')).toEqual(EMPTY);
  });

  test('a letter is never "done": reading is private, so it simply stops waiting', () => {
    expect(plan({ owlery: { sealed: 0 } }).done).toEqual([]);
  });
});

describe('ISC-14 For the Keepers: admins only, and only when a Keeper is needed', () => {
  test('a Keeper sees the groceries that are ready to order', () => {
    const day = plan({ grocery: { needs: 4 } }, 'admin');
    expect(day.keepers).toHaveLength(1);
    expect(day.keepers[0]).toMatchObject({ key: 'keeper-grocery', title: 'Groceries', meta: '4 things on the list, ready to order', href: '/grocery' });
    // The Keepers' list never counts toward today's own tasks.
    expect(day.toGo).toBe(0);
  });

  test('members and guests never get the list, whatever the payload holds', () => {
    for (const role of ['member', 'guest'] as const) expect(plan({ grocery: { needs: 4 } }, role).keepers).toEqual([]);
  });
});

describe('the words', () => {
  test('the done line joins what is finished', () => {
    const item = (title: string) => ({ title }) as HomeItem;
    expect(doneLine([])).toBe('');
    expect(doneLine([item('Groceries')])).toBe('Groceries is done.');
    expect(doneLine([item('Groceries'), item('Letters')])).toBe('Groceries and letters are done.');
    expect(joinWords(['a', 'b', 'c'])).toBe('a, b and c');
  });

  test('date, hello, and the one birthday line', () => {
    expect(homeDateLine(MORNING)).toBe('Saturday · 26 September');
    expect(greeting(MORNING)).toBe('Good morning');
    expect(greeting(new Date(2026, 8, 26, 14))).toBe('Good afternoon');
    expect(greeting(EVENING)).toBe('Good evening');
    const people = [
      { id: 'u_leo', name: 'Leo', birthday: '1994-09-28' },
      { id: 'u_nora', name: 'Nora', birthday: '1997-03-02' },
    ];
    expect(birthdayLine(people, 'u_alex', MORNING)).toBe('Leo turns 32 on Monday.');
    expect(birthdayLine(people, 'u_leo', MORNING)).toBe('You turn 32 on Monday.');
    expect(birthdayLine(people, 'u_leo', new Date(2026, 8, 28, 8))).toBe('Happy birthday! You are 32 today.');
    expect(birthdayLine([{ id: 'x', name: 'X', birthday: '2000-01-01' }], 'u', MORNING)).toBeNull();
  });
});
