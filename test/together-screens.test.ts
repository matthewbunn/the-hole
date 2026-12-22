/**
 * Together's screens (docs/together/README.md): what the pages say, how they stay fresh, and what the kitchen wall is
 * allowed to draw. The pages are drawn from answers typed as the server's own; how they sit on a real screen is checked
 * in a browser (docs/together/README.md, "Release checks").
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TogetherOverview, TogetherSection, TogetherViews } from '../client/src/api.ts';
import { covers, marksFor } from '../client/src/kept.ts';
import { drawTo, inkPath, MAX_POINTS, MAX_STROKES, sheetFull, startLine } from '../client/src/screens/together/ink.ts';
import { startLive, type LiveEnv, type LiveState } from '../client/src/screens/together/live.ts';
import { Overview } from '../client/src/screens/together/Overview.tsx';
import type { SectionProps } from '../client/src/screens/together/parts.tsx';
import { drawPage, refusal, Trouble } from '../client/src/screens/together/Together.tsx';
import { createVoice, HINT, VOICE_BYTES, VOICE_MS, voiceData, type VoiceState } from '../client/src/screens/together/voice.ts';
import { daysAway, dayWords, falling, heading, houseTime, moment, outside, SECTION_TITLE, sectionOf, tiles, waiting } from '../client/src/screens/together/words.ts';
import type { WallPanel } from '../client/src/wall/contract.ts';
import { familyPages, WallFamily } from '../client/src/wall/views/WallFamily.tsx';

const client = (path: string) => readFileSync(join(import.meta.dir, '../client/src', path), 'utf8');
const CSS = client('screens/together/together.css');
const PEOPLE = [{ name: 'Alex', username: 'alex', glyph: 'A' }, { name: 'Sam', username: 'sam', glyph: 'S' }];
const NAMES = Object.keys(SECTION_TITLE) as TogetherSection[];

/** Nothing connected, nothing saved: the first evening. */
const QUIET: TogetherOverview = {
  people: PEOPLE, me: 'alex', now: Date.parse('2026-12-22T23:30:00Z'), zone: 'America/New_York', greeting: null, weather: null,
  days: null, celebration: null, trip: null, unread: 0, request: null, inbound: null,
  locations: PEOPLE.map(({ name }) => ({ name, room: undefined, status: 'unknown' as const })), sensors: { configured: false, connected: false },
  nextDate: undefined, nextDay: undefined, suggestion: undefined, due: undefined, pet: undefined, matches: 0, resume: undefined,
  dinner: null, meal: null, attention: 0, unknown: 0, watts: null, issues: 0, monitors: 0, offline: 0,
};
const hint = (id: TogetherSection, over: Partial<TogetherOverview>) => tiles({ ...QUIET, ...over }).find((tile) => tile.id === id)!;
const at = (alex: Partial<TogetherOverview['locations'][number]>, sam: Partial<TogetherOverview['locations'][number]>) => hint('home', {
  sensors: { configured: true, connected: true },
  locations: [{ name: 'Alex', room: undefined, status: 'unknown', ...alex }, { name: 'Sam', room: undefined, status: 'unknown', ...sam }],
}).hint;

