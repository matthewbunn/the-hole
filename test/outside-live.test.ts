/**
 * The house as an open Outside page knows it (client/src/wall/outside/live.ts,
 * docs/LIVE-HOUSE.md), on a clock the test steps: when it reads, what a pressed
 * light shows, which of two answers counts, and what is said when the house
 * does not answer. Every light, name and reading here is made up.
 */
import { describe, expect, test } from 'bun:test';
import type { MapCommandResult, MapDevice, MapOutsideRead } from '../client/src/api.ts';
import { createOutsideLive, REASON_MS, UNHEARD_MS } from '../client/src/wall/outside/live.ts';
import { outsideLamps } from '../client/src/wall/outside/outside.ts';

const EVERY = 4_000;
const PORCH = 'light.porch';

const house = (porch: boolean | null, garage = 'Closed'): MapOutsideRead => ({
  weather: null,
  outside: {
    page: true, board: false, rest: false, motion: true, quality: 'auto', sample: false, connected: true, place: null, sun: null,
    hours: [], hours_at: null, chances: {}, air: null, snow: false, house: null,
    lights: { porch: { entity: PORCH, on: porch }, hall: { entity: 'light.hall', on: false } },
    labels: [{ place: 'door', name: null, light: 'porch' }, { place: 'garage', name: 'Garage door', value: garage, unit: null, tone: 'plain' }],
  },
});
const switched = (on: boolean): MapCommandResult => ({ ok: true, entity: { entity_id: PORCH, state: on ? 'on' : 'off' } as MapDevice });
const refused = (message: string): MapCommandResult => ({ ok: false, reason: 'unavailable', message });

type Out<Answer> = { answer: (value: Answer) => Promise<void>; fail: (error: unknown) => Promise<void> };
const settled = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

/** A page over a stand-in house: every read and every press waits until the test answers it. */
function page(first: { told: MapOutsideRead; asked: number } | null = null) {
  let at = 0;
  let id = 0;
  let seen: DocumentVisibilityState = 'visible';
  let wake = () => {};
  const timers = new Map<number, { at: number; run: () => void }>();
  const reads: Out<MapOutsideRead>[] = [];
  const presses: (Out<MapCommandResult> & { entity: string; state: string })[] = [];
  const out = <Answer>(): { asked: Promise<Answer>; given: Out<Answer> } => {
    const { promise, resolve, reject } = Promise.withResolvers<Answer>();
    return { asked: promise, given: { answer: (value) => { resolve(value); return settled(); }, fail: (error) => { reject(error); return settled(); } } };
  };
  const live = createOutsideLive({
    read: () => { const { asked, given } = out<MapOutsideRead>(); reads.push(given); return asked; },
    power: (entity, state) => { const { asked, given } = out<MapCommandResult>(); presses.push({ ...given, entity, state }); return asked; },
    now: () => at,
    schedule: (run, ms) => { timers.set(++id, { at: at + ms, run }); return id; },
    cancel: (timer) => { timers.delete(timer); },
    visibility: () => seen,
    onVisibility: (listener) => { wake = listener; return () => { wake = () => {}; }; },
  }, first);
  let drawn = 0;
  live.subscribe(() => { drawn++; });
  return {
    live, reads, presses,
    drawn: () => drawn,
    waiting: () => timers.size,
    /** Let time go by, each timer at its own moment. */
    async pass(ms: number) {
      const end = at + ms;
      for (;;) {
        const next = [...timers].filter(([, timer]) => timer.at <= end).sort(([, a], [, b]) => a.at - b.at)[0];
        if (!next) break;
        timers.delete(next[0]);
        at = next[1].at;
        next[1].run();
        await settled();
      }
      at = end;
    },
    async look(now: DocumentVisibilityState) { seen = now; wake(); await settled(); },
    /** How the porch light and the garage door stand on the page. */
    shows: () => {
      const { told } = live.says();
      if (!told) return null;
      const label = told.outside.labels[1]!;
      return [told.outside.lights.porch!.on, 'value' in label ? label.value : null];
    },
    porch: () => outsideLamps(live.says().told!.outside, null)[0]!,
  };
}

