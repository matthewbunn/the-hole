import { beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { createApp, houseSeason } from '../server/app.ts';
import { easter, holidayOn, houseDate } from '../server/modules/map/holidays.ts';
import { saveSettings } from '../server/modules/map/settings.ts';
import { SEASON_NAMES, THEME_NAMES, seasonOfTheme } from '../shared/christmas.ts';

describe('holiday looks', () => {
  beforeEach(() => { delete process.env.BURROW_HOLIDAY_LOOKS; });

  test('Easter dates', () => {
    expect(easter(2026)).toEqual([4, 5]);
    expect(easter(2027)).toEqual([3, 28]);
    expect(easter(2024)).toEqual([3, 31]);
  });

  test('each window', () => {
    const on = (y: number, m: number, d: number) => holidayOn(y, m, d);
    expect(on(2026, 12, 31)).toBe('newyear');
    expect(on(2027, 1, 2)).toBe('newyear');
    expect(on(2027, 1, 3)).toBeNull();
    expect(on(2027, 2, 14)).toBe('valentine');
    expect(on(2027, 3, 17)).toBe('stpatrick');
    expect(on(2026, 3, 29)).toBe('easter'); // Palm Sunday 2026
    expect(on(2026, 4, 6)).toBe('easter'); // Easter Monday
    expect(on(2026, 4, 7)).toBeNull();
    expect(on(2026, 7, 4)).toBe('independence');
    expect(on(2026, 10, 1)).toBe('halloween');
    expect(on(2026, 11, 26)).toBe('thanksgiving'); // 4th Thursday 2026
    expect(on(2026, 11, 23)).toBe('thanksgiving');
    expect(on(2026, 11, 30)).toBeNull();
    expect(on(2026, 12, 1)).toBe('christmas');
    expect(on(2026, 12, 26)).toBe('christmas');
    expect(on(2026, 12, 27)).toBeNull();
    expect(on(2026, 6, 15)).toBeNull();
  });

  test('the house date is read in the house zone', () => {
    expect(houseDate(new Date('2027-01-03T03:00:00Z'), 'America/New_York')).toEqual({ y: 2027, m: 1, d: 2 });
  });

  test('the season hook answers by date, and the settings switch turns it off', () => {
    const app = createApp(join(mkdtempSync(join(tmpdir(), 'holiday-')), 'h.sqlite'));
    const at = (iso: string) => houseSeason(app.db, { userId: null, family: true, today: new Date(iso) });
    expect(at('2026-12-09T17:00:00Z')).toEqual({ name: 'christmas', theme: 'christmas' });
    expect(at('2026-06-15T17:00:00Z')).toEqual({ name: 'base', theme: 'base' });
    process.env.BURROW_HOLIDAY_LOOKS = 'off';
    expect(at('2026-12-09T17:00:00Z')).toEqual({ name: 'base', theme: 'base' });
    delete process.env.BURROW_HOLIDAY_LOOKS;
    saveSettings(app.db, { holiday_looks: false });
    expect(at('2026-12-09T17:00:00Z')).toEqual({ name: 'base', theme: 'base' });
  });

  test('every holiday is a known theme with its own token block', () => {
    const tokens = readFileSync(join(import.meta.dir, '..', 'design', 'tokens.css'), 'utf8');
    for (const name of ['newyear', 'valentine', 'stpatrick', 'easter', 'independence', 'thanksgiving', 'halloween', 'christmas'] as const) {
      expect(SEASON_NAMES).toContain(name);
      expect(THEME_NAMES).toContain(name);
      expect(tokens).toContain(`:root[data-theme="${name}"]`);
      expect(seasonOfTheme(name)).toBe(name);
    }
    expect(seasonOfTheme('christmas-evergreen')).toBe('christmas');
  });
});
