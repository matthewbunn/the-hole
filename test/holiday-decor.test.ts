import { describe, expect, test } from 'bun:test';
import { holidayGreeting, easter, thanksgivingDay } from '../shared/holiday-days.ts';
import { FIND_SPOTS, LOOKS, findSpot, greetingFor, houseParts, pieceCount, visitorDue } from '../client/src/wall/holidays/schedule.ts';

const at = (y: number, m: number, d: number, h = 12, min = 0) => ({ y, m, d, h, min });

describe('holiday decorations', () => {
  test('every holiday has a look', () => {
    for (const h of ['newyear', 'valentine', 'stpatrick', 'easter', 'independence', 'halloween', 'thanksgiving', 'christmas'] as const) {
      expect(LOOKS[h]).toBeDefined();
    }
    expect(LOOKS.base).toBeUndefined();
  });

  test('greetings only on the day itself', () => {
    expect(holidayGreeting(2026, 12, 25)).toBe('Merry Christmas');
    expect(holidayGreeting(2026, 12, 9)).toBeNull();
    expect(easter(2027)).toEqual([3, 28]);
    expect(holidayGreeting(2027, 3, 28)).toBe('Happy Easter');
    expect(thanksgivingDay(2026)).toBe(26);
    expect(holidayGreeting(2026, 11, 26)).toBe('Happy Thanksgiving');
    expect(greetingFor('base', at(2026, 12, 25))).toBeNull();
    expect(greetingFor('christmas', at(2026, 12, 25))).toBe('Merry Christmas');
  });

  test('more pieces on the big day', () => {
    expect(pieceCount('christmas', at(2026, 12, 25))).toBeGreaterThan(pieceCount('christmas', at(2026, 12, 9)));
    expect(pieceCount('base', at(2026, 12, 25))).toBe(0);
  });

  test('a preview does not borrow the real holiday’s greeting or extra pieces', () => {
    const christmas = at(2026, 12, 25);
    expect(greetingFor('halloween', christmas)).toBeNull();
    expect(pieceCount('halloween', christmas)).toBe(LOOKS.halloween!.count);
    expect(greetingFor('christmas', at(2027, 3, 28))).toBeNull();
    expect(greetingFor('easter', at(2027, 3, 28))).toBe('Happy Easter');
    expect(greetingFor('newyear', at(2026, 12, 31))).toBe("Happy New Year's Eve");
  });

  test('visitors come on schedule', () => {
    expect(visitorDue('christmas', at(2026, 12, 24, 18, 20))).toEqual(['sleigh']);
    expect(visitorDue('christmas', at(2026, 12, 24, 17, 20))).toEqual([]);
    expect(visitorDue('christmas', at(2026, 12, 9, 19, 30))).toEqual(['sleigh']);
    expect(visitorDue('thanksgiving', at(2026, 11, 26, 14, 0))).toEqual(['turkey']);
    expect(visitorDue('thanksgiving', at(2026, 11, 24, 9, 45))).toEqual(['turkey']);
    expect(visitorDue('halloween', at(2026, 10, 12, 10, 25))).toEqual(['ghost']);
    expect(visitorDue('halloween', at(2026, 10, 31, 20, 40))).toEqual(['ghost']);
    expect(LOOKS.newyear?.skyFireworks).toBeGreaterThan(0);
    expect(LOOKS.independence?.skyFireworks).toBeGreaterThan(0);
    expect(visitorDue('independence', at(2026, 7, 4, 21, 5))).toEqual(['fireworks']);
    expect(visitorDue('independence', at(2026, 7, 3, 21, 5))).toEqual([]);
    expect(visitorDue('newyear', at(2027, 1, 1, 0, 0))).toEqual(['fireworks', 'confetti']);
    expect(visitorDue('base', at(2026, 1, 1, 0, 0))).toEqual([]);
  });

  test('the hidden find moves by day and stays on the stage', () => {
    const spots = new Set(Array.from({ length: 30 }, (_, i) => findSpot({ y: 2026, m: 12, d: i + 1 })));
    expect(spots.size).toBeGreaterThan(2);
    for (const s of FIND_SPOTS) {
      expect(s.left).toBeGreaterThanOrEqual(0); expect(s.left + 64).toBeLessThanOrEqual(1920);
      expect(s.top).toBeGreaterThanOrEqual(0); expect(s.top + 64).toBeLessThanOrEqual(1080);
    }
  });

  test('house parts read the house zone', () => {
    expect(houseParts(new Date('2026-12-25T05:30:00Z'), 'America/New_York')).toEqual({ y: 2026, m: 12, d: 25, h: 0, min: 30 });
  });
});