describe('reading the house', () => {
  test('at once, and then every four seconds; an answer with nothing new draws nothing', async () => {
    const { live, reads, pass, drawn, shows } = page();
    expect(live.says()).toEqual({ told: null, failed: false, off: false, reason: null });
    const stop = live.start();
    expect(reads.length).toBe(1);
    await reads[0]!.answer(house(false));
    expect([shows(), drawn()]).toEqual([[false, 'Closed'], 1]);
    await pass(EVERY - 1);
    expect(reads.length).toBe(1);
    await pass(1);
    expect(reads.length).toBe(2);
    const before = live.says();
    await reads[1]!.answer(house(false));
    expect(drawn()).toBe(1);
    // The very same object, so a page that asks again is not drawn again.
    expect(live.says()).toBe(before);
    await pass(EVERY);
    await reads[2]!.answer(house(false, 'Open'));
    expect([shows(), drawn()]).toEqual([[false, 'Open'], 2]);
    stop();
    await pass(10 * EVERY);
    expect(reads.length).toBe(3);
  });

  test('not while nobody can see the page, and at once when it is seen again', async () => {
    const { live, reads, pass, look } = page();
    live.start();
    await reads[0]!.answer(house(false));
    await look('hidden');
    await pass(60_000);
    expect(reads.length).toBe(1);
    await look('visible');
    expect(reads.length).toBe(2);
  });

  test('what the wall already holds is shown from the start, and an older answer never replaces it', async () => {
    const { live, reads, shows } = page({ told: house(true), asked: Number.MAX_SAFE_INTEGER });
    expect(shows()).toEqual([true, 'Closed']);
    live.start();
    await reads[0]!.answer(house(false));
    expect(shows()).toEqual([true, 'Closed']);
  });
});

describe('a light', () => {
  /** A page that has read the house once, with the porch light off. */
  const open = async () => {
    const it = page();
    it.live.start();
    await it.reads[0]!.answer(house(false));
    return it;
  };

  test('shows what was asked for while its command is out, and then what the house says', async () => {
    const { live, reads, presses, shows, porch } = await open();
    void live.power(porch());
    expect(presses.map(({ entity, state }) => [entity, state])).toEqual([[PORCH, 'on']]);
    expect(shows()).toEqual([true, 'Closed']);
    await presses[0]!.answer(switched(true));
    expect(shows()).toEqual([true, 'Closed']);
    // The house is read again right after, and its word counts from then on.
    expect(reads.length).toBe(2);
    await reads[1]!.answer(house(false));
    expect(shows()).toEqual([false, 'Closed']);
    void live.power(porch());
    expect(presses[1]!.state).toBe('on');
  });

  test('a read that was already out when it was pressed never puts the old state back', async () => {
    const { live, reads, presses, pass, shows, porch } = await open();
    await pass(EVERY);
    void live.power(porch());
    await presses[0]!.answer(switched(true));
    // Asked before the light was switched, landing after it.
    await reads[1]!.answer(house(false, 'Open'));
    expect(shows()).toEqual([true, 'Closed']);
    await reads[2]!.answer(house(true, 'Open'));
    expect(shows()).toEqual([true, 'Open']);
  });

  test('a read that lands while the command is out brings everything but that light', async () => {
    const { live, reads, presses, pass, shows, porch } = await open();
    void live.power(porch());
    await pass(EVERY);
    await reads[1]!.answer(house(false, 'Open'));
    expect(shows()).toEqual([true, 'Open']);
    await presses[0]!.answer(switched(true));
    expect(shows()).toEqual([true, 'Open']);
  });

  test('a refusal puts it back at once and says why, in the house’s own words, for six seconds', async () => {
    const { live, presses, pass, shows, porch } = await open();
    void live.power(porch());
    await presses[0]!.answer(refused('The porch light did not answer.'));
    expect([shows(), live.says().reason]).toEqual([[false, 'Closed'], 'The porch light did not answer.']);
    await pass(REASON_MS - 1);
    expect(live.says().reason).not.toBeNull();
    await pass(1);
    expect(live.says().reason).toBeNull();
  });

  test('a press that never reached the house says so too, and a second reason starts its own six seconds', async () => {
    const { live, reads, presses, pass, shows, porch } = await open();
    void live.power(porch());
    await presses[0]!.fail(new Error('Could not reach the server'));
    await reads[1]!.answer(house(false));
    expect([shows(), live.says().reason]).toEqual([[false, 'Closed'], 'Could not reach the server']);
    await pass(REASON_MS - 1_000);
    void live.power(porch());
    await presses[1]!.fail('no words at all');
    expect(live.says().reason).toBe('That light would not answer.');
    await pass(REASON_MS - 1);
    expect(live.says().reason).toBe('That light would not answer.');
    await pass(1);
    expect(live.says().reason).toBeNull();
  });

  test('switched, but with no word on how it stands now: what was asked for stays until the house is read again', async () => {
    const { live, reads, presses, shows, porch } = await open();
    void live.power(porch());
    await presses[0]!.answer({ ok: true });
    expect(shows()).toEqual([true, 'Closed']);
    await reads[1]!.answer(house(null));
    expect(shows()).toEqual([null, 'Closed']);
  });

  test('is asked once however often it is touched, and one that cannot be read is not asked at all', async () => {
    const { live, reads, presses, porch } = await open();
    const lamp = porch();
    void live.power(lamp);
    void live.power(lamp);
    void live.power(porch());
    expect(presses.length).toBe(1);
    await presses[0]!.answer(switched(true));
    await reads[1]!.answer(house(null));
    void live.power(porch());
    expect([porch().state, presses.length]).toEqual(['unknown', 1]);
  });
});

