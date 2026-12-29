/**
 * Outside on the phones and the computers, and the tabs it shares with the Map
 * (docs/LIVE-HOUSE.md), drawn from a made-up house: how the page is laid out at
 * each size, what it says for what it knows, what a finger can switch, and which
 * of the two pages is open. How the picture looks is checked by eye.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MapOutside, MapState, MapWeather } from '../client/src/api.ts';
import { HouseTabs, MapDoor } from '../client/src/screens/MapDoor.tsx';
import { outsideRoom, OutsideView, type OutsideRoom, type OutsideViewProps } from '../client/src/screens/Outside.tsx';
import { setHouseTimeZone } from '../client/src/wall/home/header.ts';
import { cropHouse, placeHouse } from '../client/src/wall/outside/framing.ts';
import type { House } from '../client/src/wall/outside/house.ts';
import { outsideNews, unheard, type OutsidePick } from '../client/src/wall/outside/outside.ts';
import { ago, box, HOUR, HOUSE, lived, NOW, outside, tags, values, weather, words, ZONE } from './fixtures/outside.ts';
import { installTinyDom, type TinyElement } from './fixtures/tiny-dom.ts';

beforeAll(() => { setHouseTimeZone(ZONE); });
afterAll(() => { setHouseTimeZone(null); });

const PHONE: OutsideRoom = { width: 390, tall: 844 };
const DESK: OutsideRoom = { width: 1280, tall: 800 };
const nothing = () => {};

type Drawn = { room?: OutsideRoom | null; weather?: MapWeather | null; outside?: MapOutside; house?: House | null; drawn?: boolean; pick?: OutsidePick } & Partial<Pick<OutsideViewProps, 'calm' | 'reason'>>;

/** The page at a size, with the house where the page itself would put it. */
function page({ room = PHONE, weather: given = weather(), outside: told = lived(), drawn = true, pick = null, ...more }: Drawn = {}): string {
  const house = 'house' in more ? more.house : HOUSE;
  const view = room && outsideRoom(room);
  const placing = view && house && drawn ? placeHouse(house, view.width, view.height, cropHouse(house, view.width, view.height, view.zoom)) : null;
  return renderToStaticMarkup(createElement(OutsideView, {
    view, read: { weather: given, outside: told }, news: outsideNews(given ?? undefined, told, NOW, pick), now: NOW, house, placing, calm: false, pick, reason: null, onPick: nothing, onLamp: nothing, ...more,
  }));
}

describe('the room there is', () => {
  test('a phone and a tablet held upright get one column, a computer the wide page, and no width at all the narrowest phone', () => {
    const wide = (width: number, tall = 900) => outsideRoom({ width, tall }).wide;
    expect([320, 390, 820, 919, 920, 1180, 1920].map((width) => wide(width))).toEqual([false, false, false, false, true, true, true]);
    // a laptop's browser with Home Assistant's menu beside it: the hours and the week are in sight under the picture
    expect(outsideRoom({ width: 1029, tall: 709 }).height).toBe(441);
    expect(outsideRoom({ width: 0, tall: 800 })).toMatchObject({ wide: false, width: 280, inner: 248 });
  });

  test('the picture leaves room for what is under it on every screen, and the cards stay in the middle', () => {
    for (const [width, tall] of [[320, 568], [390, 844], [430, 932], [820, 1180], [844, 390], [1024, 768], [1280, 800], [1920, 1080], [3440, 1440]] as const) {
      const room = outsideRoom({ width, tall });
      expect(room.height, `${width}x${tall}`).toBeLessThanOrEqual(Math.max(room.wide ? 440 : 300, Math.ceil(tall * 0.7)));
      expect(room.height, `${width}x${tall}`).toBeGreaterThanOrEqual(300);
      expect([room.inner + 2 * room.edge, room.edge >= 16, room.inner <= 1288, room.zoom <= 1]).toEqual([width, true, true, true]);
    }
  });
});