describe('what Together says', () => {
  test('nine tiles in the approved order, each with something to do before anything is set up', () => {
    expect(tiles(QUIET).map((tile) => tile.id)).toEqual(['home', 'notes', 'dates', 'care', 'tonight', 'meals', 'memories', 'goodnight', 'utility']);
    expect(tiles(QUIET).map((tile) => tile.hint)).toEqual(['Connect room sensors', 'Send a little heart', 'Find an open evening', 'Set up a care plan',
      'Add your first pick', 'Save a favorite meal', 'Plan a trip together', 'The house is ready', 'Add a house monitor']);
    expect(tiles(QUIET).some((tile) => tile.warn)).toBe(false);
  });

  test('a tile says the one thing worth knowing, and marks what wants a look', () => {
    expect(hint('notes', { unread: 2 }).hint).toBe('Two sealed letters');
    expect(hint('dates', { nextDate: 'Stargazing', nextDay: '2026-12-23', suggestion: 'Ramen' }).hint).toBe('Stargazing on Wednesday');
    expect(hint('dates', { suggestion: 'Ramen' }).hint).toBe('Idea: Ramen');
    expect(hint('care', { pet: 'Pip', due: 'Pip · Walk' }).hint).toBe('Pip · Walk is due');
    expect(hint('care', { pet: 'Pip', due: 'Pip · Walk', request: 1 })).toMatchObject({ hint: 'Pip wants to go out', warn: true });
    expect(hint('tonight', { matches: 1 }).hint).toBe('One movie match');
    expect(hint('meals', { dinner: 'Soup', meal: 'Pasta' }).hint).toBe('Soup');
    expect(hint('memories', { trip: { title: 'The coast', days: 1 } as TogetherOverview['trip'] }).hint).toBe('The coast is tomorrow');
    expect(hint('goodnight', { attention: 1 })).toMatchObject({ hint: 'One thing to look at', warn: true });
    expect(hint('goodnight', { unknown: 3 })).toMatchObject({ hint: 'Three checks to make by hand' });
    expect(hint('utility', { issues: 2, monitors: 5 })).toMatchObject({ hint: 'Two monitors need a look', warn: true });
    // A meter that stopped answering is never the same as everything being fine.
    expect(hint('utility', { monitors: 5, offline: 1 }).hint).toBe('One reading missing');
    expect(hint('utility', { monitors: 5 }).hint).toBe('Everything is running');
  });

  test('where everyone is, and never a guess', () => {
    expect(at({ room: 'Kitchen', status: 'home' }, { room: 'Kitchen', status: 'home' })).toBe('Both in the kitchen');
    expect(at({ room: 'Kitchen', status: 'home' }, { status: 'away' })).toBe('Alex · Kitchen, Sam is out');
    expect(at({ room: 'Kitchen', status: 'home' }, { status: 'returning' })).toBe('Alex · Kitchen, Sam is on the way home');
    expect(at({ status: 'home' }, { status: 'home' })).toBe('Everyone is home');
    expect(at({ status: 'away' }, { status: 'away' })).toBe('Everyone is out');
    expect(at({ status: 'home' }, {})).toBe('Alex is home');           // Sam has no reading: nothing is said of Sam
    expect(at({}, {})).toBe('No reading right now');
    expect(hint('home', { sensors: { configured: true, connected: false } }).hint).toBe('Waiting for the house');
    expect(hint('home', { inbound: { name: 'Sam', eta: 12 } }).hint).toBe('Sam is 12 min away');
    expect(hint('home', { inbound: { name: 'Sam', eta: null } }).hint).toBe('Sam is on the way home');
  });

  test('the greeting is the house\'s evening, by name on a phone and on the wall only for the one standing there', () => {
    expect(heading(QUIET, false)).toEqual({ title: 'Good evening, Alex', line: 'A place for the two of you' });
    expect(heading(QUIET, true).title).toBe('Good evening');
    expect(heading({ ...QUIET, me: null, greeting: 'Sam' }, true).title).toBe('Good evening, Sam');
    expect(heading({ ...QUIET, now: Date.parse('2026-12-22T13:00:00Z') }, false).title).toBe('Good morning, Alex');
    expect(heading({ ...QUIET, days: 1247, weather: { condition: 'snowy' } as TogetherOverview['weather'] }, false).line).toBe('Snow coming down · 1,247 days together');
    expect(outside('made-up')).toBeNull();
    expect(outside('constructor')).toBeNull();
    expect(['rainy', 'pouring', 'snowy', 'snowy-rainy', 'hail', 'lightning', 'lightning-rainy', 'sunny', undefined].map(falling))
      .toEqual(['rain', 'rain', 'snow', 'snow', 'snow', 'storm', 'storm', null, null]);
  });

  test('days and times as people say them', () => {
    const now = new Date(2026, 11, 22, 18, 0).getTime();
    const on = (day: number, hour: number) => moment(new Date(2026, 11, day, hour, 5).getTime(), now);
    expect([on(22, 9), on(21, 9), on(23, 9), on(19, 9), on(1, 9)]).toEqual(['9:05 AM', 'yesterday 9:05 AM', 'tomorrow 9:05 AM', 'Sat 9:05 AM', 'Dec 1, 9:05 AM']);
    expect([0, 1, -1, 17, -3].map(daysAway)).toEqual(['Today', 'Tomorrow', 'Yesterday', 'In 17 days', '3 days ago']);
    expect(['00:05', '12:00', '14:30'].map(houseTime)).toEqual(['12:05 AM', '12:00 PM', '2:30 PM']);
    expect(dayWords('2027-01-08')).toBe('January 8, 2027');
    expect(dayWords('not a day')).toBe('not a day');
  });

  test('Home\'s line names at most two things, the most pressing first', () => {
    const busy = { ...QUIET, unread: 1, request: 1, pet: 'Pip', inbound: { name: 'Sam', eta: 5 }, days: 10 };
    expect(waiting(busy)).toBe('Pip wants to go out · One sealed letter');
    expect(waiting({ ...QUIET, inbound: busy.inbound, trip: { title: 'The coast', days: 40 } as TogetherOverview['trip'] })).toBe('Sam is 5 min away');
    expect(waiting({ ...QUIET, days: 10 })).toBe('10 days together');
    expect(waiting(QUIET)).toBe('A place for the two of you');
  });

  test('a page has an address of its own, and only the nine do', () => {
    expect(NAMES.map((name) => sectionOf(`/together/${name}`))).toEqual(NAMES);
    for (const path of ['/together', '/together/', '/together/nope', '/together/constructor', '/together/notes/1', '/x/together/notes']) expect(sectionOf(path), path).toBeNull();
  });

  test('a refusal is told in the house\'s words; a lost answer never claims the change failed', () => {
    const error = (status: number, message: string) => Object.assign(new Error(message), { status });
    expect(refusal(error(409, 'x'))).toContain('changed on the other phone');
    expect(refusal(error(400, 'Pick a day.'))).toBe('Pick a day.');
    expect(refusal(error(500, 'stack'))).toContain('may not be saved');
    expect(refusal(new TypeError('Failed to fetch'))).toContain('may not be saved');
  });
});

