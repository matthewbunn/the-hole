/**
 * One living sky, drawn on one canvas (docs/LIVE-HOUSE.md): what the
 * wall asks for (a moment, a condition, whatever else the house sent) turned
 * into frames by the vendored renderer in ./cielo. The three weather surfaces
 * share this; nothing here knows React, Home Assistant or the network.
 *
 * - It draws at most the tier's frames a second, and none while the page is
 *   hidden, while it is stopped, or when nobody wants motion: then it draws one
 *   still frame each time the sky asked for changes.
 * - On `auto` it starts low and steps down (lite, then still) when frames run
 *   late for three seconds, so a small computer keeps a sky it can hold.
 * - With no WebGL, or when the picture is lost, the host keeps a plain painted
 *   sky (a gradient of the same colours) behind the empty canvas.
 * - `dispose` stops the loop, lets go of every listener and frees the picture.
 */
import { SkyRenderer, QUALITY, type SkyQuality } from './cielo/renderer.ts';
import { SKY_FLOAT, SKY_VEC3, buildSkyTarget, v3mix, v3norm, type SkyMoment, type SkyTarget } from './cielo/sky-model.ts';
import { clamp, lerp, linCss, smooth, type Vec2 } from './cielo/util.ts';
import { wrapPi } from './cielo/astro.ts';

/** Where the house is, to whole degrees; never an address (the server rounds it). */
export type SkyPlace = { lat: number; lon: number };

/** The sky asked for. Anything the house did not send is left out, and the condition's own look stands. */
export type SkyAsk = Omit<SkyMoment, 't' | 'lat' | 'lon' | 'hfov'> & {
  /** The moment drawn, in ms. */
  at: number;
  /** Null when the house has not said where it is: the sun then keeps plain clock hours. */
  place: SkyPlace | null;
};

export type SkyFraming = {
  width: number;
  height: number;
  /** How much of the foot, in the same px, sits behind forecast panels; the horizon rises over it. */
  ground?: number;
  /** Where the horizon lies, in px up from the foot, when a picture in front says so (the house's own horizon). */
  horizon?: number;
  /** Hills along the horizon, or an open sky with no land at all (behind the board). */
  land?: 'mountains' | 'hills' | 'none';
  /** How much of the sky the box takes in from foot to top, in radians: more of it, like a wider lens, where a picture leaves only a strip of sky. */
  reach?: number;
};

/** What stands in front of the sky takes its colours and its light from here. */
export type SkyTone = { elevation: number; cover: number; horizon: string; zenith: string; rain: number; snow: number; hail: number; fog: number; lean: number; day: number };

export type SkyQualityChoice = 'auto' | 'low' | 'medium';
export type SkyState = 'moving' | 'still' | 'painted';

/** The sun with no place to stand: noon at the zone's own noon, in a middling northern sky. */
export function clockPlace(offsetMinutes: number): SkyPlace {
  return { lat: 40, lon: clamp(offsetMinutes / 4, -180, 180) };
}

const AUTO_DOWN: Readonly<Record<SkyQuality, SkyQuality | null>> = { medium: 'low', low: 'lite', lite: null };
/** Frames this much over their time, for this long, step the quality down. */
const LATE_BY = 1.7;
const LATE_MS = 3_000;

export type SkySceneOptions = {
  quality?: SkyQualityChoice;
  /** False draws still frames only (the setting is off, or the device asks for less motion). */
  motion?: boolean;
  /** Minutes the house's clock is ahead of UTC, for a sun with no place. */
  offsetMinutes?: number;
  /** Told whenever the sky starts moving, falls still or becomes a painted one. */
  onState?: (state: SkyState) => void;
  /** Called once a frame drawn, with the seconds since the last (0 for a still one), so what falls in front keeps the sky's clock. */
  onFrame?: (dt: number) => void;
};

export class SkyScene {
  private readonly host: HTMLElement;
  private readonly options: SkySceneOptions;
  private renderer: SkyRenderer | null;
  private quality: SkyQuality;
  private motion: boolean;
  private tired = false;
  private ask: SkyAsk | null = null;
  private target: SkyTarget | null = null;
  private sky: SkyTarget | null = null;
  private view = { hfov: 2, hMin: -0.4, hMax: 0.7, front: -9, scenery: 0 };
  private framing: SkyFraming | null = null;
  private time = 60;
  private wind: Vec2 = [0, 0];
  private bolt = { v: 0, t: 99, az: 0, on: 0, seed: 0, next: 2.5, has: false };
  private raf = 0;
  private last = 0;
  private pace = { mean: 0, late: 0 };
  private said: SkyState | null = null;
  private readonly onVisible = () => { if (!document.hidden) { this.paint(); this.start(); } };