describe('on a phone', () => {
  test('from top to bottom: the weather on the picture, the hours, the doors and the car, the lights, the week', () => {
    const drawn = page();
    const order = ['Outside', 'Partly cloudy', 'aria-label="The next 24 hours"', 'Garage door', 'Lights <small>2 on</small>', 'aria-label="The week"', 'Wednesday'].map((part) => drawn.indexOf(part));
    expect(order.every((at, i) => at > (order[i - 1] ?? 0))).toBe(true);
    expect(words(drawn)).toContain('Outside Now 31° Partly cloudy ↑ 33° ↓ 17° · Feels like 24°');
    expect(words(drawn)).toContain('Today 90% 17° 33° Wednesday 18° 34°');
  });

  test('the picture has no switches on it: every light is a button under it, with its state in words', () => {
    const drawn = page();
    expect([tags(drawn, 'outside-spot'), drawn.includes('wall-outside-lines')]).toEqual([[], false]);
    const lamps = [...drawn.matchAll(/<button([^>]*class="outside-lamp"[^>]*)>(.*?)<\/button>/g)].map(([, set, inner]) => [words(inner!), /aria-pressed="(\w+)"/.exec(set!)![1], set!.includes('disabled')]);
    expect(lamps).toEqual([['Porch On', 'true', false], ['Living room On', 'true', false], ['Garage Off', 'false', false], ['Patio Can’t tell', 'false', true]]);
    // A light is not said twice: its label is left to its button. The others are only read.
    expect(tags(drawn, 'outside-pin').map((tag) => [tag.startsWith('<div'), /data-tone="(\w+)"/.exec(tag)![1]])).toEqual([[true, 'look'], [true, 'flow'], [true, 'flow']]);
  });

  test('before it is measured there is the page and no card, so nothing jumps', () => {
    const drawn = page({ room: null });
    expect([drawn.includes('outside-cards'), drawn.includes('did not load'), words(drawn).includes('31°')]).toEqual([false, false, true]);
  });
});

describe('on a computer', () => {
  test('the labels stand on the picture, every lamp in it is a switch for a finger, and the week is beside the hours', () => {
    const drawn = page({ room: DESK });
    const { width, height } = outsideRoom(DESK);
    expect(tags(drawn, 'outside-pin').length).toBe(5);
    const spots = tags(drawn, 'outside-spot');
    expect(values(spots.join(''), 'aria-label')).toEqual(['Porch', 'Living room', 'Garage', 'Patio']);
    for (const spot of spots) {
      const at = box(spot);
      expect(Math.min(at.width, at.height)).toBeGreaterThanOrEqual(44);
      expect([at.left >= 0, at.top >= 0, at.left + at.width <= width, at.top + at.height <= height]).toEqual([true, true, true, true]);
    }
    // The lights are listed all the same: not every lamp can be found in a picture.
    expect(tags(drawn, 'outside-lamp').length).toBe(4);
    expect(drawn.indexOf('outside-ahead')).toBeLessThan(drawn.indexOf('outside-week'));
    expect(words(drawn)).toContain('Today 90% 17° 33° Wed 18° 34°');
  });

  test('at every width the labels are inside the picture, and never on the words about now', () => {
    for (const [width, tall] of [[920, 700], [1024, 768], [1180, 820], [1280, 800], [1512, 982], [1920, 1080], [2560, 1440]] as const) {
      const { height } = outsideRoom({ width, tall });
      for (const pin of tags(page({ room: { width, tall } }), 'outside-pin')) {
        const { left, top } = box(pin);
        expect([left >= 16, left <= width - 130, top + 48 <= height, left >= 320 || top >= 212], `${width}: ${pin}`).toEqual([true, true, true, true]);
      }
    }
  });

  test('with no picture the same labels are listed under it', () => {
    for (const drawn of [page({ room: DESK, drawn: false }), page({ room: DESK, house: null })]) {
      expect(tags(drawn, 'outside-spot')).toEqual([]);
      expect(words(drawn)).toContain('The picture of the house did not load. It is asked for again every minute. Garage door Open Car Charging 82% From the grid 2.4 kW Lights 2 on');
    }
    // On its way, it is not called missing.
    expect(words(page({ room: DESK, house: undefined }))).not.toContain('did not load');
  });
});

