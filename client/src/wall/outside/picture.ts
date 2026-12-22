/**
 * The living picture as one thing (docs/LIVE-HOUSE.md): the sky, the house in
 * front of it and what falls in front of both, three canvases in one box. A
 * page says what it wants shown and nothing else; this works out the framing,
 * hands each layer its part, and does nothing at all when what is asked for is
 * what it already shows, so a page may ask on every read of the house.
 *
 * It makes its canvases itself: a canvas whose WebGL was let go can never be
 * drawn on again, so every picture starts with new ones.
 *
 * With no house to show (none asked for, or not one of its pictures would
 * load) the sky fills the box. The house is asked for again now and then, and
 * comes in when it is there.
 */
import { Falling } from './falling.ts';
import { placeHouse, skyAlone, skyOver } from './framing.ts';
import type { House } from './house.ts';
import { HouseScene, type HouseBox } from './house-scene.ts';
import { SkyScene, type SkyAsk, type SkyQualityChoice } from './sky-scene.ts';

export type PictureAsk = {
  width: number;
  height: number;
  /** The house in front of the sky; null for the sky alone. */
  house: House | null;
  /** The part of the house's picture to show; the whole of it when left out. */
  crop?: HouseBox;
  sky: SkyAsk;
  /** Snow is lying. */
  snow: boolean;
  /** The lamps that read on. */
  lit: readonly string[];
  /** False draws stills: the setting is off, the device asks for less motion, or nobody can see the picture now. */
  motion: boolean;
};

export type OutsidePictureOptions = {
  quality: SkyQualityChoice;
  /** Minutes the house's clock is ahead of UTC, for a sun with no place. */
  offsetMinutes: number;
  /** Told when the house is in the picture, and when none of its looks would load. */
  onHouse?: (shown: boolean) => void;
};

export class OutsidePicture {
  private readonly host: HTMLElement;
  private readonly options: OutsidePictureOptions;
  private readonly sky: SkyScene;
  private readonly skyCanvas: HTMLCanvasElement;
  private readonly falling: Falling;
  private readonly fallingCanvas: HTMLCanvasElement;
  private house: { art: House; canvas: HTMLCanvasElement; scene: HouseScene } | null = null;
  private ask: PictureAsk | null = null;
  /** What was last framed and last shown, to tell a new ask from the same one. */
  private framed = '';
  private shown = '';

  constructor(host: HTMLElement, options: OutsidePictureOptions) {
    this.host = host;
    this.options = options;
    this.skyCanvas = this.layer('sky');
    this.fallingCanvas = this.layer('falling');
    host.append(this.skyCanvas, this.fallingCanvas);
    this.falling = new Falling(this.fallingCanvas);
    this.sky = new SkyScene(host, this.skyCanvas, {
      quality: options.quality, offsetMinutes: options.offsetMinutes, onFrame: (dt) => this.falling.tick(dt),
    });
  }

  show(ask: PictureAsk): void {
    this.ask = ask;
    if (this.house?.art !== (ask.house ?? undefined)) this.change(ask.house);
    this.sky.setMotion(ask.motion);
    this.house?.scene.setMotion(ask.motion);
    this.frame(ask);

    // A sky a few seconds on is the same sky: the moment counts by the minute.
    const shown = JSON.stringify([{ ...ask.sky, at: Math.round(ask.sky.at / 60_000) }, ask.snow, ask.lit]);
    if (shown === this.shown) return;
    const snap = !this.shown;
    this.shown = shown;
    this.sky.show(ask.sky, snap);
    const tone = this.sky.tone!;
    this.house?.scene.show({
      elevation: tone.elevation, cloud: tone.cover, snow: ask.snow || ask.sky.cond.startsWith('snowy'), lit: new Set(ask.lit),
      fog: { amount: tone.fog, color: tone.horizon },
    }, snap);
    this.falling.show({ rain: tone.rain, snow: tone.snow, hail: tone.hail, lean: tone.lean, color: tone.day > 0.5 ? 'white' : 'lightsteelblue' });
    // A sky that stands still draws no more frames, so its rain or snow is drawn here.
    this.falling.tick(0);
  }

  dispose(): void {
    this.change(null);
    this.sky.dispose();
    this.falling.dispose();
    this.skyCanvas.remove();
    this.fallingCanvas.remove();
    this.host.style.removeProperty('--sky');
  }

  // ---------------------------------------------------------------- inside

  private layer(name: 'sky' | 'house' | 'falling'): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.dataset.layer = name;
    return canvas;
  }

  /** Another house, or none: its canvas goes between the sky and what falls. */
  private change(art: House | null): void {
    this.house?.scene.dispose();
    this.house?.canvas.remove();
    this.house = null;
    this.framed = '';
    this.shown = '';
    if (!art) return;
    const canvas = this.layer('house');
    this.skyCanvas.after(canvas);
    const scene = new HouseScene(canvas, art, {
      onShown: (shown) => {
        if (this.ask) this.frame(this.ask);
        this.options.onHouse?.(shown);
      },
    });
    this.house = { art, canvas, scene };
  }

  private frame(ask: PictureAsk): void {
    const { width, height, crop } = ask;
    // The sky keeps to its strip while the house is on its way, so nothing jumps when it is there.
    const house = this.house?.scene.shown === false ? null : this.house;
    const framed = JSON.stringify([width, height, crop, house !== null]);
    if (framed === this.framed || width <= 0 || height <= 0) return;
    this.framed = framed;
    const placed = house && placeHouse(house.art, width, height, crop);
    this.host.style.setProperty('--sky', placed ? `${placed.strip}px` : '100%');
    this.sky.frame(placed ? skyOver(placed) : skyAlone(width, height));
    this.house?.scene.frame({ width, height, crop });
    this.falling.frame(width, height);
  }
}