  constructor(host: HTMLElement, canvas: HTMLCanvasElement, options: SkySceneOptions = {}) {
    this.host = host;
    this.options = options;
    this.motion = options.motion ?? true;
    this.quality = options.quality === 'medium' ? 'medium' : 'low';
    const renderer = new SkyRenderer(canvas, {
      onLost: () => { this.halt(); this.tell(); },
      onRestored: () => { this.reframe(); this.paint(); this.start(); },
    });
    renderer.setQuality(this.quality);
    this.renderer = renderer;
    document.addEventListener('visibilitychange', this.onVisible);
    this.tell();
  }

  get state(): SkyState {
    if (!this.renderer || this.renderer.failed || this.renderer.lost) return 'painted';
    return this.motion && !this.tired && !this.renderer.software ? 'moving' : 'still';
  }

  /** The colours and the light of the sky asked for, for what stands in front of it; null before `show`. */
  get tone(): SkyTone | null {
    const t = this.target;
    if (!t) return null;
    return {
      elevation: t.altDeg, cover: t.cover, horizon: linCss(t.horizon, t.exposure), zenith: linCss(t.zenith, t.exposure),
      rain: t.rain, snow: t.snow, hail: t.hail, fog: t.fog, lean: clamp(t.windDir[0] * (0.2 + t.windSpeed * 3), -1, 1), day: smooth(-8, 8, t.altDeg),
    };
  }

  /** Fit the sky to its box. */
  frame(framing: SkyFraming): void {
    this.framing = framing;
    this.reframe();
    this.paint();
    this.start();
  }

  /** The sky to draw from now on; it eases from the last one unless `snap` or nothing moves. */
  show(ask: SkyAsk, snap = false): void {
    this.ask = ask;
    this.retarget();
    if (snap || !this.sky || this.state !== 'moving') this.paint();
    this.start();
  }

  setMotion(on: boolean): void {
    if (this.motion === on) return;
    this.motion = on;
    if (on) this.start(); else { this.halt(); this.paint(); }
    this.tell();
  }

  dispose(): void {
    this.halt();
    document.removeEventListener('visibilitychange', this.onVisible);
    this.renderer?.dispose();
    this.renderer = null;
    this.host.style.removeProperty('background-image');
  }

  // ---------------------------------------------------------------- inside

  private retarget(): void {
    const ask = this.ask;
    if (!ask) return;
    const place = ask.place ?? clockPlace(this.options.offsetMinutes ?? 0);
    const { at, place: _place, ...rest } = ask;
    this.target = buildSkyTarget({ ...rest, t: at, lat: place.lat, lon: place.lon, hfov: this.view.hfov });
    this.host.style.backgroundImage = `linear-gradient(to bottom, ${linCss(this.target.zenith, this.target.exposure)}, ${linCss(this.target.horizon, this.target.exposure)})`;
  }

  private reframe(): void {
    const f = this.framing;
    if (!f || !this.renderer || f.width <= 0 || f.height <= 0) return;
    const range = f.reach ?? 1.1;
    const ground = clamp(f.ground ?? 0, 0, f.height * 0.8);
    const land = f.land ?? 'none';
    const foot = f.horizon !== undefined ? clamp(f.horizon / f.height, 0, 0.8)
      : land === 'none' ? 0.02
      : (ground + 0.18 * (f.height - ground)) / f.height;
    const hMin = -foot * range;
    const hfov = clamp(range * (f.width / f.height), 1.1, 2.9);
    const front = land === 'none' || f.horizon !== undefined ? hMin - 1 : hMin + (ground * 0.86 + 9) * (range / f.height);
    this.view = { hfov, hMin, hMax: hMin + range, front, scenery: land === 'mountains' ? 1 : land === 'hills' ? 2 : 0 };
    // A tier's fineness is meant for a whole wall. A strip of sky over a picture gets the same number of dots, so it is drawn finer.
    const finer = Math.max(1, Math.sqrt((f.width / f.height) * (9 / 16)));
    this.renderer.resize(f.width, f.height, (window.devicePixelRatio || 1) * finer);
    this.retarget();
  }

