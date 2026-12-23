/**
 * The house in front of the living sky (docs/LIVE-HOUSE.md): pictures of
 * one house, every one taken from the same spot, put together on one canvas
 * with a see-through sky. Nothing here knows React, Home Assistant or the
 * network; it is told what to show and where its pictures are.
 *
 * - Four looks (a clear day, a grey day, dusk, night) are mixed by how high the
 *   sun stands and how much of the sky is cloud. A second set, with snow lying,
 *   is used while the house says so.
 * - Each light has one picture that holds only that light's own glow. It is
 *   added on top while the light reads on, so every mix of lights comes out
 *   right and no picture is made per combination.
 * - It draws when something changed, and for the half second a change takes to
 *   fade; there is no loop. The page then moves one finished picture, which a
 *   small computer can do, instead of a stack of blended ones.
 * - A picture that will not load is left out, and asked for again a minute
 *   later. Until the looks a moment needs are here the last ones stay up, so a
 *   change never blinks; with no look at all the page is told (`onShown`), and
 *   keeps the sky and a plain list of the lights.
 */
import { placed } from '../../base.ts';
import { clamp, lerp, smooth } from './cielo/util.ts';

export const HOUSE_LOOKS = ['clear', 'overcast', 'dusk', 'night'] as const;
export type HouseLook = (typeof HOUSE_LOOKS)[number];
/** x, y, width and height in the picture's own px. */
export type HouseBox = readonly [number, number, number, number];
/** One light's glow: the picture of it alone, and where that crop sits in the whole. */
export type HouseGlow = { src: string; box: HouseBox };
export type HousePictures = { looks: Partial<Record<HouseLook, string>>; glows: Readonly<Record<string, HouseGlow>> };
export type HouseArt = {
  width: number;
  height: number;
  bare: HousePictures;
  snow?: HousePictures;
  /** One picture whose alpha says how far off each part is, so that fog can lie by distance; without it fog thins from top to foot. */
  far?: string;
};

export type HouseAsk = {
  /** The sun over the horizon, in degrees. */
  elevation: number;
  /** How much of the sky is cloud, 0 to 1. */
  cloud: number;
  /** Snow is lying. */
  snow: boolean;
  /** The lights that read on. A light that cannot be read is not lit. */
  lit: ReadonlySet<string>;
  /** Fog over the house: how thick, 0 to 1, and its colour. */
  fog?: { amount: number; color: string };
};

export type HouseFraming = {
  width: number;
  height: number;
  /** The part of the picture shown, in its own px; it covers the box from its centre. The whole picture when left out. */
  crop?: HouseBox;
};

/** How much of each look is in the picture. The four always add up to one. */
export function houseMix(elevation: number, cloud: number): Record<HouseLook, number> {
  const day = smooth(-3, 9, elevation);
  const night = 1 - smooth(-12, -4, elevation);
  const dusk = Math.max(0, 1 - day - night);
  const grey = smooth(0.5, 0.88, cloud);
  // A grey evening has no afterglow: part of its dusk is the grey day, going dark.
  const flat = dusk * grey * 0.3;
  return { clear: day * (1 - grey), overcast: day * grey + flat, dusk: dusk - flat, night };
}

/** How strongly a lit lamp shows: all of it at night, a little by day, never nothing. */
export function glowStrength(elevation: number, cloud: number): number {
  const dark = 1 - smooth(-5, 7, elevation);
  return lerp(lerp(0.16, 0.34, clamp(cloud, 0, 1)), 1, dark);
}

type Loaded = { image: HTMLImageElement; state: 'coming' | 'here' | 'failed'; at: number };
const FADE_MS = 500;
/** A picture that would not load is asked for again when the scene is next told what to show, this long after. */
const RETRY_MS = 60_000;

export type HouseSceneOptions = {
  motion?: boolean;
  /** Told when the house is on the canvas, and when not one of its looks would load. */
  onShown?: (shown: boolean) => void;
};

export class HouseScene {
  /** Whether a look is on the canvas; null until the first one is here or none would load. */
  shown: boolean | null = null;
  private readonly canvas: HTMLCanvasElement;
  private readonly art: HouseArt;
  private readonly onShown?: (shown: boolean) => void;
  private readonly pictures = new Map<string, Loaded>();
  private readonly level = new Map<string, number>();
  private mist: { color: string; canvas: HTMLCanvasElement } | null = null;
  private framing: HouseFraming | null = null;
  private ask: HouseAsk | null = null;
  private now: { elevation: number; cloud: number; snow: number; fog: number } | null = null;
  private motion: boolean;
  private raf = 0;
  private last = 0;
  private gone = false;