/** A house whose answers land when the test says so, and a clock turned by hand. */
function liveRig() {
  let shown: LiveState<string> = { data: null, at: null, trouble: null };
  let visible = true, now = 1000, returned: (() => void) | null = null;
  const asks: { land: (text: string) => Promise<void>; fail: (status?: number) => Promise<void>; signal: AbortSignal }[] = [];
  const timers = new Map<number, { run: () => void; ms: number }>();
  let last = 0;
  const env: LiveEnv = {
    visible: () => visible,
    onReturn: (listener) => { returned = listener; return () => { returned = null; }; },
    schedule: (run, ms) => { timers.set(++last, { run, ms }); return last; },
    cancel: (timer) => { timers.delete(timer); },
    now: () => now,
  };
  const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  const reader = startLive<string>({
    read: (signal) => new Promise((resolve, reject) => asks.push({
      signal,
      land: async (text) => { resolve(text); await settle(); },
      fail: async (status) => { reject(Object.assign(new Error('no'), status ? { status } : {})); await settle(); },
    })),
    every: 30_000, show: (update) => { shown = update(shown); }, env,
  });
  return {
    reader, asks, timers, settle, shown: () => shown, clock: (ms: number) => { now = ms; }, listening: () => returned !== null,
    turn: async () => { const [[id, timer]] = [...timers]; timers.delete(id!); timer!.run(); await settle(); },
    look: async (on: boolean) => { visible = on; returned?.(); await settle(); },
  };
}

