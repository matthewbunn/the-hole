/**
 * Cielo Weather Card v0.3.2 (a409979), src/60-renderer.js, typed. MIT, see
 * ./LICENSE and ./NOTICE.md. WebGL 1 and the lite, low and medium tiers only:
 * upstream's high, cinema and epic tiers are left out (a wall's Raspberry Pi
 * cannot hold them), and so is everything they alone need.
 *
 * Draws one full-screen triangle at a fraction of the page's size and lets the
 * compositor scale it up, which keeps the fill cost low.
 */
import { SKY_FRAG, SKY_SMOOTH, SKY_VERT } from './shader.ts';
import { SKY_FLOAT, SKY_VEC3, type SkyTarget } from './sky-model.ts';
import { mulberry32, type Vec2, type Vec3 } from './util.ts';

export type SkyQuality = 'lite' | 'low' | 'medium';

export const QUALITY: Readonly<Record<SkyQuality, { scale: number; steps: number; light: number; fps: number }>> = {
  lite: { scale: 0.25, steps: 12, light: 1, fps: 15 },
  low: { scale: 0.34, steps: 16, light: 2, fps: 24 },
  medium: { scale: 0.5, steps: 26, light: 3, fps: 30 },
};

/** What changes from frame to frame, beside the sky itself. */
export type SkyFrame = {
  time: number;
  wind: Vec2;
  flash: number;
  flashAz: number;
  bolt: number;
  boltSeed: number;
  hfov: number;
  hMin: number;
  hMax: number;
  /** The foreground's crest, in the same units as hMin and hMax; below hMin draws no ground. */
  front: number;
  par: Vec2;
  /** 0 none, 1 mountains, 2 hills. */
  scenery: number;
};

type Uniforms = Record<string, WebGLUniformLocation | null>;
/** Where the sky is drawn before its clouds are smoothed: a picture the size of the canvas. */
type Frame = { texture: WebGLTexture; buffer: WebGLFramebuffer; width: number; height: number };

export class SkyRenderer {
  readonly canvas: HTMLCanvasElement;
  failed = false;
  lost = false;
  /** True when only a software renderer answered: the caller draws still frames. */
  software = false;
  quality: SkyQuality | null = null;
  private requested: SkyQuality | null = null;
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private u: Uniforms = {};
  private buffer: WebGLBuffer | null = null;
  private texture: WebGLTexture | null = null;
  private smooth: { program: WebGLProgram; u: Uniforms } | null = null;
  private frame: Frame | null = null;
  private readonly onLost: (event: Event) => void;
  private readonly onRestored: () => void;

  constructor(canvas: HTMLCanvasElement, options: { onLost?: () => void; onRestored?: () => void } = {}) {
    this.canvas = canvas;
    this.onLost = (event) => {
      event.preventDefault();
      this.lost = true;
      options.onLost?.();
    };
    this.onRestored = () => {
      this.lost = false;
      this.setup();
      const quality = this.requested;
      this.quality = null;
      if (quality) this.setQuality(quality);
      options.onRestored?.();
    };
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.setup();
  }

