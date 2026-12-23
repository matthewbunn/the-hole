/**
 * Outside on the wall (docs/LIVE-HOUSE.md), drawn from a made-up house: THE
 * HOUSE's second page, the strip of hours under a finger, the sky behind the
 * home board, the resting screen, and their switches. What each says for what
 * it knows, what a finger can switch, and that nothing falls off the wall. How
 * the picture looks is checked by eye; here no picture is drawn.
 */
import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MapOutside, MapWeather, WallSettings } from '../client/src/api.ts';
import { WALL_H, WALL_W, type WallPanel } from '../client/src/wall/contract.ts';
import { FRONT_IDLE_MS } from '../client/src/wall/front/front.ts';
import { FrontPage } from '../client/src/wall/front/FrontPage.tsx';
import { setHouseTimeZone } from '../client/src/wall/home/header.ts';
import { WallHeader } from '../client/src/wall/home/WallHeader.tsx';
import { WallOutsideContext, type WallOutside } from '../client/src/wall/outside/context.ts';
import { useHouse, type OutsideDoor } from '../client/src/wall/outside/house-read.ts';
import { HoursStrip, type StripLook } from '../client/src/wall/outside/HoursStrip.tsx';
import { OutsideBoardSky } from '../client/src/wall/outside/OutsideBoardSky.tsx';
import { OutsidePageView, type OutsidePageViewProps } from '../client/src/wall/outside/OutsidePage.tsx';
import { OutsideRestView, type OutsideRestViewProps } from '../client/src/wall/outside/OutsideRest.tsx';
import { outsideNews, unheard, type OutsidePick } from '../client/src/wall/outside/outside.ts';
import { OutsideSection } from '../client/src/wall/settings/WallSettings.tsx';
import { initialTimersState, type TimersState } from '../client/src/wall/timers/model.ts';
import { TimersShow } from '../client/src/wall/timers/Timers.tsx';
import { WallViewHost } from '../client/src/wall/views/WallViewHost.tsx';
import { HeaderWeather } from '../client/src/wall/weather/HeaderWeather.tsx';
import { ago, box, HOUR, HOUSE, lived, MIN, NOW, outside, tags, values, weather, words, ZONE } from './fixtures/outside.ts';
import { element } from './fixtures/prayer-session-harness.ts';
import { installTinyDom, type TinyElement } from './fixtures/tiny-dom.ts';

beforeAll(() => { setHouseTimeZone(ZONE); });
afterAll(() => { setHouseTimeZone(null); });

const css = (path: string) => readFileSync(join(import.meta.dir, '../client/src', path), 'utf8');
const draw = (node: ReactElement) => renderToStaticMarkup(node);
const NINE = Date.parse('2026-12-23T02:00:00Z');
const nothing = () => {};

// ---------------------------------------------------------------- the page on the wall

type Drawn = { weather?: MapWeather | null; outside?: MapOutside } & Partial<Pick<OutsidePageViewProps, 'house' | 'pick' | 'drawn' | 'calm' | 'lights' | 'reason'>>;

function wall({ weather: given = weather(), outside: told = lived(), ...more }: Drawn = {}): string {
  return draw(createElement(OutsidePageView, {
    read: { weather: given, outside: told }, news: outsideNews(given ?? undefined, told, NOW, more.pick), now: NOW, house: HOUSE, pick: null,
    drawn: true, calm: false, lights: false, reason: null, onPick: nothing, onLights: nothing, onLamp: nothing, onHome: nothing, onMap: nothing, ...more,
  }));
}