  constructor(canvas: HTMLCanvasElement, art: HouseArt, options: HouseSceneOptions = {}) {
    this.canvas = canvas;
    this.art = art;
    this.motion = options.motion ?? true;
    this.onShown = options.onShown;
  }

  frame(framing: HouseFraming): void {
    this.framing = framing;
    // As fine as the screen, but never finer than the picture itself: a large screen would only be made to draw more of the same dots.
    const [, , wide, high] = framing.crop ?? [0, 0, this.art.width, this.art.height];
    const scale = Math.min(window.devicePixelRatio || 1, Math.max(1, Math.min(wide / framing.width, high / framing.height)));
    const width = Math.round(framing.width * scale);
    const height = Math.round(framing.height * scale);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.draw();
  }

  /** What to show from now on; it fades from the last unless `snap` or nothing moves. */
  show(ask: HouseAsk, snap = false): void {
    this.ask = ask;
    this.gather();
    if (snap || !this.motion || !this.now || document.hidden) this.settle();
    else if (!this.raf) { this.last = 0; this.raf = requestAnimationFrame(this.step); }
  }

  setMotion(on: boolean): void {
    if (this.motion === on) return;
    this.motion = on;
    if (!on) this.settle();
  }

  dispose(): void {
    this.gone = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const { image } of this.pictures.values()) image.removeAttribute('src');
    this.pictures.clear();
    this.canvas.width = 0;
    this.canvas.height = 0;
  }

  // ---------------------------------------------------------------- inside

  private set(snow: boolean): HousePictures {
    return snow && this.art.snow ? this.art.snow : this.art.bare;
  }

  /** Ask for the pictures this moment needs, once each. */
  private gather(): void {
    const ask = this.ask;
    if (!ask) return;
    for (const look of this.looks()) this.load(look);
    for (const id of ask.lit) this.load(this.set(ask.snow).glows[id]?.src);
    if (ask.fog) this.load(this.art.far);
  }

  private load(src: string | undefined): void {
    const before = src ? this.pictures.get(src) : undefined;
    if (!src || (before && (before.state !== 'failed' || Date.now() - before.at < RETRY_MS))) return;
    const image = new Image();
    const entry: Loaded = { image, state: 'coming', at: Date.now() };
    this.pictures.set(src, entry);
    image.decoding = 'async';
    image.onload = () => {
      if (this.gone) return;
      entry.state = 'here';
      this.draw();
    };
    image.onerror = () => {
      if (this.gone) return;
      entry.state = 'failed';
      entry.at = Date.now();
      if (!this.shown && this.looks().every((look) => this.pictures.get(look)?.state === 'failed')) this.tell(false);
    };
    image.src = placed(src);
  }

  /** The looks this moment is made of. */
  private looks(): string[] {
    const { ask } = this;
    if (!ask) return [];
    const { looks } = this.set(ask.snow);
    const mix = houseMix(ask.elevation, ask.cloud);
    return HOUSE_LOOKS.flatMap((look) => (mix[look] > 0.01 ? looks[look] ?? [] : []));
  }

  private tell(shown: boolean): void {
    if (this.shown === shown) return;
    this.shown = shown;
    this.onShown?.(shown);
  }

  private picture(src: string | undefined): HTMLImageElement | null {
    const entry = src ? this.pictures.get(src) : undefined;
    return entry?.state === 'here' ? entry.image : null;
  }

  private settle(): void {
    const ask = this.ask;
    if (!ask) return;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.now = { elevation: ask.elevation, cloud: ask.cloud, snow: Number(ask.snow), fog: ask.fog?.amount ?? 0 };
    this.level.clear();
    for (const id of ask.lit) this.level.set(id, 1);
    this.draw();
  }

  private readonly step = (at: number): void => {
    this.raf = 0;
    const { ask, now } = this;
    if (!ask || !now || this.gone) return;
    const spent = this.last ? Math.min(at - this.last, 100) : 16;
    this.last = at;
    const by = spent / FADE_MS;
    let busy = false;
    const near = (from: number, to: number, stride: number): number => {
      if (Math.abs(to - from) <= stride) return to;
      busy = true;
      return from + Math.sign(to - from) * stride;
    };
    now.elevation = near(now.elevation, ask.elevation, by * Math.max(6, Math.abs(ask.elevation - now.elevation) * 2));
    now.cloud = near(now.cloud, ask.cloud, by);
    now.snow = near(now.snow, Number(ask.snow), by);
    now.fog = near(now.fog, ask.fog?.amount ?? 0, by);
    for (const id of new Set([...this.level.keys(), ...ask.lit])) {
      const next = near(this.level.get(id) ?? 0, ask.lit.has(id) ? 1 : 0, by);
      if (next > 0) this.level.set(id, next); else this.level.delete(id);
    }
    this.draw();
    if (busy) this.raf = requestAnimationFrame(this.step);
  };

  private draw(): void {
    const { framing, now, ask } = this;
    const pen = this.canvas.getContext('2d');
    if (!framing || !now || !ask || !pen || !this.canvas.width || this.gone) return;

    const mix = houseMix(now.elevation, now.cloud);
    const sets: [HousePictures, number][] = this.art.snow
      ? [[this.art.bare, 1 - now.snow], [this.art.snow, now.snow]]
      : [[this.art.bare, 1]];
    const looks = sets.flatMap(([set, share]) => HOUSE_LOOKS.flatMap((look) => {
      const part = mix[look] * share;
      const image = part > 0.004 ? this.picture(set.looks[look]) : null;
      return image ? [{ image, part }] : [];
    }));
    const mask = looks[0]?.image;
    if (!mask) return;

    const [cx, cy, cw, ch] = framing.crop ?? [0, 0, this.art.width, this.art.height];
    const scale = Math.max(this.canvas.width / cw, this.canvas.height / ch);
    const left = (this.canvas.width - cw * scale) / 2 - cx * scale;
    const top = (this.canvas.height - ch * scale) / 2 - cy * scale;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.globalCompositeOperation = 'source-over';
    pen.globalAlpha = 1;
    pen.clearRect(0, 0, this.canvas.width, this.canvas.height);
    pen.setTransform(scale, 0, 0, scale, left, top);

    // The looks, each over the last by its share of what is already down, so the shares come out as asked.
    let down = 0;
    for (const { image, part } of looks) {
      down += part;
      pen.globalAlpha = part / down;
      pen.drawImage(image, 0, 0, this.art.width, this.art.height);
    }

    // The lamps, added as light is, then held to the house's own outline.
    const strength = glowStrength(now.elevation, now.cloud);
    let glowing = false;
    pen.globalCompositeOperation = 'screen';
    for (const [set, share] of sets) {
      if (share <= 0.004) continue;
      for (const [id, level] of this.level) {
        const glow = set.glows[id];
        const image = this.picture(glow?.src);
        if (!glow || !image) continue;
        pen.globalAlpha = strength * level * share;
        pen.drawImage(image, ...glow.box);
        glowing = true;
      }
    }
    if (now.fog > 0.004 && ask.fog) {
      pen.globalCompositeOperation = 'source-atop';
      pen.globalAlpha = now.fog;
      const mist = this.fogged(ask.fog.color);
      if (mist) pen.drawImage(mist, 0, 0, this.art.width, this.art.height);
      else {
        // Thickest at the far trees, thinnest at the grass in front.
        const veil = pen.createLinearGradient(0, this.art.height * 0.2, 0, this.art.height);
        const at = (amount: number) => `color-mix(in srgb, ${ask.fog!.color} ${Math.round(amount * 100)}%, transparent)`;
        veil.addColorStop(0, at(0.86));
        veil.addColorStop(0.45, at(0.62));
        veil.addColorStop(1, at(0.3));
        pen.fillStyle = veil;
        pen.fillRect(0, 0, this.art.width, this.art.height);
      }
    }
    if (glowing) {
      pen.globalCompositeOperation = 'destination-in';
      pen.globalAlpha = 1;
      pen.drawImage(mask, 0, 0, this.art.width, this.art.height);
    }
    this.tell(true);
  }

  /** The fog in its own colour, laid out as the picture of distances says; null until that picture is here. */
  private fogged(color: string): HTMLCanvasElement | null {
    const far = this.picture(this.art.far);
    if (!far) return null;
    if (this.mist?.color === color) return this.mist.canvas;
    const canvas = this.mist?.canvas ?? document.createElement('canvas');
    // Setting its size also wipes it.
    canvas.width = far.naturalWidth;
    canvas.height = far.naturalHeight;
    const pen = canvas.getContext('2d');
    if (!pen) return null;
    pen.globalCompositeOperation = 'source-over';
    pen.drawImage(far, 0, 0);
    pen.globalCompositeOperation = 'source-in';
    pen.fillStyle = color;
    pen.fillRect(0, 0, canvas.width, canvas.height);
    this.mist = { color, canvas };
    return canvas;
  }
}