describe('a page keeps itself fresh', () => {
  test('it asks at once, then on one timer, and not at all while nobody can see it', async () => {
    const rig = liveRig();
    expect(rig.asks).toHaveLength(1);
    await rig.asks[0]!.land('one');
    expect(rig.shown()).toEqual({ data: 'one', at: 1000, trouble: null });
    expect([...rig.timers.values()].map((timer) => timer.ms)).toEqual([30_000]);
    await rig.look(false);
    expect(rig.timers.size).toBe(0);
    await rig.look(true);
    expect(rig.asks).toHaveLength(2);
    await rig.asks[1]!.land('two');
    expect(rig.timers.size).toBe(1);
  });

  test('an older answer never replaces a newer one, and a change beats every read already out', async () => {
    const rig = liveRig();
    void rig.reader.refresh();
    await rig.asks[1]!.land('new');
    await rig.asks[0]!.land('old');
    expect(rig.shown().data).toBe('new');
    void rig.reader.refresh();
    rig.reader.take('saved');
    await rig.asks[2]!.land('before the change');
    expect(rig.shown().data).toBe('saved');
  });

  test('a lost read keeps the page and its age; an answer that it is not theirs any more empties it', async () => {
    const rig = liveRig();
    await rig.asks[0]!.land('one');
    rig.clock(9000);
    await rig.turn();
    await rig.asks[1]!.fail();
    expect(rig.shown()).toEqual({ data: 'one', at: 1000, trouble: 'lost' });
    for (const status of [401, 403, 404, 410]) {
      const other = liveRig();
      await other.asks[0]!.land('private');
      await other.turn();
      await other.asks[1]!.fail(status);
      expect(other.shown(), String(status)).toEqual({ data: null, at: null, trouble: 'gone' });
    }
  });

  test('a page that was left asks nothing more and shows nothing that lands late', async () => {
    const rig = liveRig();
    rig.reader.stop();
    expect(rig.asks[0]!.signal.aborted).toBe(true);
    await rig.asks[0]!.land('late');
    expect(rig.shown().data).toBeNull();
    expect(rig.timers.size).toBe(0);
    expect(rig.listening()).toBe(false);
  });
});

describe('a drawing', () => {
  test('a dot is drawn, a finger at rest adds nothing, and the sheet fits the house\'s limits', () => {
    const dot = startLine([], [500, 1000]);
    expect(inkPath(dot[0]!)).toBe('500,500 500,500');
    expect(drawTo(dot, [500, 1000])).toBe(dot);
    expect(drawTo(dot, [510, 990])[0]!.p).toEqual([[500, 1000], [510, 990]]);
    expect(drawTo([], [1, 1])).toEqual([]);
    const many = Array.from({ length: MAX_STROKES }, () => ({ p: [[1, 1]] as [number, number][] }));
    expect(startLine(many, [2, 2])).toBe(many);
    const long = [{ p: Array.from({ length: MAX_POINTS }, (_, i) => [i % 1000, 1] as [number, number]) }];
    expect(sheetFull(long)).toBe(true);
    expect(drawTo(long, [3, 3])).toBe(long);
  });
});

/** A phone with a microphone the test can watch. */
function voiceRig(options: { supported?: boolean; refuse?: boolean; kept?: string } = {}) {
  let open = 0, state: VoiceState | null = null, answer = () => {};
  const timers: { run: () => void; ms: number }[] = [];
  const made: Record<string, (event: unknown) => void>[] = [];
  const voice = createVoice((next) => { state = next; }, options.kept ?? null, {
    supported: options.supported ?? true,
    microphone: () => new Promise((resolve, reject) => {
      answer = () => {
        if (options.refuse) { reject(new Error('denied')); return; }
        open += 1;
        resolve({ getTracks: () => [{ stop: () => { open -= 1; } }] } as unknown as MediaStream);
      };
    }),
    recorder: () => {
      const recorder = { state: 'inactive', mimeType: 'audio/webm', start() { this.state = 'recording'; }, stop() { this.state = 'inactive'; } };
      made.push(recorder as never);
      return recorder as unknown as MediaRecorder;
    },
    toUrl: async (clip) => `data:${clip.type};base64,${clip.size}`,
    schedule: (run, ms) => { timers.push({ run, ms }); return 1 as never; },
    cancel: () => {},
  });
  const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  return {
    voice, timers, open: () => open, state: () => state ?? voice.state(),
    allow: async () => { answer(); await settle(); },
    /** The recorder hands over what it heard and says it stopped, as a browser does after `stop`. */
    heard: async (bytes: number) => { made.at(-1)!.ondataavailable!({ data: new Blob([new Uint8Array(bytes)]) }); made.at(-1)!.onstop!({}); await settle(); },
    broke: () => made.at(-1)!.onerror!({}),
  };
}

