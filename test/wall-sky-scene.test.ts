/**
 * The living sky and the house in front of it (docs/LIVE-HOUSE.md), with no browser: the numbers they draw
 * from, where the house lies in a box, and when they move, stop, step down and let go, on a stand-in screen whose
 * clock the test steps. How they look is checked by eye, on the wall and on a phone.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SKY } from '../client/src/wall/weather/sky.ts';
import { SkyScene, clockPlace, type SkyAsk, type SkySceneOptions, type SkyState } from '../client/src/wall/outside/sky-scene.ts';
import { HOUSE_LOOKS, HouseScene, glowStrength, houseMix, type HouseArt, type HouseAsk, type HousePictures } from '../client/src/wall/outside/house-scene.ts';
import { Falling, type FallingAsk } from '../client/src/wall/outside/falling.ts';
import { cropHouse, placeHouse, skyAlone, skyOver } from '../client/src/wall/outside/framing.ts';
import type { House } from '../client/src/wall/outside/house.ts';
import { OutsidePicture, type PictureAsk } from '../client/src/wall/outside/picture.ts';
import { RAD, sunEvents, sunPosition } from '../client/src/wall/outside/cielo/astro.ts';
import { QUALITY } from '../client/src/wall/outside/cielo/renderer.ts';
import { buildSkyTarget } from '../client/src/wall/outside/cielo/sky-model.ts';

const HOUR = 3_600_000;
const NOON = Date.parse('2026-12-22T17:00:00Z');
const here = join(import.meta.dir, '..');

// ------------------------------------------------------------------ a stand-in screen

type Heard = (event: { preventDefault: () => void }) => void;
class Hears {
  private readonly heard = new Map<string, Set<Heard>>();
  addEventListener(type: string, fn: Heard): void { this.heard.set(type, (this.heard.get(type) ?? new Set()).add(fn)); }
  removeEventListener(type: string, fn: Heard): void { this.heard.get(type)?.delete(fn); }
  say(type: string): void { for (const fn of [...this.heard.get(type) ?? []]) fn({ preventDefault: () => {} }); }
  get listeners(): number { return [...this.heard.values()].reduce((sum, set) => sum + set.size, 0); }
}

class Page extends Hears {
  hidden = false;
  /** The graphics chip of the computer it is on, or null for none. */
  chip: string | null = null;
  /** How many canvases were made in code. */
  made = 0;
  createElement(): StandCanvas { this.made++; return new StandCanvas(this.chip); }
}

/** The box a page gives the picture: its canvases from back to front, and what was set on it. */
class Box {
  layers: StandCanvas[] = [];
  readonly set: Record<string, string> = {};
  readonly style: Record<string, unknown> = {
    setProperty: (name: string, value: string) => { this.set[name] = value; },
    removeProperty: (name: string) => { delete this.set[name]; },
  };
  append(...canvases: StandCanvas[]): void { for (const canvas of canvases) { canvas.box = this; this.layers.push(canvas); } }
}

class Picture {
  static asked: Picture[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  decoding = 'auto';
  private from = '';
  get src(): string { return this.from; }
  set src(value: string) { this.from = value; Picture.asked.push(this); }
  removeAttribute(): void { this.from = ''; }
}

/** Every call made on a drawing context, in order, as `name` or `name:detail`. */
type Log = string[];

function penContext(log: Log): unknown {
  const own: Record<string, unknown> = {
    drawImage: (image: Picture | StandCanvas) => { log.push(`draw:${image instanceof Picture ? image.src : 'canvas'}:${own.globalCompositeOperation}`); },
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
  };
  return new Proxy(own, {
    get: (on, key: string) => (key in on ? on[key] : (..._args: unknown[]) => { log.push(key); }),
    set: (on, key: string, value) => { on[key] = value; return true; },
  });
}

function glContext(log: Log, chip: string): unknown {
  const own: Record<string, unknown> = {
    isContextLost: () => false,
    getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext: () => { log.push('loseContext'); } } : null),
    getParameter: () => chip,
    getProgramParameter: (_program: unknown, what: string) => (what === 'ACTIVE_UNIFORMS' ? 0 : true),
  };
  return new Proxy(own, {
    get: (on, key: string) => (key in on ? on[key] : key === key.toUpperCase() ? key : (..._args: unknown[]) => { log.push(key); return { key }; }),
  });
}