describe('a house that does not answer', () => {
  test('for twenty seconds what it last said stands; then its lights and labels are not known, until it answers', async () => {
    const { live, reads, pass, shows, drawn } = page();
    live.start();
    await reads[0]!.answer(house(true));
    const miss = async (from: number, to: number) => { for (let i = from; i <= to; i++) { await pass(EVERY); await reads[i]!.fail(new Error('gone')); } };
    await miss(1, UNHEARD_MS / EVERY - 1);
    expect(shows()).toEqual([true, 'Closed']);
    await miss(UNHEARD_MS / EVERY, UNHEARD_MS / EVERY);
    expect(shows()).toEqual([null, 'Can’t tell']);
    expect(live.says()).toMatchObject({ failed: false, off: false, told: { outside: { connected: false } } });
    const before = drawn();
    await miss(6, 8);
    expect(drawn()).toBe(before);
    // The same answer as the last one, and still it is news: the house is there again.
    await pass(EVERY);
    await reads[9]!.answer(house(true));
    expect([shows(), drawn()]).toEqual([[true, 'Closed'], before + 1]);
  });

  test('a page that opens on it says so, and goes on asking', async () => {
    const { live, reads, pass, shows } = page();
    live.start();
    await reads[0]!.fail(new Error('gone'));
    expect(live.says()).toMatchObject({ told: null, failed: true, off: false });
    await pass(EVERY);
    await reads[1]!.answer(house(false));
    expect([shows(), live.says().failed]).toEqual([[false, 'Closed'], false]);
  });

  test('a page that was switched off in the settings is told apart from a house that is gone', async () => {
    const { live, reads, pass } = page();
    live.start();
    await reads[0]!.answer(house(false));
    await pass(EVERY);
    await reads[1]!.fail(Object.assign(new Error('the Outside page is off'), { status: 404 }));
    expect(live.says()).toMatchObject({ off: true, reason: null });
    await pass(EVERY);
    await reads[2]!.answer(house(false));
    expect(live.says().off).toBe(false);
  });
});
