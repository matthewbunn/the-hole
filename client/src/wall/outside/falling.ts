/**
 * What falls in front of the house: rain, snow or hail on one see-through
 * canvas, for the depth the sky's own rain (behind the house) cannot give.
 * It has no loop of its own: the sky calls `tick` once a frame it draws
 * (sky-scene.ts, `onFrame`), so the scene has one clock and stops as one.
 * With nothing falling the canvas is clear and `tick` returns at once.
 */
import { mulberry32 } from './cielo/util.ts';

export type FallingAsk = {
  /** Strengths, 0 to 1 (cielo/sky-model.ts gives them for each condition). */
  rain: number;
  snow: number;
  hail: number;
  /** Sideways push, -1 to 1. */
  lean: number;
  /** The colour of what falls. */
  color: string;
};

type Drop = { x: number; y: number; z: number; sway: number };
const MOST = 150;

export class Falling {
  private readonly canvas: HTMLCanvasElement;
  private readonly drops: Drop[] = [];
  private ask: FallingAsk | null = null;
  private clean = true;
  /** One soft flake, painted once in its colour and stamped at every size. */
  private flake: { color: string; image: HTMLCanvasElement } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const next = mulberry32(7);
    for (let i = 0; i < MOST; i++) this.drops.push({ x: next(), y: next(), z: 0.35 + 0.65 * next() ** 2, sway: next() * Math.PI * 2 });
  }

  frame(width: number, height: number): void {
    this.canvas.width = Math.round(width);
    this.canvas.height = Math.round(height);
    this.clean = true;
    this.tick(0);
  }

  show(ask: FallingAsk): void {
    this.ask = ask;
  }

  /** Move on by `dt` seconds and draw; 0 draws the same moment again. */
  tick(dt: number): void {
    const pen = this.canvas.getContext('2d');
    const { width, height } = this.canvas;
    const ask = this.ask;
    if (!pen || !width || !height) return;
    const most = ask ? Math.max(ask.rain, ask.snow, ask.hail) : 0;
    if (!ask || most < 0.02) {
      if (!this.clean) pen.clearRect(0, 0, width, height);
      this.clean = true;
      return;
    }
    pen.clearRect(0, 0, width, height);
    this.clean = false;
    pen.fillStyle = ask.color;
    pen.strokeStyle = ask.color;
    pen.lineCap = 'round';
    const share = height / 1080;
    const snows = Math.round(MOST * ask.snow);
    const rains = Math.round(MOST * Math.max(ask.rain, ask.hail * 0.6));
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i]!;
      const flake = i < snows;
      if (!flake && i >= rains) continue;
      const speed = flake ? 0.075 + 0.11 * d.z : ask.hail > ask.rain ? 1.1 + 0.5 * d.z : 1.15 + 0.75 * d.z;
      d.y += speed * dt;
      d.sway += dt * (0.7 + d.z);
      d.x += dt * (ask.lean * speed * (flake ? 0.55 : 0.16) + (flake ? Math.sin(d.sway) * 0.012 : 0));
      if (d.y > 1.03) { d.y -= 1.08; d.x = (d.x + 0.37 + d.z * 0.21) % 1; }
      if (d.x > 1.02) d.x -= 1.04; else if (d.x < -0.02) d.x += 1.04;
      const x = d.x * width;
      const y = d.y * height;
      if (flake) {
        const size = (6 + 17 * d.z * d.z) * share;
        pen.globalAlpha = 0.4 + 0.5 * d.z;
        pen.drawImage(this.stamp(ask.color), x - size / 2, y - size / 2, size, size);
      } else if (ask.hail > ask.rain) {
        pen.globalAlpha = 0.75;
        pen.beginPath();
        pen.arc(x, y, (2 + 2.4 * d.z) * share, 0, Math.PI * 2);
        pen.fill();
      } else {
        const long = (26 + 46 * d.z) * share;
        pen.globalAlpha = 0.16 + 0.3 * d.z;
        pen.lineWidth = (1 + 1.4 * d.z) * share;
        pen.beginPath();
        pen.moveTo(x, y);
        pen.lineTo(x - ask.lean * long * 0.16, y - long);
        pen.stroke();
      }
    }
    pen.globalAlpha = 1;
  }

  private stamp(color: string): HTMLCanvasElement {
    if (this.flake?.color === color) return this.flake.image;
    const image = document.createElement('canvas');
    image.width = image.height = 48;
    const pen = image.getContext('2d');
    if (pen) {
      const soft = pen.createRadialGradient(24, 24, 0, 24, 24, 24);
      soft.addColorStop(0, color);
      soft.addColorStop(0.35, `color-mix(in srgb, ${color} 78%, transparent)`);
      // Its own colour to the rim: a canvas mixes towards plain `transparent` through grey, a ring in front of white.
      soft.addColorStop(1, `color-mix(in srgb, ${color} 1%, transparent)`);
      pen.fillStyle = soft;
      pen.fillRect(0, 0, 48, 48);
    }
    this.flake = { color, image };
    return image;
  }

  dispose(): void {
    this.ask = null;
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
}