describe('the microphone is let go the moment it is not needed', () => {
  test('when the recording stops, by hand or after 20 seconds', async () => {
    for (const end of ['hand', 'clock']) {
      const rig = voiceRig();
      void rig.voice.start();
      expect(rig.state().at).toBe('asking');
      await rig.allow();
      expect([rig.state().at, rig.open()]).toEqual(['recording', 1]);
      expect(rig.timers[0]!.ms).toBe(VOICE_MS);
      if (end === 'hand') rig.voice.stop(); else rig.timers[0]!.run();
      expect(rig.open()).toBe(0);
      await rig.heard(12);
      expect(voiceData(rig.state())).toBe('12');
    }
  });

  test('when the note is put away, also while the phone is still asking for permission', async () => {
    const asking = voiceRig();
    void asking.voice.start();
    asking.voice.close();
    await asking.allow();
    expect(asking.open()).toBe(0);
    const recording = voiceRig();
    void recording.voice.start();
    await recording.allow();
    recording.voice.close();
    expect(recording.open()).toBe(0);
    await recording.heard(12);
    expect(voiceData(recording.state())).toBeNull();     // what lands after leaving is not kept
  });

  test('when it breaks or is refused, and a recording too long or empty is not kept', async () => {
    const broken = voiceRig();
    void broken.voice.start();
    await broken.allow();
    broken.broke();
    expect([broken.open(), broken.state().at]).toEqual([0, 'idle']);
    const refused = voiceRig({ refuse: true });
    void refused.voice.start();
    await refused.allow();
    expect(refused.state()).toMatchObject({ at: 'idle', note: expect.stringContaining('did not open') });
    for (const bytes of [0, VOICE_BYTES + 1]) {
      const rig = voiceRig();
      void rig.voice.start();
      await rig.allow();
      rig.voice.stop();
      await rig.heard(bytes);
      expect(rig.state().at, String(bytes)).toBe('idle');
    }
  });

  test('a recording kept with its note comes back, and a browser that cannot record says so', () => {
    const rig = voiceRig({ kept: 'data:audio/webm;base64,AAAA' });
    expect(voiceData(rig.voice.state())).toBe('AAAA');
    rig.voice.remove();
    expect(rig.voice.state()).toEqual({ at: 'idle', note: HINT });
    expect(voiceRig({ supported: false }).voice.state().at).toBe('unsupported');
  });
});