describe('what it says, on both', () => {
  const both = (over: Drawn) => [PHONE, DESK].map((room) => page({ ...over, room }));

  test('a picked moment is marked as a forecast, with a way back to now', () => {
    for (const drawn of both({ pick: { kind: 'hour', at: Date.parse('2026-12-23T02:00:00Z') } })) {
      expect(words(drawn)).toContain('9 PM Forecast 25° Cloudy');
      expect([words(drawn).includes('Back to now'), drawn.includes('data-ahead="true"')]).toEqual([true, true]);
    }
    for (const drawn of both({ pick: { kind: 'day', day: '2026-12-25' } })) {
      expect(words(drawn)).toContain('Friday Forecast 36° Cloudy Low 20°');
      expect(drawn).toContain('aria-pressed="true" aria-label="Friday, December 25, Cloudy, high 36, low 20"');
    }
    expect(both({}).some((drawn) => /Back to now|data-ahead/.test(drawn))).toBe(false);
  });

  test('sample weather says so, an old reading its age, and none why', () => {
    for (const drawn of both({ outside: lived({ sample: true }) })) expect(words(drawn)).toContain('Now Sample weather 31°');
    for (const drawn of both({ weather: weather({}, { observed_at: ago(3 * HOUR), stale: true }) })) expect(words(drawn)).toContain('Last word 3 hours old 31° Partly cloudy The sky follows the clock.');
    for (const drawn of both({ weather: null, outside: lived({ hours: [], hours_at: null }) })) {
      expect(words(drawn)).toContain('Now No weather yet The sky follows the clock until a weather source is named.');
      expect([drawn.includes('outside-strip'), drawn.includes('outside-week'), tags(drawn, 'outside-lamp').length]).toEqual([false, false, 4]);
    }
  });

  test('no hours, or no forecast at all, is one line in its place', () => {
    for (const drawn of both({ outside: lived({ hours: [], hours_at: null }) })) expect(words(drawn)).toContain('No hours to show from this weather source.');
    for (const drawn of both({ weather: weather({ forecast: [] }), outside: lived({ hours: [], hours_at: null }) })) expect(words(drawn)).toContain('No forecast from the last two hours.');
  });

  test('a house that does not answer switches nothing and guesses nothing', () => {
    for (const drawn of both({ outside: unheard(lived()) })) {
      expect(words(drawn)).toContain('Lights can’t tell');
      expect([...tags(drawn, 'outside-lamp'), ...tags(drawn, 'outside-spot')].every((tag) => tag.includes('disabled'))).toBe(true);
      expect(words(drawn)).toContain('Garage door Can’t tell');
    }
  });

  test('why a light was refused is said aloud; a house that names no light and no label has no empty card', () => {
    for (const drawn of both({ reason: 'The porch light did not answer.' })) expect(drawn).toMatch(/role="alert">.*The porch light did not answer\./);
    for (const drawn of both({ outside: outside() })) expect([drawn.includes('outside-things'), drawn.includes('outside-lamps')]).toEqual([false, false]);
  });
});

describe('the two tabs', () => {
  test('both pages are named, the open one is pressed, and each keeps its width in bold', () => {
    for (const open of ['map', 'outside'] as const) {
      const drawn = renderToStaticMarkup(createElement(HouseTabs, { page: open, onPage: nothing }));
      expect([...drawn.matchAll(/data-name="(\w+)" aria-pressed="(\w+)">(\w+)/g)].map(([, name, on, text]) => [name, on, text])).toEqual([['Map', String(open === 'map'), 'Map'], ['Outside', String(open === 'outside'), 'Outside']]);
      expect(drawn).toContain(`data-page="${open}"`);
    }
  });

  test('nothing to touch is under 44 px, and nothing to read under 13', () => {
    const sheet = readFileSync(join(import.meta.dir, '../client/src/outside.css'), 'utf8');
    const rule = (name: string) => [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, selector]) => selector!.replace(/\/\*[\s\S]*?\*\//g, '').trim() === name)?.[2] ?? '';
    for (const name of ['.house-tabs button', '.outside-back', '.outside-pin', '.outside-lamp']) expect([name, Number(/min-height:\s*(\d+)px/.exec(rule(name))?.[1]) >= 44]).toEqual([name, true]);
    for (const [, size] of sheet.matchAll(/font(?:-size)?:[^;}]*?(\d+)px/g)) expect(Number(size)).toBeGreaterThanOrEqual(13);
  });
});