  private paint(): void {
    if (this.target) this.draw(0, true);
  }

  private start(): void {
    if (this.raf || document.hidden || this.state !== 'moving' || !this.target || !this.framing) return;
    this.last = 0;
    this.raf = requestAnimationFrame(this.tick);
  }

  private halt(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private readonly tick = (at: number): void => {
    this.raf = 0;
    if (document.hidden || this.state !== 'moving') return;
    this.raf = requestAnimationFrame(this.tick);
    const every = 1000 / QUALITY[this.quality].fps;
    if (!this.last) this.last = at - every;
    const spent = at - this.last;
    if (spent < every - 2) return;
    this.last = at;
    this.watch(spent, every);
    this.draw(Math.min(spent / 1000, 0.1), false);
  };

  private watch(spent: number, every: number): void {
    if ((this.options.quality ?? 'auto') !== 'auto') return;
    const p = this.pace;
    p.mean = p.mean ? p.mean * 0.92 + spent * 0.08 : spent;
    p.late = p.mean > every * LATE_BY && spent < 500 ? p.late + spent : Math.max(0, p.late - spent * 0.5);
    if (p.late <= LATE_MS) return;
    this.pace = { mean: 0, late: 0 };
    const lower = AUTO_DOWN[this.quality];
    if (!lower) { this.tired = true; this.halt(); this.paint(); this.tell(); return; }
    this.quality = lower;
    this.renderer?.setQuality(lower);
    this.reframe();
  }

  private draw(dt: number, snap: boolean): void {
    const target = this.target;
    const renderer = this.renderer;
    if (!target || !renderer || !this.framing) return;
    let s = this.sky;
    if (!s || snap) s = this.sky = structuredClone(target);
    else {
      const k = 1 - Math.exp(-dt * 5);
      const slow = 1 - Math.exp(-dt * 2.5);
      for (const key of SKY_VEC3) s[key] = v3mix(s[key], target[key], k);
      s.sunDir = v3norm(s.sunDir);
      s.moonDir = v3norm(s.moonDir);
      s.lightDir = v3norm(s.lightDir);
      for (const key of SKY_FLOAT) s[key] = lerp(s[key], target[key], key === 'rain' || key === 'snow' || key === 'hail' ? slow : k);
      s.moonPhase += wrapPi(target.moonPhase - s.moonPhase) * k;
      s.slant = lerp(s.slant, target.slant, slow);
      s.lightning = lerp(s.lightning, target.lightning, slow);
      s.windSpeed = lerp(s.windSpeed, target.windSpeed, slow);
      s.windDir = [lerp(s.windDir[0], target.windDir[0], slow), lerp(s.windDir[1], target.windDir[1], slow)];
    }
    this.time = (this.time + dt) % 100_000;
    this.wind = [(this.wind[0] + s.windDir[0] * s.windSpeed * dt) % 4096, (this.wind[1] + s.windDir[1] * s.windSpeed * dt) % 4096];
    this.lightning(dt, s.lightning, !snap);
    const v = this.view;
    const b = this.bolt;
    renderer.draw(s, {
      time: this.time, wind: this.wind, flash: b.v, flashAz: b.az, bolt: b.on, boltSeed: b.seed,
      hfov: v.hfov, hMin: v.hMin, hMax: v.hMax, front: v.front, par: [0, 0], scenery: v.scenery,
    });
    this.options.onFrame?.(snap ? 0 : dt);
  }

  private lightning(dt: number, amount: number, moving: boolean): void {
    const b = this.bolt;
    if (amount > 0.3 && moving) {
      b.next -= dt;
      if (b.next <= 0) {
        b.t = 0;
        b.az = (Math.random() - 0.5) * this.view.hfov * 0.75;
        b.has = Math.random() < 0.65;
        b.seed = Math.random() * 100;
        b.next = (4 + Math.random() * 9) / amount;
      }
    }
    b.t += dt;
    const env = b.t < 0.05 ? 1 : b.t < 0.1 ? 0.25 : b.t < 0.17 ? 0.85 : Math.exp(-(b.t - 0.17) * 9);
    b.v = b.t > 1.2 ? 0 : env * Math.min(amount, 1);
    b.on = b.has && b.t < 0.28 ? env : 0;
  }

  private tell(): void {
    const state = this.state;
    if (state === this.said) return;
    this.said = state;
    this.options.onState?.(state);
  }
}