const many = <T,>(count: number, one: (index: number) => T) => Array.from({ length: count }, (_, index) => one(index));
const NOW = Date.now();
const ROOM = { id: 'kitchen', label: 'Kitchen', floor: 1 as const, cx: 40, cy: 30 };
/** The fullest answers a page can be given, with private words the wall must not find a way to show. */
const FULL: TogetherViews = {
  home: {
    people: [{ name: 'Alex', username: 'alex', glyph: 'A', status: 'home', room: ROOM, etaMinutes: null }, { name: 'Sam', username: 'sam', glyph: 'S', status: 'returning', room: null, etaMinutes: 12 }],
    dog: { name: 'Pip', glyph: '', room: ROOM }, greeting: 'Alex', weather: null, configured: true, connected: true, welcome: false,
    changes: [{ at: NOW, label: 'Alex', from: 'Out', to: 'Kitchen' }],
  } as unknown as TogetherViews['home'],
  notes: {
    unread: 1, canNotify: false, canPrint: false,
    notes: [{ id: 'n1', from: 'sam', to: 'alex', delivered: NOW, seen: null, due: null, heart: false, drawing: true, voice: false }],
  } as unknown as TogetherViews['notes'],
  dates: {
    budget: 60, calendar: 'local', next: { title: 'Stargazing', day: '2026-12-23', time: '5:00 PM' }, suggestion: { id: 'i1', title: 'Ramen', kind: 'restaurant', cost: 45, minutes: 90, outdoors: false, day: '2026-12-22', time: '5:00 PM', condition: 'snowy' },
    suggestions: [{ id: 'i1', title: 'Ramen', kind: 'restaurant', cost: 45, minutes: 90, outdoors: false, favorite: true, slots: [{ start: 1, day: '2026-12-22', time: '5:00 PM', condition: null }] }],
    favorites: [{ id: 'f1', title: 'The lake', kind: 'activity', cost: 0, minutes: 120, outdoors: true }],
    plans: [{ id: 'p1', title: 'Stargazing', day: '2026-12-23', time: '5:00 PM', ical: 'BEGIN' }],
  } as unknown as TogetherViews['dates'],
  care: {
    today: '2026-12-22', request: NOW,
    pets: [{ id: 'pip', name: 'Pip', icon: null, items: many(9, (i) => ({ id: `c${i}`, label: `Care ${i}`, due: i > 0, due_at: null, last_at: i ? null : new Date(NOW).toISOString(), by: 'Sam', undo_id: i ? null : 'u1' })) }],
    visits: many(3, (i) => ({ id: `v${i}`, pet: 'pip', label: `Visit ${i}`, date: '2026-12-30', time: '10:00', doneBy: null, when: NOW })),
  } as unknown as TogetherViews['care'],
  tonight: {
    jellyfin: 'online', autoPlay: false, launch: undefined,
    picks: [{ id: 'local-1', title: 'Arrival', local: true, mine: 'yes' }], matches: many(9, (i) => ({ id: `m${i}`, title: `Match ${i}`, match: true, year: 1999 })),
    resume: many(8, (i) => ({ id: `r${i}`, title: `Half ${i}`, progress: 40, play: true, link: 'https://films.example/1' })),
    latest: many(8, (i) => ({ title: `Show ${i}`, sub: 'S01E02', ready: true, at: null })),
  } as unknown as TogetherViews['tonight'],
  meals: {
    today: '2026-12-22', tonight: 'Soup', suggestion: 'Pasta',
    meals: [{ id: 'e1', name: 'Pasta', ingredients: ['Lemon'], likes: 2, liked: true, needed: ['Lemon'], toBuy: ['Lemon'], ready: false }],
    pantry: [{ name: 'Coffee', code: null, stocked: false }],
  } as unknown as TogetherViews['meals'],
  memories: {
    today: '2026-12-22', since: '2023-07-24', days: 1247, anniversary: '2027-07-24', celebration: null, connected: true, photosEnabled: true, birthdayPhotos: [],
    trip: { title: 'The coast', days: 17 }, birthday: { name: 'Sam', next: '2027-03-01', message: 'the surprise', photos: [] },
    entries: many(3, (i) => ({
      id: `t${i}`, kind: 'trip', title: `Trip ${i}`, day: '2027-01-08', days: 17, total: 1, packed: 0, items: [{ id: 'x', label: 'Passports', packedBy: null }],
      photos: many(2, (p) => ({ id: `ph${p}`, src: `/photo/${i}/${p}`, motion: null })),
    })),
  } as unknown as TogetherViews['memories'],
  goodnight: {
    connected: true, configured: true, canRun: true, justSent: false, attention: 11, unknown: 1, tomorrow: '2026-12-23', calendar: 'connected',
    checks: many(14, (i) => ({ group: 'windows', label: `Window ${i}`, value: 'Open', status: i < 11 ? 'attention' : 'ok' })), unmonitored: ['alarms'],
    events: many(9, (i) => ({ time: `${i + 1}:30 PM`, title: 'Calendar event' })),
  } as unknown as TogetherViews['goodnight'],
  utility: {
    connected: true, location: { label: 'Study', floor: 1, x: 40, y: 60 }, watts: 200, missingMeters: 1, attention: 5, unknown: 5, ghosts: 3, currency: 'USD', dailyCost: 0.9,
    monitors: many(15, (i) => ({ label: `System ${i}`, kind: 'Storage', health: (['ok', 'attention', 'unknown'] as const)[i % 3]!, value: '5% used', percent: 5 })),
    rooms: many(2, (r) => ({ label: `Room ${r}`, floor: 1, x: 10, y: 10, watts: 100, devices: many(9, (i) => ({ label: `Meter ${r}.${i}`, watts: 10, overStandby: true })) })),
  },
};
function page<N extends TogetherSection>(name: N, wall: boolean, data: TogetherViews[N] = FULL[name]): string {
  const props: SectionProps<N> = { data, wall, people: PEOPLE, me: wall ? null : 'alex', busy: false, act: async () => true, open: () => {}, say: () => {} };
  return renderToStaticMarkup(drawPage(name, props));
}
/** Every button's name, as a screen reader says it. */
const buttons = (html: string) => [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/gs)].map(([, tag, inside]) => /aria-label="([^"]*)"/.exec(tag!)?.[1] ?? inside!.replace(/<[^>]*>/g, ''));
/** The rows a card draws at once. */
const rowsOf = (html: string) => html.split('<section').slice(1).map((card) => card.split('class="tg-line').length - 1);