describe('which of the two is open', () => {
  const HOUSE_STATE: MapState = { floors: [], devices: [], roomArt: {}, spells: [], spellZones: [], dogs: { room: 'living', at: null, mode: 'den' } };
  const never = new Promise<Response>(nothing);

  /** The house's place in the portal at an address; `answers` holds what the server says to each read. */
  const open = async (at: string, answers: Record<string, () => Response | Promise<Response>>) => {
    const location = { pathname: '/map', search: '', hash: '', origin: 'http://hearth.local', href: '' };
    const goTo = (url: string) => { const { pathname, search, href } = new URL(url, location.origin); Object.assign(location, { pathname, search, href }); };
    goTo(at);
    class Watches { observe() {} unobserve() {} disconnect() {} }
    const dom = installTinyDom({
      location, history: { state: null, length: 1, replaceState: (_state: unknown, _title: string, url: string) => { goTo(url); }, pushState: nothing },
      scrollTo: nothing, innerHeight: 844, ResizeObserver: Watches, IntersectionObserver: Watches, setTimeout: () => 0, clearTimeout: nothing, setInterval: () => 0, clearInterval: nothing,
    });
    Object.assign(dom.document, { visibilityState: 'visible' });
    const { fetch } = globalThis;
    const asked: string[] = [];
    globalThis.fetch = (async (path: string) => { asked.push(path); return answers[path]?.() ?? never; }) as unknown as typeof fetch;
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const root = createRoot(dom.container as never);
    const settle = () => act(async () => { await Bun.sleep(1); });
    await act(async () => { root.render(createElement(MapDoor)); });
    await settle();
    const tabs = () => dom.container.findAll('data-name') as TinyElement[];
    return {
      asked,
      tabs: () => tabs().map((tab) => [tab.getAttribute('data-name'), tab.getAttribute('aria-pressed')]),
      address: () => location.pathname + location.search,
      async press(name: string) {
        const tab = tabs().find((one) => one.getAttribute('data-name') === name)!;
        const { onClick } = Object.entries(tab).find(([key]) => key.startsWith('__reactProps$'))![1] as { onClick: () => void };
        await act(async () => { onClick(); });
        await settle();
      },
      async close() { await act(async () => { root.unmount(); }); globalThis.fetch = fetch; dom.restore(); },
    };
  };

  test('the Map is alone until the house says there is an Outside; then a tab leads there and back, and the address goes with it', async () => {
    const off = await open('/map', { '/api/m/map/state': () => Response.json(HOUSE_STATE) });
    try { expect([off.tabs(), off.address(), off.asked.includes('/api/m/map/outside')]).toEqual([[], '/map', false]); } finally { await off.close(); }

    const on = await open('/map', { '/api/m/map/state': () => Response.json({ ...HOUSE_STATE, outside: true }) });
    try {
      expect(on.tabs()).toEqual([['Map', 'true'], ['Outside', 'false']]);
      expect(on.asked).not.toContain('/api/m/map/outside');
      await on.press('Outside');
      expect([on.tabs(), on.address()]).toEqual([[['Map', 'false'], ['Outside', 'true']], '/map?view=outside']);
      expect(on.asked).toContain('/api/m/map/outside');
      await on.press('Map');
      expect([on.tabs(), on.address()]).toEqual([[['Map', 'true'], ['Outside', 'false']], '/map']);
    } finally { await on.close(); }
  });

  test('a link to it opens it at once; where it is switched off that link is the Map', async () => {
    const on = await open('/map?view=outside', {});
    try { expect([on.tabs(), on.asked]).toEqual([[['Map', 'false'], ['Outside', 'true']], ['/api/m/map/outside']]); } finally { await on.close(); }

    const off = await open('/map?view=outside', { '/api/m/map/outside': () => Response.json({ error: 'the Outside page is off' }, { status: 404 }), '/api/m/map/state': () => Response.json(HOUSE_STATE) });
    try { expect([off.tabs(), off.address(), off.asked.includes('/api/m/map/state')]).toEqual([[], '/map', true]); } finally { await off.close(); }
  });
});