describe('the page on the wall', () => {
  test('says the weather there is, the day’s span, each number, the coming hours and seven days', () => {
    const page = words(wall());
    expect(page).toContain('Tuesday, December 22 4:50 PM');
    expect(page).toContain('Now 31° Partly cloudy ↑ 33° ↓ 17° · Feels like 24°');
    expect(page).toContain('Wind 8 mph W Snow 0% Humidity 61% Pressure 30.1 inHg');
    expect(page).not.toContain('Sample weather');
    expect(values(wall(), 'aria-label').filter((label) => label.includes('high'))).toEqual([
      'Today, Snow, 90 percent, high 33, low 17', 'Wednesday, December 23, Sunny, high 34, low 18', 'Thursday, December 24, Rain, high 35, low 19',
      'Friday, December 25, Cloudy, high 36, low 20', 'Saturday, December 26, Cloudy, high 37, low 21', 'Sunday, December 27, Cloudy, high 38, low 22',
      'Monday, December 28, Cloudy, high 39, low 23',
    ]);
    expect(wall()).toContain('aria-valuetext="Now"');
    expect(words(wall({ outside: lived({ sample: true }) }))).toContain('Now Sample weather');
  });

  test('a window in the picture is a switch, and so is its label; a door, a car and the meter are only read', () => {
    const page = wall();
    const spots = tags(page, 'wall-outside-spot');
    expect(spots.map((spot) => [/aria-label="([^"]*)"/.exec(spot)![1], /aria-pressed="(\w+)"/.exec(spot)![1], spot.includes('disabled')])).toEqual([
      ['Porch', 'true', false], ['Living room', 'true', false], ['Garage', 'false', false], ['Patio', 'false', true],
    ]);
    const labels = [...page.matchAll(/<(button|div)([^>]*class="wall-outside-pin"[^>]*)>(.*?)<\/\1>/g)].map(([, tag, set, inner]) => [tag, /data-tone="(\w+)"/.exec(set!)![1], set!.includes('disabled'), words(inner!)]);
    expect(labels).toEqual([
      ['button', 'on', false, 'Porch On'], ['div', 'look', false, 'Garage door Open'], ['div', 'flow', false, 'Car Charging 82%'],
      ['div', 'flow', false, 'From the grid 2.4 kW'], ['button', 'unknown', true, 'Patio Can’t tell'],
    ]);
  });

  test('every switch and every label is on the wall, and no switch is smaller than a finger', () => {
    const page = wall({ outside: lived({ lights: Object.fromEntries(Object.keys(HOUSE.lights).map((id) => [id, { entity: `light.${id}`, on: true }])) }) });
    const spots = tags(page, 'wall-outside-spot');
    expect(spots.length).toBe(Object.keys(HOUSE.lights).length);
    for (const spot of spots) {
      const { left, top, width, height } = box(spot);
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(64);
      expect([left >= 0, top >= 0, left + width <= WALL_W, top + height <= WALL_H]).toEqual([true, true, true, true]);
    }
    for (const label of tags(page, 'wall-outside-pin')) expect(box(label).top + 72).toBeLessThan(WALL_H - 214 - 14);
    const sheet = css('wall/outside/outside.css');
    for (const [name, least] of [['.wall-outside-bar button', 72], ['.wall-outside-pin', 72], ['.wall-outside-back', 66], ['.wall-outside-swap', 68], ['.wall-outside-day', 195]] as const) {
      const rule = [...sheet.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(([, selector]) => selector!.replace(/\/\*[\s\S]*?\*\//g, '').trim() === name)![2]!;
      expect([name, Number(/(?:^|[;\s])height:\s*(\d+)px/.exec(rule)![1])]).toEqual([name, least]);
    }
    for (const [, size] of sheet.matchAll(/font(?:-size)?:[^;]*?(\d+)px/g)) expect(Number(size)).toBeGreaterThanOrEqual(20);
  });

  test('power on its way in runs along its own line, and nothing moves for someone who asked for that', () => {
    expect(tags(wall(), 'wall-outside-spark').length).toBe(3);
    expect(tags(wall({ calm: true }), 'wall-outside-spark')).toEqual([]);
    expect(wall({ calm: true })).toContain(`d="${HOUSE.places.power!.path}"`);
  });

  test('a picked hour is marked as a forecast, with a way back; the labels step aside and stay as they are now', () => {
    const page = wall({ pick: { kind: 'hour', at: NINE } });
    expect(page).toContain('<div class="wall-outside" data-ahead="">');
    expect(page).toContain('data-kind="forecast"');
    expect(words(page)).toContain('9 PM Forecast 25° Cloudy ↑ 33° ↓ 17°');
    expect(words(page)).toContain('Back to now');
    expect(page).toContain('aria-valuetext="9 PM, Cloudy, 25°"');
    expect(words(page)).toContain('Garage door Open');
    expect(css('wall/outside/outside.css')).toContain('[data-ahead] .wall-outside-pin { visibility: hidden; }');
    const day = wall({ pick: { kind: 'day', day: '2026-12-25' } });
    expect(words(day)).toContain('Friday Forecast 36° Cloudy Low 20°');
    expect(day).toContain('aria-pressed="true" aria-label="Friday, December 25, Cloudy, high 36, low 20"');
  });

  test('an old reading keeps its number and says its age; no reading says why, and never shows a number', () => {
    const old = words(wall({ weather: weather({}, { observed_at: ago(3 * HOUR), stale: true }) }));
    expect(old).toContain('Last word 3 hours old 31° Partly cloudy No news since 1:50 PM, so the sky follows the clock and shows no rain or snow.');
    const gone = lived({ connected: false });
    expect(words(wall({ outside: unheard(gone), weather: weather({}, { observed_at: ago(10 * MIN), stale: true }) }))).toContain('The house is not answering, so the sky follows the clock.');
    const none = wall({ weather: null, outside: lived({ hours: [], hours_at: null }) });
    expect(words(none)).toContain('Now No weather yet The sky follows the clock until a weather source is named.');
    expect([none.includes('wall-outside-big'), none.includes('aria-label="Forecast"')]).toEqual([false, false]);
  });

  test('a house that does not answer knows no lamp and no door, and keeps its forecast', () => {
    const page = wall({ outside: unheard(lived()) });
    expect(words(page).match(/Can’t tell/g)!.length).toBe(5);
    expect(tags(page, 'wall-outside-spot').every((spot) => spot.includes('disabled'))).toBe(true);
    expect(words(page)).toContain('Lights can’t tell');
    expect(page).toContain('aria-label="The next 24 hours"');
  });

  test('a source with no hours leaves one line in their place, and one with no forecast at all another', () => {
    expect(words(wall({ outside: lived({ hours: [], hours_at: null }) }))).toContain('No hours to show from this weather source. Today');
    expect(words(wall({ weather: weather({ forecast: [] }), outside: lived({ hours: [], hours_at: null }) }))).toContain('No forecast from the last two hours.');
  });

  test('with no picture the labels are a list, still switches; while the house is on its way nothing is said of it', () => {
    for (const page of [wall({ drawn: false }), wall({ house: null })]) {
      expect(words(page)).toContain('The picture of the house did not load. It is asked for again every minute.');
      expect(tags(page, 'wall-outside-spot')).toEqual([]);
      expect(tags(page, 'wall-outside-pin').length).toBe(5);
      expect(tags(page, 'wall-outside-pin').every((pin) => !pin.includes('left:'))).toBe(true);
    }
    const waiting = wall({ house: undefined });
    expect([waiting.includes('wall-outside-pin'), words(waiting).includes('did not load'), words(waiting).includes('31°')]).toEqual([false, false, true]);
  });

  test('the lights take the forecast’s place, each with its state in words; why one was refused is said aloud', () => {
    const page = wall({ lights: true, reason: 'The porch light did not answer.' });
    expect(words(page)).toContain('Porch On Living room On Garage Off Patio Can’t tell');
    expect([page.includes('aria-label="Forecast"'), words(page).includes('Forecast')]).toEqual([false, true]);
    expect(page).toMatch(/role="alert">.*The porch light did not answer\./);
    // A house that names no light has no such button.
    expect(words(wall({ outside: outside() }))).not.toContain('Lights');
  });
});

// ---------------------------------------------------------------- mounted, for what a finger does

const propsOf = <Props,>(node: TinyElement): Props => Object.entries(node).find(([key]) => key.startsWith('__reactProps$'))![1] as Props;

/** A tree in the tiny DOM, with its timers and listeners in the test's hand. With no `answer` no read is ever answered, so no picture is drawn. */
async function mounted(tree: () => ReactElement, answer: (path: string) => Response | Promise<Response> = () => new Promise<Response>(nothing)) {
  const timers = new Map<number, { run: () => void; ms: number; again: boolean }>();
  const heard: { type: string; fn: (event: unknown) => void }[] = [];
  const asked: string[] = [];
  let id = 0;
  const start = (again: boolean) => (run: () => void, ms: number) => { timers.set(++id, { run, ms, again }); return id; };
  const stop = (timer: number) => { timers.delete(timer); };
  const dom = installTinyDom({
    setInterval: start(true), clearInterval: stop, setTimeout: start(false), clearTimeout: stop,
    addEventListener: (type: string, fn: (event: unknown) => void) => { heard.push({ type, fn }); },
    removeEventListener: (type: string, fn: (event: unknown) => void) => { heard.splice(heard.findIndex((one) => one.type === type && one.fn === fn), 1); },
  });
  const { fetch } = globalThis;
  globalThis.fetch = (async (path: string) => { asked.push(path); return answer(path); }) as unknown as typeof fetch;
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react');
  const root = createRoot(dom.container as never);
  const settle = () => act(async () => { await Bun.sleep(1); });
  const render = async () => { await act(() => { root.render(tree()); }); await settle(); };
  await render();
  return {
    page: dom.container, asked, act, render,
    /** Run every timer that was set for `ms`, and what it asks for. */
    async due(ms: number) {
      await act(() => { for (const [key, timer] of [...timers]) if (timer.ms === ms) { if (!timer.again) timers.delete(key); timer.run(); } });
      await settle();
    },
    say: (type: string, event: object) => act(() => { for (const one of [...heard]) if (one.type === type) one.fn({ type, ...event }); }),
    async close() { await act(() => { root.unmount(); }); globalThis.fetch = fetch; dom.restore(); },
  };
}

describe('which house is in the picture', () => {
  const Probe = ({ door, version }: { door: OutsideDoor; version: string | null }) => {
    const house = useHouse(door, version);
    return createElement('i', null, house === undefined ? 'on its way' : house === null ? 'none' : house.bare.looks.clear);
  };
  const LIST = { ...HOUSE, bare: { looks: { clear: 'day.webp' }, glows: {} }, snow: undefined, far: undefined };

  test('the household’s own, by this screen’s own route, with its version in every address; read once', async () => {
    let version = 'one a';
    const it = await mounted(() => createElement('p', null, createElement(Probe, { door: 'wall', version }), createElement(Probe, { door: 'portal', version })), () => Response.json(LIST));
    try {
      const at = (path: string, file: string, v: string) => `/api/${path}m/map/house/${file}?v=${v}`;
      expect(it.asked).toEqual([at('panel/', 'house.json', 'one%20a'), at('', 'house.json', 'one%20a')]);
      expect(it.page.textContent).toBe(at('panel/', 'day.webp', 'one%20a') + at('', 'day.webp', 'one%20a'));
      await it.render();
      expect(it.asked.length).toBe(2);
      // New pictures have a new version, and the old ones are not shown under it.
      version = 'two';
      await it.render();
      expect([it.asked.length, it.page.textContent]).toEqual([4, at('panel/', 'day.webp', 'two') + at('', 'day.webp', 'two')]);
    } finally { await it.close(); }
  });

  test('with none of its own it is the made-up one; a list that will not load is asked for again after a minute', async () => {
    const it = await mounted(() => createElement(Probe, { door: 'wall', version: null }), () => new Response('', { status: 503 }));
    try {
      expect([it.asked, it.page.textContent]).toEqual([['/house/sample/house.json'], 'none']);
      await it.due(60_000);
      expect([it.asked.length, it.page.textContent]).toEqual([2, 'none']);
    } finally { await it.close(); }
  });
});

describe('a finger along the hours', () => {
  const LOOK: StripLook = { box: { width: 1000, top: 80, bottom: 120, floor: 170, rain: 25, inset: 20, apart: 64 }, height: 214, markY: 6, wordY: 183, gap: 33, say: 21, prefix: 'outside' };
  type Handlers = Record<'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onKeyDown', (event: unknown) => void>;

  /** The strip as a page holds it, `shown` px wide on the glass; `picks` is every moment it told, as hours from now. */
  const strip = async (over: { scrolls?: boolean; shown?: number } = {}) => {
    const { scrolls = false, shown = LOOK.box.width } = over;
    let pick: OutsidePick = null;
    const picks: (number | null)[] = [];
    const told = lived();
    const it = await mounted(() => createElement(HoursStrip, {
      news: outsideNews(weather(), told, NOW, pick), now: NOW, unit: '°F', look: LOOK, pick, scrolls,
      onPick: (next) => { pick = next; picks.push(next?.kind === 'hour' ? (next.at - NOW.getTime()) / HOUR : null); },
    }));
    const slider = () => it.page.findAll('role', 'slider')[0]!;
    const finger = async (kind: 'Down' | 'Move' | 'Up' | 'Cancel', x: number, more: { pointerId?: number; pointerType?: string; button?: number } = {}) => {
      const on = { getBoundingClientRect: () => ({ left: 100, width: shown }), setPointerCapture: nothing };
      await it.act(() => { propsOf<Handlers>(slider())[`onPointer${kind}`]({ clientX: 100 + x, currentTarget: on, pointerId: 1, pointerType: 'touch', button: 0, ...more }); });
      await it.render();
    };
    const key = async (name: string) => {
      let kept = false;
      await it.act(() => { propsOf<Handlers>(slider()).onKeyDown({ key: name, preventDefault: () => { kept = true; } }); });
      await it.render();
      return kept;
    };
    return { ...it, picks, finger, key, value: () => slider().getAttribute('aria-valuetext') };
  };
  /** Where the strip draws a moment this many hours on: its last hour is 23 hours and ten minutes from now. */
  const xOf = (hours: number) => 20 + (hours / (23 + 1 / 6)) * 960;

  test('on the wall it means its moment at once, to the nearest ten minutes, and the start of the strip is now', async () => {
    const { finger, picks, value, close } = await strip();
    try {
      await finger('Down', xOf(4 + 1 / 6));
      expect(picks.at(-1)).toBeCloseTo(4 + 1 / 6, 5);
      expect(value()).toBe('9 PM, Cloudy, 25°');
      await finger('Move', xOf(10));
      expect(picks.at(-1)).toBeCloseTo(10, 5);
      const told = picks.length;
      await finger('Move', xOf(10) + 1);
      expect(picks.length).toBe(told);
      await finger('Move', 5);
      expect([picks.at(-1), value()]).toEqual([null, 'Now']);
      await finger('Move', 2_000);
      expect(picks.at(-1)).toBeCloseTo(23 + 1 / 6, 5);
      await finger('Up', 2_000);
      // Lifted, it moves nothing any more.
      const lifted = picks.length;
      await finger('Move', xOf(3));
      expect(picks.length).toBe(lifted);
    } finally { await close(); }
  });

  test('a second finger and any button but the first are not heard', async () => {
    const { finger, picks, close } = await strip();
    try {
      await finger('Down', xOf(3), { button: 2 });
      expect(picks).toEqual([]);
      await finger('Down', xOf(3));
      const told = picks.length;
      await finger('Down', xOf(9), { pointerId: 2 });
      await finger('Move', xOf(9), { pointerId: 2 });
      await finger('Up', xOf(9), { pointerId: 2 });
      expect(picks.length).toBe(told);
    } finally { await close(); }
  });

  test('on a page that scrolls, going up or down picks nothing, going sideways does, and so does a tap', async () => {
    const { finger, picks, close } = await strip({ scrolls: true });
    try {
      await finger('Down', xOf(5));
      await finger('Move', xOf(5) + 3);
      // The browser takes the finger to scroll the page.
      await finger('Cancel', xOf(5) + 3);
      expect(picks).toEqual([]);
      await finger('Down', xOf(5));
      await finger('Move', xOf(5) + 8);
      expect(picks.length).toBe(1);
      await finger('Up', xOf(6));
      expect(picks.at(-1)).toBeCloseTo(6, 5);
      await finger('Down', xOf(12));
      expect(picks.length).toBe(2);
      await finger('Up', xOf(12));
      expect(picks.at(-1)).toBeCloseTo(12, 5);
      await finger('Down', xOf(2), { pointerType: 'mouse' });
      expect(picks.at(-1)).toBeCloseTo(2, 5);
    } finally { await close(); }
  });

  test('drawn smaller than its own px, as on a wall fitted to a tablet, it still means the moment under the finger', async () => {
    const { finger, picks, close } = await strip({ shown: 500 });
    try {
      await finger('Down', xOf(8) / 2);
      expect(picks.at(-1)).toBeCloseTo(8, 5);
    } finally { await close(); }
  });

  test('the arrow keys go by whole hours of the clock, Home is now and End the last hour', async () => {
    const { key, picks, value, close } = await strip();
    try {
      expect(await key('ArrowRight')).toBe(true);
      expect(value()).toStartWith('5 PM');
      await key('ArrowRight');
      expect(value()).toStartWith('6 PM');
      await key('ArrowLeft');
      await key('ArrowLeft');
      expect([picks.at(-1), value()]).toEqual([null, 'Now']);
      await key('End');
      expect(value()).toStartWith('Tomorrow, 4 PM');
      await key('Home');
      expect(picks.at(-1)).toBeNull();
      const told = picks.length;
      expect(await key('Tab')).toBe(false);
      expect(picks.length).toBe(told);
    } finally { await close(); }
  });
});

// ---------------------------------------------------------------- where the wall shows it

const shared = (over: Partial<WallOutside> & { outside?: MapOutside; reading?: MapWeather | null } = {}): WallOutside => {
  const { outside: told = lived(), reading = weather(), ...more } = over;
  return { told: { weather: reading, outside: told, asked: 1 }, now: NOW, lost: null, page: 'map', open: nothing, cover: nothing, ...more };
};
const within = (value: WallOutside, child: ReactElement, timers: TimersState = initialTimersState(NOW.getTime())) =>
  createElement(WallOutsideContext.Provider, { value }, createElement(TimersShow, { state: timers }, child));

describe('its doors on the wall', () => {
  test('the weather at the top is a button to it while the page is on, and only a reading while it is off', () => {
    const header = createElement(WallHeader, { now: NOW, lost: null, weather: weather(), places: ['weather'] });
    expect(draw(within(shared(), header))).toContain('<button type="button" class="wall-wx" data-wx="current" aria-label="Partly cloudy, 31 degrees. Open Outside">');
    for (const off of [shared({ outside: lived({ page: false, rest: true }) }), shared({ told: null })]) {
      expect(draw(within(off, header))).toContain('<div class="wall-wx" data-wx="current" role="img" aria-label="Partly cloudy, 31 degrees">');
    }
    const opened: string[] = [];
    HeaderWeather({ weather: weather(), now: NOW, onOpen: () => { opened.push('outside'); } })!.props.onClick();
    expect(opened).toEqual(['outside']);
  });

  test('THE HOUSE has the two pages while it is on, and is the Map alone while it is off', () => {
    const door = createElement(WallViewHost, { view: 'house', panel: { today: '', blocks: {} } as WallPanel, reload: async () => {}, onHome: nothing, focusPerson: null, onMemories: nothing });
    const pages = (value: WallOutside) => [...draw(within(value, door)).matchAll(/<button[^>]*data-wall-page="(\w+)"[^>]*>/g)].map(([tag, page]) => [page, /aria-pressed="(\w+)"/.exec(tag)![1]]);
    expect(pages(shared())).toEqual([['map', 'true'], ['outside', 'false']]);
    expect(pages(shared({ page: 'outside' }))).toEqual([['map', 'false'], ['outside', 'true']]);
    expect(pages(shared({ page: 'outside', outside: lived({ page: false, board: true }) }))).toEqual([]);
    expect(pages(shared({ told: null }))).toEqual([]);
  });

  test('the sky behind the home board is there only while it is on, under dark glass, and waits unseen while something covers it', () => {
    const sky = (value: WallOutside, away = false) => draw(within(value, createElement(OutsideBoardSky, { away })));
    expect(sky(shared())).toBe('');
    expect(sky(shared({ told: null }))).toBe('');
    const on = shared({ outside: lived({ board: true }) });
    expect(sky(on)).toBe('<div class="wall-scene" aria-hidden="true"></div><div class="wall-scene-veil"></div>');
    expect(sky(on, true)).toBe('<div class="wall-scene" aria-hidden="true" hidden=""></div>');
  });

  test('each switch in the settings saves its own key, and shows what is saved', () => {
    const kept: object[] = [];
    const section = (saved: WallSettings) => OutsideSection({ saved, save: async (patch) => { kept.push(patch); } });
    const flips = (saved: WallSettings) => {
      kept.length = 0;
      for (const label of ['Outside page', 'Weather behind the home board', 'Outside as the resting screen', 'Moving weather']) (element(section(saved), (el) => el.props.label === label)!.props as { flip: () => void }).flip();
      return Object.assign({}, ...kept);
    };
    expect(flips({})).toEqual({ outside_page: true, outside_board: true, outside_rest: true, outside_motion: false });
    expect(flips({ outside_page: true, outside_board: true, outside_rest: true, outside_motion: false })).toEqual({ outside_page: false, outside_board: false, outside_rest: false, outside_motion: true });
    const shown = draw(section({ outside_quality: 'medium' }));
    expect([...shown.matchAll(/class="wall-settings-btn" aria-pressed="(\w+)">(\w+)/g)].map(([, on, name]) => [name, on])).toEqual([['Auto', 'false'], ['Low', 'false'], ['Medium', 'true']]);
  });
});

// ---------------------------------------------------------------- the resting screen

describe('the resting screen', () => {
  const rest = (over: Partial<OutsideRestViewProps> & { outside?: MapOutside; reading?: MapWeather | null; timers?: TimersState } = {}): string => {
    const { outside: told = lived({ rest: true }), reading = weather(), timers, ...more } = over;
    const props: OutsideRestViewProps = { told: { weather: reading, outside: told, asked: 1 }, news: outsideNews(reading ?? undefined, told, NOW), now: NOW, house: HOUSE, lost: null, onOpen: nothing, ...more };
    return draw(within(shared(), createElement(OutsideRestView, props), timers));
  };

  test('the time and the weather large, the forecast, and of the house only what asks for a look', () => {
    const page = words(rest());
    expect(page).toStartWith('4:50 PM Tuesday, December 22 Garage door Open 31° Partly cloudy ↑ 33° ↓ 17° · Feels like 24°');
    expect(page).not.toMatch(/Porch|Car|grid/);
    expect(rest()).toContain('role="img" aria-label="The next 24 hours"');
    // Its days are only a picture; the one thing to touch is the whole forecast.
    expect([...rest().matchAll(/<button[^>]*>/g)].map(([tag]) => tag)).toEqual(['<button type="button" class="wall-rest-open" data-front-lead="" aria-label="Open Outside">']);
    expect(rest({ onOpen: null })).not.toContain('<button');
  });

  test('of many things that ask for a look three are said, and how many more there are', () => {
    const open = ['garage', 'car', 'power', 'patio', 'door'].map((place, i) => ({ place, name: `Door ${i + 1}`, value: 'Open', unit: null, tone: 'look' as const }));
    expect(words(rest({ outside: lived({ labels: open }) }))).toContain('Door 1 Open Door 2 Open Door 3 Open and 2 more');
  });

  test('a running timer is there with the time it has left', () => {
    const at = NOW.getTime();
    const timers: TimersState = { ...initialTimersState(at), timers: [{ id: 'a', name: 'Pasta', totalSeconds: 600, endsAt: at + 299_000 }, { id: 'b', name: 'Bread', totalSeconds: 900, endsAt: at + 800_000 }] };
    expect(words(rest({ timers }))).toContain('Pasta timer 4:59 left, and 1 more');
  });

  test('a lost house is said, and then nothing about its doors; with no weather there is no empty forecast to touch', () => {
    const gone = rest({ lost: 'Lost the house · last heard 3:12 PM', outside: unheard(lived()) });
    expect(words(gone)).toContain('Lost the house · last heard 3:12 PM');
    expect(words(gone)).not.toContain('Garage door');
    expect(words(rest({ outside: lived({ connected: false }) }))).toContain('The house is not answering');
    const bare = rest({ reading: null, outside: lived({ hours: [], hours_at: null }) });
    expect([bare.includes('wall-rest-now'), bare.includes('wall-outside-foot'), bare.includes('wall-rest-open')]).toEqual([false, false, false]);
    expect(words(rest({ reading: weather({}, { observed_at: ago(3 * HOUR), stale: true }) }))).toContain('31° Partly cloudy 3 hours old');
  });

  test('it comes and goes by the newspaper’s rules; a touch brings the board back, and only the forecast opens Outside', async () => {
    const opened: string[] = [];
    const covered: boolean[] = [];
    const value = shared({ outside: lived({ rest: true }), open: (page) => { opened.push(page); }, cover: (up) => { covered.push(up); } });
    const start = NOW.getTime() - 6 * HOUR;
    setSystemTime(start);
    const it = await mounted(() => within(value, createElement(FrontPage, { panel: null, now: NOW, lost: null, patActive: false, openPhoto: nothing })));
    const shown = () => it.page.findAll('data-front').map((el) => [el.getAttribute('data-front'), el.getAttribute('data-front-leaving')]);
    const quiet = async (ms: number) => { setSystemTime(Date.now() + ms); await it.due(1_000); };
    const catcher = () => propsOf<{ onClick: () => void }>(it.page.findAll('class', 'wall-front-catch')[0]!);
    try {
      await quiet(FRONT_IDLE_MS - 1_000);
      expect(shown()).toEqual([]);
      await quiet(1_000);
      expect([shown(), covered.at(-1)]).toEqual([[['outside', null]], true]);
      // A touch anywhere fades it, and the finger that lifts is the last thing it takes.
      await it.say('pointerdown', { target: null });
      expect([shown(), covered.at(-1)]).toEqual([[['outside', 'true']], false]);
      await it.act(() => { catcher().onClick(); });
      expect([shown(), opened]).toEqual([[], []]);

      await quiet(FRONT_IDLE_MS + 1_000);
      const forecast = it.page.findAll('class', 'wall-rest-open')[0]!;
      (forecast as unknown as { closest: (selector: string) => unknown }).closest = (selector) => (selector === '[data-front-lead]' ? forecast : null);
      await it.say('pointerdown', { target: forecast });
      expect(shown()).toEqual([['outside', null]]);
      await it.act(() => { propsOf<{ onClick: () => void }>(forecast).onClick(); });
      expect(opened).toEqual(['outside']);
    } finally { await it.close(); setSystemTime(); }
  });

  test('while its switch is off the newspaper rests there, as ever', async () => {
    setSystemTime(NOW.getTime() - 6 * HOUR);
    const it = await mounted(() => within(shared(), createElement(FrontPage, { panel: null, now: NOW, lost: null, patActive: false, openPhoto: nothing })));
    try {
      setSystemTime(Date.now() + FRONT_IDLE_MS + MIN);
      await it.due(1_000);
      expect(it.page.findAll('data-front').map((el) => el.getAttribute('data-front'))).toEqual(['layer']);
    } finally { await it.close(); setSystemTime(); }
  });
});