describe('the kitchen wall only looks', () => {
  test('no page on the wall has a form, a field, a link out or a button that changes something', () => {
    for (const name of NAMES) {
      const html = page(name, true);
      expect(html, name).not.toMatch(/<(form|input|select|textarea|audio|a|details)[ >]/);
      for (const label of buttons(html)) expect(label, name).toMatch(/^(Previous|Next) |^(Downstairs|Upstairs)$|(Find|Shown)$/);
    }
  });

  test('it says how many letters wait and nothing of them, and shows no private list', () => {
    const notes = page('notes', true);
    expect(notes).toContain('One sealed letter');
    expect(notes).not.toMatch(/Drawing|From Sam/);
    expect(page('memories', true)).not.toMatch(/Passports|the surprise/);
    expect(page('home', true)).not.toContain('The last 24 hours');
    expect(page('tonight', true)).not.toMatch(/Arrival|Your answers|Play on TV/);
  });

  test('a long list turns its pages: no card draws more rows than its place holds', () => {
    expect(rowsOf(page('goodnight', true))).toEqual([4, 5]);       // five lines of checks fit, six events: the turn takes one
    expect(rowsOf(page('tonight', true))).toEqual([5, 5, 5]);
    expect(rowsOf(page('utility', true))).toEqual([6, 3]);         // systems stand two to a line
    expect(rowsOf(page('care', true))).toEqual([0, 3, 3]);         // the dog's request takes two of the six lines
    expect(rowsOf(page('care', true, { ...FULL.care, request: null }))).toEqual([5, 3]);
    const short = { ...FULL.goodnight, checks: FULL.goodnight.checks.slice(0, 4), unmonitored: [] };
    expect(rowsOf(page('goodnight', true, short))[0]).toBe(4);     // what fits is not turned
    expect(page('goodnight', true, short)).not.toContain('Next checks');
    expect(rowsOf(page('goodnight', false))[0]).toBe(15);          // a phone scrolls
  });

  test('with several pets the wall shows one at a time, first the one with something due', () => {
    const rested = { ...FULL.care.pets[0]!, id: 'b', name: 'Biscuit', items: FULL.care.pets[0]!.items.slice(0, 1) };
    const html = page('care', true, { ...FULL.care, request: null, pets: [rested, FULL.care.pets[0]!] });
    expect(html).toMatch(/aria-pressed="false">Biscuit<.*aria-pressed="true">Pip</);
    expect(rowsOf(html)[0]).toBe(4);
  });

  test('its words and buttons stay readable and reachable from the room: 20 px and 64 px', () => {
    const wall = Number(/\.tg-wall \{[^}]*font: (\d+)px/.exec(CSS)?.[1]);
    expect(wall).toBe(26);
    expect(CSS).toMatch(/\.tg-wall \{[^}]*--tap-target: 64px;/);
    const shared = CSS.slice(0, CSS.indexOf('@media (max-width: 850px)')).replace(/\/\*.*?\*\//gs, '');
    const small = [...shared.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) =>
      [...body!.matchAll(/font(?:-size)?:[^;]*?(\d*\.\d+)em/g)].filter((size) => Number(size[1]) * wall < 20).map(() => selector!.trim()));
    expect(small).toEqual(['.tg-brow']);                           // the portal's own line; the wall's bar says where this is
  });

  test('FAMILY offers the page only while the two of them allow it, and never over Zone Mode', () => {
    expect(familyPages('tasks', false, false).pages.map((one) => one.id)).toEqual(['tasks', 'more']);
    expect(familyPages('together', true, false)).toMatchObject({ shown: 'together', pages: [{ id: 'tasks' }, { id: 'more' }, { id: 'together' }] });
    expect(familyPages('together', false, false).shown).toBe('tasks');
    expect(familyPages('together', true, true).shown).toBe('tasks');
    const bar = (map: unknown) => renderToStaticMarkup(createElement(WallFamily, {
      panel: { today: '2026-12-22T16:00:00.000Z', season: { name: 'base' }, blocks: { map } } as unknown as WallPanel, reload: async () => {}, onHome: () => {}, focusPerson: null,
    }));
    expect(bar({ together: true })).toContain('data-wall-page="together"');
    expect(bar({})).not.toContain('data-wall-page="together"');
    expect(bar({ together: true })).not.toContain('tg-wall');      // nothing is read until somebody opens it
  });
});