class StandCanvas extends Hears {
  width = 0;
  height = 0;
  box: Box | null = null;
  readonly dataset: Record<string, string> = {};
  readonly log: Log = [];
  private readonly made: unknown;
  /** `chip`: the graphics chip behind WebGL, or null for a computer with none. */
  constructor(chip: string | null) {
    super();
    this.made = chip === null ? null : glContext(this.log, chip);
  }
  private readonly pen = penContext(this.log);
  getContext(kind: string): unknown { return kind === '2d' ? this.pen : this.made; }
  after(canvas: StandCanvas): void { canvas.box = this.box; this.box!.layers.splice(this.box!.layers.indexOf(this) + 1, 0, canvas); }
  remove(): void { this.box!.layers = this.box!.layers.filter((layer) => layer !== this); this.box = null; }
  count(call: string): number { return this.log.filter((entry) => entry.startsWith(call)).length; }
}

let page: Page;
let clock = 0;
let frames = new Map<number, FrameRequestCallback>();
const kept = ['document', 'window', 'Image', 'requestAnimationFrame', 'cancelAnimationFrame'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);

beforeEach(() => {
  page = new Page();
  clock = 1_000;
  frames = new Map();
  Picture.asked = [];
  let id = 0;
  const stand: Record<string, unknown> = {
    document: page, window: { devicePixelRatio: 1 }, Image: Picture,
    requestAnimationFrame: (fn: FrameRequestCallback) => { frames.set(++id, fn); return id; },
    cancelAnimationFrame: (which: number) => { frames.delete(which); },
  };
  for (const [key, value] of Object.entries(stand)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
});
afterEach(() => {
  for (const [key, was] of kept) if (was) Object.defineProperty(globalThis, key, was); else Reflect.deleteProperty(globalThis, key);
});

/** Let `ms` go by on a screen that shows a frame every `every` ms. */
function pass(ms: number, every = 1000 / 60): void {
  for (let gone = 0; gone < ms; gone += every) {
    clock += every;
    const due = [...frames.values()];
    frames.clear();
    for (const fn of due) fn(clock);
  }
}

// ------------------------------------------------------------------ the sky

const CLEAR: SkyAsk = { at: NOON, place: { lat: 40, lon: -75 }, cond: 'sunny' };

function sky(options: SkySceneOptions = {}, chip: string | null = 'V3D 7.1') {
  const canvas = new StandCanvas(chip);
  const styles: Record<string, string> = {};
  const host = { style: Object.assign(styles, { removeProperty: (name: string) => { if (name === 'background-image') delete styles.backgroundImage; } }) };
  const said: SkyState[] = [];
  const steps: number[] = [];
  const scene = new SkyScene(host as unknown as HTMLElement, canvas as unknown as HTMLCanvasElement, { onState: (state) => said.push(state), onFrame: (dt) => steps.push(dt), ...options });
  scene.frame({ width: 1920, height: 1080 });
  scene.show(CLEAR);
  // Every frame is two passes: the sky, then its clouds smoothed.
  return { scene, canvas, styles, said, steps, drawn: () => canvas.count('drawArrays') / 2 };
}

describe('the sky’s loop', () => {
  test('it keeps to its tier’s pace, however fast the screen is', () => {
    const { drawn, said, steps } = sky();
    const before = drawn();
    pass(2_000);
    expect(said).toEqual(['moving']);
    expect(drawn() - before).toBeGreaterThan(30);
    expect(drawn() - before).toBeLessThanOrEqual(2 * QUALITY.low.fps + 1);
    expect(steps.length).toBe(drawn());
  });

  test('a strip of sky over a house is drawn as finely as a whole wall of it, with as many dots', () => {
    const { scene, canvas } = sky({ quality: 'medium' });
    const dots = () => canvas.width * canvas.height;
    const wall = dots();
    const { width } = canvas;
    scene.frame({ width: 1920, height: 300, horizon: 34, reach: 0.56 });
    expect(canvas.width).toBeGreaterThan(width * 1.5);
    expect(dots() / wall).toBeGreaterThan(0.9);
    expect(dots() / wall).toBeLessThan(1.1);
    // A tall, narrow phone is not drawn any coarser than its size asks.
    scene.frame({ width: 390, height: 844 });
    expect(canvas.height / canvas.width).toBeCloseTo(844 / 390, 1);
  });

  test('it stops while the page is hidden and starts again when it is shown', () => {
    const { drawn } = sky();
    pass(200);
    page.hidden = true;
    pass(50);
    const held = drawn();
    pass(5_000);
    expect(drawn()).toBe(held);
    expect(frames.size).toBe(0);
    page.hidden = false;
    page.say('visibilitychange');
    pass(500);
    expect(drawn()).toBeGreaterThan(held + 5);
  });

  test('with motion off it draws one still frame for each sky, and no more', () => {
    const { scene, drawn, said } = sky({ motion: false });
    const first = drawn();
    expect(first).toBeGreaterThan(0);
    pass(3_000);
    expect(drawn()).toBe(first);
    scene.show({ ...CLEAR, cond: 'snowy' });
    expect(drawn()).toBe(first + 1);
    expect(frames.size).toBe(0);
    expect(said).toEqual(['still']);
  });

  test('a computer with no graphics chip gets still frames', () => {
    const { said, drawn } = sky({}, 'Google SwiftShader');
    const first = drawn();
    pass(2_000);
    expect(said).toEqual(['still']);
    expect(drawn()).toBe(first);
  });

  test('with no WebGL at all the box keeps a painted sky, in the same colours', () => {
    const { scene, styles, said } = sky({}, null);
    expect(said).toEqual(['painted']);
    expect(frames.size).toBe(0);
    const noon = styles.backgroundImage;
    expect(noon).toContain('linear-gradient');
    expect(noon).toContain(scene.tone!.zenith);
    scene.show({ ...CLEAR, at: NOON + 9 * HOUR });
    expect(styles.backgroundImage).not.toBe(noon);
  });

  test('on Auto, frames that run late make it lighter, and then still', () => {
    const { canvas, drawn, said } = sky();
    const wide = canvas.width;
    pass(5_000, 90);
    expect(canvas.width).toBeLessThan(wide);
    // Lite is slower by design, and 90 ms is within what it allows.
    pass(10_000, 90);
    expect(said).toEqual(['moving']);
    pass(8_000, 150);
    expect(said).toEqual(['moving', 'still']);
    const held = drawn();
    pass(3_000);
    expect(drawn()).toBe(held);
    expect(frames.size).toBe(0);
  });

  test('a chosen quality is kept, late or not', () => {
    const { canvas, said } = sky({ quality: 'medium' });
    const wide = canvas.width;
    pass(12_000, 150);
    expect(canvas.width).toBe(wide);
    expect(said).toEqual(['moving']);
  });

  test('a picture the browser drops is painted until it comes back', () => {
    const { canvas, drawn, said } = sky();
    canvas.say('webglcontextlost');
    const held = drawn();
    pass(1_000);
    expect(drawn()).toBe(held);
    canvas.say('webglcontextrestored');
    pass(500);
    expect(drawn()).toBeGreaterThan(held + 5);
    expect(said[1]).toBe('painted');
  });

  test('putting it away stops the loop, frees the picture and leaves no listener', () => {
    const { scene, canvas, styles, drawn } = sky();
    pass(200);
    scene.dispose();
    const held = drawn();
    pass(1_000);
    expect(drawn()).toBe(held);
    expect(frames.size).toBe(0);
    expect(page.listeners).toBe(0);
    expect(canvas.listeners).toBe(0);
    expect(canvas.log).toContain('loseContext');
    // What the first pass drew in was made for each size of the canvas, and the last one is let go of too.
    expect(canvas.count('createFramebuffer')).toBeGreaterThan(0);
    expect(canvas.count('deleteFramebuffer')).toBe(canvas.count('createFramebuffer'));
    expect(styles.backgroundImage).toBeUndefined();
  });
});

describe('the sky’s numbers', () => {
  const at = (cond: string, more: Partial<Parameters<typeof buildSkyTarget>[0]> = {}) => buildSkyTarget({ t: NOON, lat: 40, lon: -75, hfov: 2, cond, ...more });

  test('every sky the wall can name has a look, and only what is falling falls', () => {
    const unknown = at('not a sky');
    for (const cond of Object.keys(SKY)) {
      const look = at(cond);
      expect(`${cond} ${look.cover === unknown.cover && look.haze === unknown.haze}`).toBe(`${cond} false`);
      const word = SKY[cond]!.word;
      expect(`${cond} rain ${look.rain > 0}`).toBe(`${cond} rain ${['Rain', 'Pouring', 'Hail', 'Sleet'].includes(word) || cond === 'lightning-rainy'}`);
      expect(`${cond} snow ${look.snow > 0}`).toBe(`${cond} snow ${['Snow', 'Sleet'].includes(word)}`);
      expect(`${cond} lightning ${look.lightning > 0}`).toBe(`${cond} lightning ${word === 'Storms'}`);
      expect(`${cond} fog ${look.fog > 0}`).toBe(`${cond} fog ${word === 'Fog'}`);
    }
    expect([unknown.rain, unknown.snow, unknown.hail, unknown.lightning, unknown.fog]).toEqual([0, 0, 0, 0, 0]);
  });

  test('rain in the numbers never makes a dry sky wet', () => {
    expect(at('sunny', { precip: 9 }).rain).toBe(0);
    expect(at('rainy', { precip: 9 }).rain).toBeGreaterThan(at('rainy', { precip: 0.1 }).rain);
  });

  test('the sun stands where the almanac puts it', () => {
    // 40 N, 75 W on 22 December 2026: 26.6 degrees at solar noon; sunset at 4:39 PM Eastern.
    expect(sunPosition(Date.parse('2026-12-22T16:58:00Z'), 40, -75).alt / RAD).toBeCloseTo(26.56, 0);
    const day = sunEvents(Date.parse('2026-12-22T05:00:00Z'), Date.parse('2026-12-23T05:00:00Z'), 40, -75);
    expect(day.map((event) => event.type)).toEqual(['rise', 'set']);
    expect(Math.abs(day[1]!.t - Date.parse('2026-12-22T21:39:00Z'))).toBeLessThan(3 * 60_000);
  });

  test('a house that has not said where it is gets its noon at the clock’s noon', () => {
    for (const minutes of [-480, -300, 0, 60, 330, 720]) {
      const place = clockPlace(minutes);
      const height = (hour: number) => sunPosition(Date.parse('2026-03-20T00:00:00Z') + hour * HOUR - minutes * 60_000, place.lat, place.lon).alt;
      const best = [...Array(48).keys()].map((half) => half / 2).reduce((top, hour) => (height(hour) > height(top) ? hour : top), 0);
      expect(`${minutes}: ${Math.abs(best - 12) <= 0.5}`).toBe(`${minutes}: true`);
    }
  });
});

// ------------------------------------------------------------------ the house

const set = (name: string): HousePictures => ({
  looks: Object.fromEntries(HOUSE_LOOKS.map((look) => [look, `${name}-${look}`])),
  glows: { porch: { src: `${name}-porch`, box: [0, 0, 10, 10] }, hall: { src: `${name}-hall`, box: [5, 5, 10, 10] } },
});
const ART: HouseArt = { width: 192, height: 108, bare: set('bare'), snow: set('snow') };
const NIGHT: HouseAsk = { elevation: -30, cloud: 0.1, snow: false, lit: new Set() };

function house(ask: HouseAsk, options: { art?: HouseArt; motion?: boolean } = {}) {
  const canvas = new StandCanvas(null);
  const told: boolean[] = [];
  const scene = new HouseScene(canvas as unknown as HTMLCanvasElement, options.art ?? ART, { motion: options.motion, onShown: (shown) => { told.push(shown); } });
  scene.frame({ width: 192, height: 108 });
  scene.show(ask);
  const asked = () => Picture.asked.map((picture) => picture.src);
  /** The pictures arrive (or fail), and what is on the canvas afterwards. */
  const arrive = (ok: (src: string) => boolean = () => true) => { for (const picture of Picture.asked.splice(0)) (ok(picture.src) ? picture.onload : picture.onerror)?.(); return last(); };
  const last = () => { const log = canvas.log; return log.slice(log.lastIndexOf('clearRect') + 1).filter((entry) => entry.startsWith('draw:')).map((entry) => entry.slice(5)); };
  return { scene, canvas, asked, arrive, last, told };
}

describe('the house’s looks', () => {
  test('the four always add up to one, and each has a moment that is all its own', () => {
    for (let elevation = -90; elevation <= 90; elevation += 3) {
      for (const cloud of [0, 0.3, 0.6, 0.75, 1]) {
        const mix = houseMix(elevation, cloud);
        expect(Object.values(mix).reduce((sum, part) => sum + part, 0)).toBeCloseTo(1, 10);
        expect(Math.min(...Object.values(mix))).toBeGreaterThanOrEqual(0);
      }
    }
    expect(houseMix(40, 0.1)).toEqual({ clear: 1, overcast: 0, dusk: 0, night: 0 });
    expect(houseMix(40, 0.95)).toEqual({ clear: 0, overcast: 1, dusk: 0, night: 0 });
    expect(houseMix(-3.5, 0.1).dusk).toBeGreaterThan(0.9);
    expect(houseMix(-20, 0.95)).toEqual({ clear: 0, overcast: 0, dusk: 0, night: 1 });
  });

  test('a lit lamp shows a little by day and fully after dark', () => {
    expect(glowStrength(40, 0)).toBeGreaterThan(0.1);
    expect(glowStrength(40, 1)).toBeGreaterThan(glowStrength(40, 0));
    expect(glowStrength(40, 1)).toBeLessThan(0.5);
    expect(glowStrength(-20, 0)).toBe(1);
  });

  test('it asks only for the pictures the moment needs, once each', () => {
    const { scene, asked } = house(NIGHT);
    expect(asked()).toEqual(['bare-night']);
    scene.show({ ...NIGHT, lit: new Set(['porch']) });
    scene.show({ ...NIGHT, lit: new Set(['porch']) });
    expect(asked()).toEqual(['bare-night', 'bare-porch']);
  });

  test('only lights that read on are drawn, held to the outline of the house', () => {
    const { arrive, told } = house({ ...NIGHT, lit: new Set(['porch', 'a light with no picture']) });
    expect(told).toEqual([]);
    expect(arrive()).toEqual(['bare-night:source-over', 'bare-porch:screen', 'bare-night:destination-in']);
    expect(told).toEqual([true]);
  });

  test('with snow lying it is the snowy house, lamps and all; with no such pictures, the bare one', () => {
    const lit = new Set(['hall']);
    expect(house({ ...NIGHT, snow: true, lit }).arrive()).toEqual(['snow-night:source-over', 'snow-hall:screen', 'snow-night:destination-in']);
    expect(house({ ...NIGHT, snow: true, lit }, { art: { ...ART, snow: undefined } }).arrive()).toEqual(['bare-night:source-over', 'bare-hall:screen', 'bare-night:destination-in']);
  });

  test('a picture that will not load is left out; with no look the house is not shown', () => {
    const some = house({ ...NIGHT, lit: new Set(['porch', 'hall']) });
    expect(some.arrive((src) => src !== 'bare-porch')).toEqual(['bare-night:source-over', 'bare-hall:screen', 'bare-night:destination-in']);
    const none = house({ ...NIGHT, lit: new Set(['porch']) });
    expect(none.arrive((src) => src === 'bare-porch')).toEqual([]);
    expect([none.scene.shown, none.told]).toEqual([false, [false]]);
  });

  test('a picture that would not load is asked for again after a minute, and the page is told when the house is there', () => {
    const start = Date.now();
    try {
      setSystemTime(start);
      const { scene, asked, arrive, told } = house(NIGHT);
      arrive(() => false);
      setSystemTime(start + 59_000);
      scene.show(NIGHT);
      expect(asked()).toEqual([]);
      setSystemTime(start + 60_000);
      scene.show(NIGHT);
      expect(asked()).toEqual(['bare-night']);
      expect(arrive()).toEqual(['bare-night:source-over']);
      expect(told).toEqual([false, true]);
    } finally { setSystemTime(); }
  });

  test('until the next look is here the last one stays up, and a look that never comes takes nothing away', () => {
    const { scene, asked, arrive, last, told } = house(NIGHT, { motion: false });
    arrive();
    scene.show({ ...NIGHT, elevation: 40 });
    expect(asked()).toEqual(['bare-clear']);
    expect(last()).toEqual(['bare-night:source-over']);
    arrive(() => false);
    expect(last()).toEqual(['bare-night:source-over']);
    expect(told).toEqual([true]);
  });

  test('it is drawn as finely as the screen, and never finer than the picture', () => {
    const { scene, canvas } = house(NIGHT);
    (window as unknown as { devicePixelRatio: number }).devicePixelRatio = 3;
    scene.frame({ width: 48, height: 27 });
    expect([canvas.width, canvas.height]).toEqual([144, 81]);
    scene.frame({ width: 96, height: 54 });
    expect([canvas.width, canvas.height]).toEqual([192, 108]);
    // A box larger than the picture still has a dot for each of its own px.
    scene.frame({ width: 384, height: 216, crop: [0, 0, 96, 54] });
    expect([canvas.width, canvas.height]).toEqual([384, 216]);
  });

  test('a change fades and then nothing runs; with motion off it is there at once', () => {
    const { scene, arrive, last } = house(NIGHT);
    arrive();
    scene.show({ ...NIGHT, lit: new Set(['porch']) });
    arrive();
    expect(frames.size).toBe(1);
    pass(1_000);
    expect(frames.size).toBe(0);
    expect(last()).toContain('bare-porch:screen');

    const still = house(NIGHT, { motion: false });
    still.arrive();
    still.scene.show({ ...NIGHT, lit: new Set(['porch']) });
    expect(frames.size).toBe(0);
    expect(still.arrive()).toContain('bare-porch:screen');
  });

  test('fog lies by distance where the house has a picture of it, and thins from top to foot where it has none', () => {
    const fog = { amount: 0.8, color: 'gray' };
    const plain = house({ ...NIGHT, fog });
    expect(plain.asked()).toEqual(['bare-night']);
    expect(plain.arrive()).toEqual(['bare-night:source-over']);
    expect(plain.canvas.count('fillRect')).toBe(1);

    const deep = house({ ...NIGHT, fog }, { art: { ...ART, far: 'distance' } });
    expect(deep.asked()).toEqual(['bare-night', 'distance']);
    expect(deep.arrive()).toEqual(['bare-night:source-over', 'canvas:source-atop']);
    // One tinted canvas is kept and used again; it is made anew only for another colour.
    const made = page.made;
    deep.scene.show({ ...NIGHT, fog: { ...fog, amount: 0.5 } }, true);
    expect(deep.last()).toEqual(['bare-night:source-over', 'canvas:source-atop']);
    deep.scene.show({ ...NIGHT, fog: { ...fog, color: 'white' } }, true);
    expect(page.made).toBe(made);
    // No fog, no picture of the distances.
    expect(house(NIGHT, { art: { ...ART, far: 'distance' } }).asked()).toEqual(['bare-night']);
  });

  test('put away, it draws nothing more, even when a picture arrives late', () => {
    const { scene, canvas } = house(NIGHT);
    const late = Picture.asked[0]!;
    scene.dispose();
    const held = canvas.log.length;
    late.onload?.();
    pass(500);
    expect(canvas.log.length).toBe(held);
    expect(canvas.width).toBe(0);
  });
});

describe('what falls in front', () => {
  const dry: FallingAsk = { rain: 0, snow: 0, hail: 0, lean: 0, color: 'white' };
  const falling = (ask: FallingAsk) => {
    const canvas = new StandCanvas(null);
    const layer = new Falling(canvas as unknown as HTMLCanvasElement);
    layer.frame(1920, 1080);
    layer.show(ask);
    canvas.log.length = 0;
    layer.tick(1 / 24);
    return { layer, canvas };
  };

  test('nothing is drawn while nothing falls', () => {
    const { layer, canvas } = falling(dry);
    for (let i = 0; i < 20; i++) layer.tick(1 / 24);
    expect(canvas.log).toEqual([]);
  });

  test('snow is flakes, rain is streaks, and the canvas is wiped once when it stops', () => {
    const snow = falling({ ...dry, snow: 0.6 });
    expect(snow.canvas.count('draw:canvas')).toBe(90);
    expect(snow.canvas.count('stroke')).toBe(0);
    snow.layer.show(dry);
    snow.canvas.log.length = 0;
    snow.layer.tick(1 / 24);
    snow.layer.tick(1 / 24);
    expect(snow.canvas.log).toEqual(['clearRect']);
    const rain = falling({ ...dry, rain: 0.5 });
    expect(rain.canvas.count('stroke')).toBe(75);
    expect(rain.canvas.count('draw:')).toBe(0);
  });
});

// ------------------------------------------------------------------ the three together

const HOUSE: House = {
  ...ART, horizon: 30,
  lights: { porch: { name: 'Porch', spot: [100, 60, 10, 10] }, hall: { name: 'Hall', spot: [80, 50, 10, 8] } },
  places: { door: { at: [105, 70], tag: [100, 80] } },
};

describe('where the house lies', () => {
  test('the whole picture on the wall is px for px, with the sky drawn a little past its horizon', () => {
    const placed = placeHouse(HOUSE, 192, 108);
    expect([placed.scale, placed.left, placed.top, placed.strip]).toEqual([1, 0, 0, 64]);
    expect(placed.put([105, 70])).toEqual([105, 70]);
    expect(skyOver(placed)).toMatchObject({ width: 192, height: 64, horizon: 34 });
    expect(skyAlone(390, 844)).toMatchObject({ width: 390, height: 844 });
  });

  test('a part of it covers the box from its middle, and every point keeps its place in it', () => {
    const { put, scale, strip } = placeHouse(HOUSE, 200, 100, [50, 20, 100, 60]);
    expect(scale).toBe(2);
    expect(put([100, 50])).toEqual([100, 50]);
    expect(put([50, 25])).toEqual([0, 0]);
    // The horizon is ten px down the picture's part: 20 px less the ten cut off above it.
    expect(strip).toBe(10 + 34);
    // A crop from under the horizon has only the mist's own strip, never less than nothing.
    expect(placeHouse(HOUSE, 200, 100, [50, 48, 100, 50]).strip).toBe(34);
  });

  test('on every screen the part shown stays inside the picture, with its lamps, its lowest label and some sky in it', () => {
    const sample = JSON.parse(readFileSync(join(here, 'client/public/house/sample/house.json'), 'utf8')) as House;
    for (const [width, height, zoom] of [[280, 300, 0.887], [390, 460, 0.887], [430, 507, 0.887], [844, 300, 0.887], [919, 560, 0.887], [920, 476, 0.78], [1280, 560, 0.955], [1920, 756, 1], [2560, 1008, 1]] as const) {
      const [x, y, wide, high] = cropHouse(sample, width, height, zoom);
      const said = `${width}x${height}`;
      expect(x >= 0 && y >= 0 && x + wide <= sample.width + 1 && y + high <= sample.height + 1, `${said} inside`).toBe(true);
      expect(wide / high, `${said} shape`).toBeCloseTo(width / height, 1);
      const placed = placeHouse(sample, width, height, [x, y, wide, high]);
      expect(placed.strip, `${said} sky`).toBeGreaterThan(34);
      expect(Math.max(...Object.values(sample.places).map(({ tag }) => placed.put(tag)[1])), `${said} lowest label`).toBeLessThan(height);
      const middles = Object.values(sample.lights).map(({ spot: [a, b, w, h] }) => placed.put([a + w / 2, b + h / 2]));
      const seen = middles.filter(([a, b]) => a >= 0 && a <= width && b >= 0 && b <= height).length;
      // A narrow phone cuts the lamps at the sides; they are listed under the picture there.
      expect(seen, `${said} lamps`).toBeGreaterThanOrEqual(width >= 920 ? middles.length : middles.length / 2);
    }
  });

  test('a house with no lamps is shown from its middle', () => {
    expect(cropHouse({ ...HOUSE, lights: {}, places: {} }, 54, 108, 1)).toEqual([69, 0, 54, 108]);
  });
});

describe('the sky, the house and the weather as one picture', () => {
  const ASK: PictureAsk = { width: 192, height: 108, house: HOUSE, sky: { ...CLEAR, cond: 'snowy' }, snow: true, lit: ['porch'], motion: false };
  const picture = (ask: PictureAsk = ASK) => {
    const box = new Box();
    const told: boolean[] = [];
    const made = new OutsidePicture(box as unknown as HTMLElement, { quality: 'auto', offsetMinutes: -300, onHouse: (shown) => { told.push(shown); } });
    made.show(ask);
    const arrive = (ok: boolean) => { for (const image of Picture.asked.splice(0)) (ok ? image.onload : image.onerror)?.(); };
    const calls = () => box.layers.map(({ log }) => log.length);
    return { box, told, made, arrive, calls, names: () => box.layers.map(({ dataset }) => dataset.layer) };
  };

  test('three canvases: the sky at the back, the house, and what falls in front of both', () => {
    const { box, told, made, arrive, names } = picture();
    expect(names()).toEqual(['sky', 'house', 'falling']);
    expect(told).toEqual([]);
    arrive(true);
    expect(told).toEqual([true]);
    // Another house takes the place of the first, and is asked for on its own.
    const first = box.layers[1]!;
    made.show({ ...ASK, house: { ...HOUSE, bare: set('other'), snow: undefined } });
    expect([names(), box.layers[1] === first, first.width]).toEqual([['sky', 'house', 'falling'], false, 0]);
    expect(Picture.asked.map(({ src }) => src)).toEqual(expect.arrayContaining(['other-porch']));
    made.show({ ...ASK, house: null });
    expect(names()).toEqual(['sky', 'falling']);
    made.dispose();
    expect([box.layers, box.set]).toEqual([[], {}]);
  });

  test('the sky keeps to its strip while the house is on its way, and fills the box when it cannot be had', () => {
    page.chip = 'V3D 7.1';
    const { box, told, arrive } = picture();
    const tall = () => box.layers[0]!.height / box.layers[0]!.width;
    expect(box.set['--sky']).toBe('64px');
    expect(tall()).toBeCloseTo(64 / 192, 1);
    arrive(false);
    expect([box.set['--sky'], told]).toEqual(['100%', [false]]);
    expect(tall()).toBeCloseTo(108 / 192, 1);
    expect(picture({ ...ASK, house: null }).box.set['--sky']).toBe('100%');
  });

  test('asked for what it already shows it does nothing, and a sky some seconds on is the same sky', () => {
    const { made, arrive, calls } = picture();
    arrive(true);
    const before = calls();
    made.show({ ...ASK, lit: ['porch'], sky: { ...ASK.sky } });
    made.show({ ...ASK, sky: { ...ASK.sky, at: NOON + 20_000 } });
    expect(calls()).toEqual(before);
    made.show({ ...ASK, sky: { ...ASK.sky, at: NOON + 90_000 } });
    expect(calls()[1]).toBeGreaterThan(before[1]!);
  });

  test('a still picture has its snow too, and nothing runs on', () => {
    const { box, made, arrive } = picture();
    arrive(true);
    expect(box.layers[2]!.count('draw:canvas')).toBeGreaterThan(0);
    expect(frames.size).toBe(0);
    made.show({ ...ASK, sky: CLEAR });
    expect(box.layers[2]!.log.at(-1)).toBe('clearRect');
    expect(frames.size).toBe(0);
  });

  test('one clock moves the sky and what falls, and both stop when motion does', () => {
    page.chip = 'V3D 7.1';
    const { box, made } = picture({ ...ASK, motion: true });
    const fallen = () => box.layers[2]!.count('clearRect');
    const before = fallen();
    pass(1_000);
    expect(fallen()).toBeGreaterThan(before + 5);
    made.show({ ...ASK, motion: false });
    const held = fallen();
    pass(1_000);
    expect([fallen(), frames.size]).toEqual([held, 0]);
  });
});

// ------------------------------------------------------------------ what ships

describe('what ships with it', () => {
  test('the sample house has every picture it lists, each a WebP, and no other file', () => {
    const folder = join(here, 'client/public/house/sample');
    const art = JSON.parse(readFileSync(join(folder, 'house.json'), 'utf8')) as Required<HouseArt>;
    const listed = [art.far, ...[art.bare, art.snow].flatMap((pictures) => [...HOUSE_LOOKS.map((look) => pictures.looks[look]!), ...Object.values(pictures.glows).map((glow) => glow.src)])];
    expect(readdirSync(folder).sort()).toEqual([...listed, 'house.json'].sort());
    expect(Object.keys(art.snow.glows).sort()).toEqual(Object.keys(art.bare.glows).sort());
    let bytes = 0;
    for (const file of listed) {
      const head = readFileSync(join(folder, file)).subarray(0, 12).toString('latin1');
      expect(`${file} ${head.slice(0, 4)} ${head.slice(8)}`).toBe(`${file} RIFF WEBP`);
      bytes += statSync(join(folder, file)).size;
    }
    expect(bytes).toBeLessThan(2.5 * 1024 * 1024);
    for (const glow of [art.bare, art.snow].flatMap((pictures) => Object.values(pictures.glows))) {
      const [x, y, w, h] = glow.box;
      expect(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= art.width && y + h <= art.height).toBe(true);
    }
  });

  test('the borrowed sky keeps its licence and its source, and reaches for nothing on a network', () => {
    const folder = join(here, 'client/src/wall/outside/cielo');
    expect(readFileSync(join(folder, 'LICENSE'), 'utf8')).toContain('Copyright (c) 2026 Fabio Scarparo');
    expect(readFileSync(join(folder, 'NOTICE.md'), 'utf8')).toContain('a409979b90d82b6732579660c5cedca7bf634ca4');
    const code = readdirSync(folder).filter((file) => file.endsWith('.ts'));
    expect(code.length).toBeGreaterThan(4);
    for (const file of [...code, '../sky-scene.ts', '../house-scene.ts', '../falling.ts', '../framing.ts', '../picture.ts']) {
      const reach = readFileSync(join(folder, file), 'utf8').match(/https?:\/\/|\bfetch\(|XMLHttpRequest|WebSocket|import\(|sendBeacon/);
      expect(`${file}: ${reach?.[0] ?? 'nothing'}`).toBe(`${file}: nothing`);
    }
  });
});