  private setup(): void {
    const opts: WebGLContextAttributes = {
      alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
      preserveDrawingBuffer: false, powerPreference: 'low-power',
    };
    const open = (extra: WebGLContextAttributes): WebGLRenderingContext | null => {
      try { return this.canvas.getContext('webgl', { ...opts, ...extra }) as WebGLRenderingContext | null; } catch { return null; }
    };
    // Hardware first; with only a software renderer (a VM, a kiosk with no acceleration) a plain context, and still frames.
    let gl = open({ failIfMajorPerformanceCaveat: true });
    this.software = !gl;
    if (!gl) gl = open({});
    if (gl && !this.software) {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const name = String((info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
      this.software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
    }
    if (!gl) { this.failed = true; return; }
    this.gl = gl;
    this.program = null;
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.texture = this.noiseTexture(gl);
    this.smooth = this.link(gl, SKY_VERT, SKY_SMOOTH);
    this.frame = null;
  }

  /** The picture the first pass draws in, made again when the canvas changes size; null where there can be none, and the sky goes straight to the canvas. */
  private frameOf(gl: WebGLRenderingContext, width: number, height: number): Frame | null {
    if (this.frame?.width === width && this.frame.height === height) return this.frame;
    this.dropFrame(gl);
    const texture = gl.createTexture();
    const buffer = gl.createFramebuffer();
    if (!texture || !buffer) return null;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    this.frame = { texture, buffer, width, height };
    return this.frame;
  }

  private dropFrame(gl: WebGLRenderingContext): void {
    if (!this.frame) return;
    gl.deleteFramebuffer(this.frame.buffer);
    gl.deleteTexture(this.frame.texture);
    this.frame = null;
  }

  /** Two shifted copies of one 256 by 256 noise in R and G, so 3D value noise is a single lookup. */
  private noiseTexture(gl: WebGLRenderingContext): WebGLTexture | null {
    const size = 256;
    const rnd = mulberry32(20261215);
    const r = new Uint8Array(size * size);
    for (let i = 0; i < r.length; i++) r[i] = (rnd() * 256) | 0;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const j = ((y - 17) & 255) * size + ((x - 37) & 255);
        data[i * 4] = r[i]!;
        data[i * 4 + 1] = r[j]!;
        data[i * 4 + 3] = 255;
      }
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return tex;
  }

  setQuality(name: SkyQuality): void {
    if (this.failed) return;
    this.requested = name;
    if (this.quality === name) return;
    this.quality = name;
    this.compile(name);
  }

  private compile(name: SkyQuality): void {
    const gl = this.gl;
    if (!gl || gl.isContextLost()) return;
    const q = QUALITY[name];
    const made = this.link(gl, SKY_VERT, `#define STEPS ${q.steps}\n#define LSTEPS ${q.light}\n${SKY_FRAG}`);
    if (!made) { this.failed = true; return; }
    if (this.program) gl.deleteProgram(this.program);
    this.program = made.program;
    this.u = made.u;
  }

  private link(gl: WebGLRenderingContext, vertex: string, fragment: string): { program: WebGLProgram; u: Uniforms } | null {
    const vs = this.shader(gl, gl.VERTEX_SHADER, vertex);
    const fs = vs && this.shader(gl, gl.FRAGMENT_SHADER, fragment);
    if (!vs || !fs) return null;
    const program = gl.createProgram();
    if (!program) return null;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, 'aPos');
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('The sky did not link', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }
    const u: Uniforms = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      if (info) u[info.name] = gl.getUniformLocation(program, info.name);
    }
    return { program, u };
  }

  private shader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
    const made = gl.createShader(type);
    if (!made) return null;
    gl.shaderSource(made, source);
    gl.compileShader(made);
    if (!gl.getShaderParameter(made, gl.COMPILE_STATUS)) {
      console.warn('The sky did not compile', gl.getShaderInfoLog(made));
      gl.deleteShader(made);
      return null;
    }
    return made;
  }

  /** Size the drawing for a box of `width` by `height` CSS px; true when it changed. */
  resize(width: number, height: number, density = 1): boolean {
    if (this.failed) return false;
    const q = QUALITY[this.quality ?? 'low'];
    const dpr = Math.min(density || 1, 2);
    const w = Math.max(1, Math.round(width * dpr * q.scale));
    const h = Math.max(1, Math.round(height * dpr * q.scale));
    if (this.canvas.width === w && this.canvas.height === h) return false;
    this.canvas.width = w;
    this.canvas.height = h;
    return true;
  }

  private uniforms(gl: WebGLRenderingContext, s: SkyTarget, v: SkyFrame, w: number, h: number): void {
    const u = this.u;
    const f1 = (name: string, x: number) => { if (u[name]) gl.uniform1f(u[name], x); };
    const f2 = (name: string, x: number, y: number) => { if (u[name]) gl.uniform2f(u[name], x, y); };
    const f3 = (name: string, a: Vec3) => { if (u[name]) gl.uniform3f(u[name], a[0], a[1], a[2]); };
    const named = (key: string) => `u${key[0]!.toUpperCase()}${key.slice(1)}`;
    f2('uRes', w, h);
    f1('uTime', v.time);
    for (const key of SKY_VEC3) f3(named(key), s[key]);
    for (const key of SKY_FLOAT) f1(named(key), s[key]);
    f1('uMoonPhase', s.moonPhase);
    f2('uWind', v.wind[0], v.wind[1]);
    f1('uSlant', s.slant);
    f1('uFlash', v.flash);
    f1('uFlashAz', v.flashAz);
    f1('uBolt', v.bolt);
    f1('uBoltSeed', v.boltSeed);
    f1('uHfov', v.hfov);
    f1('uHMin', v.hMin);
    f1('uHMax', v.hMax);
    f1('uFront', v.front);
    f2('uPar', v.par[0], v.par[1]);
    f1('uScenery', v.scenery);
  }

  draw(s: SkyTarget, v: SkyFrame): boolean {
    const gl = this.gl;
    if (this.failed || this.lost || !gl || !this.program || gl.isContextLost()) return false;
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (w <= 0 || h <= 0) return false;
    const frame = this.smooth && this.frameOf(gl, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame?.buffer ?? null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    if (this.u.uNoise) gl.uniform1i(this.u.uNoise, 0);
    this.uniforms(gl, s, v, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.smooth && frame) {
      const { program, u } = this.smooth;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D, frame.texture);
      if (u.uFrame) gl.uniform1i(u.uFrame, 0);
      if (u.uDot) gl.uniform2f(u.uDot, 1 / w, 1 / h);
      if (u.uStars) gl.uniform1f(u.uStars, s.night);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    return true;
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      if (this.program) gl.deleteProgram(this.program);
      if (this.smooth) gl.deleteProgram(this.smooth.program);
      this.dropFrame(gl);
      if (this.texture) gl.deleteTexture(this.texture);
      if (this.buffer) gl.deleteBuffer(this.buffer);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    this.gl = null;
    this.program = null;
    this.smooth = null;
    this.failed = true;
  }
}