describe('on a phone', () => {
  test('every page draws, full and before anything is set up', () => {
    for (const name of NAMES) expect(page(name, false).length, name).toBeGreaterThan(200);
    const bare = {
      home: { ...FULL.home, people: FULL.home.people.map((one) => ({ ...one, room: null, status: 'unknown', etaMinutes: null })), dog: null, greeting: null, configured: false, connected: false, welcome: null, changes: null },
      notes: { ...FULL.notes, notes: [], unread: 0 }, dates: { ...FULL.dates, next: null, suggestion: null, suggestions: [], favorites: [], plans: [] },
      care: { ...FULL.care, pets: [], visits: [], request: null }, tonight: { ...FULL.tonight, jellyfin: 'off', picks: [], matches: [], resume: [], latest: [] },
      meals: { ...FULL.meals, tonight: null, meals: [], pantry: [] }, memories: { ...FULL.memories, since: null, days: null, anniversary: null, trip: null, birthday: null, entries: [], connected: false, photosEnabled: false },
      goodnight: { ...FULL.goodnight, connected: false, configured: false, canRun: false, checks: [], events: [], attention: 0, calendar: 'off' },
      utility: { ...FULL.utility, connected: false, location: null, watts: null, dailyCost: null, monitors: [], rooms: [], attention: 0, unknown: 0, ghosts: 0, missingMeters: 0 },
    } as unknown as TogetherViews;
    for (const name of NAMES) for (const wall of [false, true]) expect(page(name, wall, bare[name]), name).not.toMatch(/undefined|null|NaN/);
    expect(page('utility', false, bare.utility)).toContain('No reading');       // never 0 W for a meter that is not there
  });

  test('something that cannot be taken back asks first, and a second tap while the house works does nothing', () => {
    expect(page('memories', false)).toContain('Remove this page');
    expect(page('memories', false)).not.toContain('Remove the page and its lists?');
    const props: SectionProps<'care'> = { data: FULL.care, wall: false, people: PEOPLE, me: 'alex', busy: true, act: async () => true, open: () => {}, say: () => {} };
    const busy = renderToStaticMarkup(drawPage('care', props));
    expect(busy).toMatch(/aria-disabled="true" data-busy="true">I’m on it</);
    expect(busy).not.toMatch(/<button[^>]* disabled/);                          // it keeps its focus
  });

  test('the overview: a heart for the other one on a phone, never on the wall; a birthday is on both', () => {
    const party = { ...QUIET, celebration: { kind: 'birthday', title: 'Happy birthday, Sam', message: 'From us both', photo: null } as TogetherOverview['celebration'] };
    const phone = renderToStaticMarkup(createElement(Overview, { view: party, wall: false, house: 'Hearth', open: () => {}, heart: () => {} }));
    expect(phone).toContain('aria-label="Send Sam a heart"');
    expect(phone).not.toContain('aria-label="Send Alex a heart"');
    const wall = renderToStaticMarkup(createElement(Overview, { view: { ...party, me: null }, wall: true, open: () => {} }));
    expect(wall).not.toContain('a heart"');
    for (const html of [phone, wall]) expect(html).toContain('Happy birthday, Sam');
    expect(phone.split('<button type="button" class="tg-tile"')).toHaveLength(10);
  });

  test('a page the house stopped answering for says how old it is and offers another try', () => {
    const say = (at: number | null, trouble: 'lost' | 'gone' | null) => renderToStaticMarkup(createElement(Trouble, { live: { at, trouble, refresh: async () => {} } }));
    expect(say(new Date(2026, 11, 22, 9, 41).getTime(), 'lost')).toContain('This is from 9:41 AM.');
    expect(say(null, 'lost')).toContain('The house is not answering.');
    expect(say(1, null)).toBe('');
  });

  test('a dinner picked here is Groceries\' own, so a kept Groceries page is read again', () => {
    expect(covers(marksFor('/api/m/map/together/meals', 'POST'), '/api/m/grocery/state')).toBe(true);
  });

  test('the way in is Home\'s, for the two of them only, and the page is the admins\' in the app as on the server', () => {
    expect(client('screens/Home.tsx')).toContain('{widgets.map?.together ? <TogetherDoor go={go} /> : null}');
    expect(client('App.tsx')).toContain("(path === '/together' || sectionOf(path)) && me.role === 'admin' ? (");
  });
});
