/**
 * A HOUSEHOLD'S OWN FLOOR PLAN (docs/FLOOR-PLAN.md): the house on the Map drawn from a small
 * private file instead of the made-up house in plan.ts. This half is pure: it reads the file's
 * content and works out the drawing. house.ts finds the file and says which house is in use.
 *
 * The file is written in feet (or metres: only the proportions matter). x runs left to right and y
 * runs from the front of the house to the back, so the front is drawn at the bottom. What comes out
 * is in the same 1067 x 1067 canvas the made-up house uses, so a saved placement (a percent of the
 * canvas) means the same thing on both.
 */
import { clampToPolygon, pointInPolygon, type MapPoint } from './geometry.ts';

const CANVAS = 1067;
/** Paper kept between the house and the canvas's edge, in canvas px. */
const MARGIN = 20;

type Box = { x: number; y: number; w: number; h: number };
export type HouseInkTone = 'wall' | 'rail' | 'window' | 'furniture';
/** One stroke of the drawing, in the shape the wall's floor inks (client plan-ink.ts PlanInkShape). */
export type HouseInk = { tag: 'path'; d: string; tone: HouseInkTone; w: number; cap?: string; fill?: true; main?: true; at: number };
export type HousePlanRoom = { floor: 1; polygon: MapPoint[]; center: MapPoint; crop: Box };
/** What a screen needs to draw the house. `version` changes when the drawing does. */
export type HousePlanView = {
  version: string;
  box: Box;
  rooms: Record<string, HousePlanRoom>;
  ink: HouseInk[];
  /** Where furniture stands, so footprints walk around it. */
  blocks: Box[];
};
export type HousePlanRoomInfo = { id: string; label: string; areas: string[] };
export type HouseTagKind = 'person' | 'dog' | 'cat';
export type HouseTag = { name: string; kind: HouseTagKind; entity: string };
export type HousePlan = { view: HousePlanView; rooms: HousePlanRoomInfo[]; tags: HouseTag[] };

const ID = /^[a-z][a-z0-9-]{0,31}$/;
const TAG_ENTITY = /^(sensor|device_tracker|person|input_select|input_text|select)\.[a-z0-9_]+$/;
const MOST = { rooms: 40, lines: 400, tags: 12 };
const FAR = 2_000;

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const words = (value: unknown, most: number): string | null => (typeof value === 'string' && value.trim() ? value.trim().slice(0, most) : null);
const numbers = (value: unknown, count: number): number[] | null => (
  Array.isArray(value) && value.length === count && value.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= FAR) ? value as number[] : null
);
const rows = (value: unknown, count: number): number[][] => (Array.isArray(value) ? value : []).slice(0, MOST.lines).map((row) => numbers(row, count)).filter((row) => row !== null);

/** A name as Home Assistant and people write it, down to its letters and digits: "Living Room" and living_room are one. */
export function placeKey(value: string): string {
  return value.trim().toLowerCase().replaceAll(/[^a-z0-9]+/g, '_').replaceAll(/^_+|_+$/g, '');
}

const r1 = (value: number) => Math.round(value * 10) / 10;

/** A room's outline: `[x0, y0, x1, y1]` for a plain room, or a list of corners. */
function outline(value: unknown): MapPoint[] | null {
  const box = numbers(value, 4);
  if (box) {
    const [a, b, c, d] = box as [number, number, number, number];
    return a === c || b === d ? null : [{ x: a, y: b }, { x: c, y: b }, { x: c, y: d }, { x: a, y: d }];
  }
  if (!Array.isArray(value) || value.length < 3 || value.length > 40) return null;
  const corners = value.map((corner) => numbers(corner, 2));
  return corners.every((corner) => corner !== null) ? corners.map((corner) => ({ x: corner![0]!, y: corner![1]! })) : null;
}

/** A spot inside an outline: the middle of its box when that is inside, else the roomiest grid spot. */
function middle(polygon: readonly MapPoint[]): MapPoint {
  const xs = polygon.map((p) => p.x); const ys = polygon.map((p) => p.y);
  const x0 = Math.min(...xs); const x1 = Math.max(...xs); const y0 = Math.min(...ys); const y1 = Math.max(...ys);
  const centre = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  if (pointInPolygon(centre, polygon)) return centre;
  let best = centre; let room = -1;
  for (let i = 1; i < 24; i += 1) for (let j = 1; j < 24; j += 1) {
    const p = { x: x0 + (x1 - x0) * i / 24, y: y0 + (y1 - y0) * j / 24 };
    if (!pointInPolygon(p, polygon)) continue;
    const open = Math.min(...polygon.map((a, k) => {
      const b = polygon[(k + 1) % polygon.length]!;
      const dx = b.x - a.x; const dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    }));
    if (open > room) { room = open; best = p; }
  }
  return best;
}

/** What is left of a straight wall once its doors, windows and openings are cut out of it. */
function cutWall(wall: number[], cuts: readonly number[][]): number[][] {
  const [x0, y0, x1, y1] = wall as [number, number, number, number];
  const upright = x0 === x1;
  if (!upright && y0 !== y1) return [wall]; // a slanted wall is drawn whole
  let parts = [upright ? [Math.min(y0, y1), Math.max(y0, y1)] : [Math.min(x0, x1), Math.max(x0, x1)]];
  for (const cut of cuts) {
    const [a, b, c, d] = cut as [number, number, number, number];
    const on = (v: number, line: number) => Math.abs(v - line) < 0.02;
    if (upright ? !(on(a, x0) && on(c, x0)) : !(on(b, y0) && on(d, y0))) continue;
    const lo = upright ? Math.min(b, d) : Math.min(a, c);
    const hi = upright ? Math.max(b, d) : Math.max(a, c);
    parts = parts.flatMap(([from, to]) => (hi <= from! || lo >= to! ? [[from!, to!]]
      : [[from!, lo], [hi, to!]].filter(([m, n]) => n! - m! > 0.01)));
  }
  return parts.map(([from, to]) => (upright ? [x0, from!, x0, to!] : [from!, y0, to!, y0]));
}

/** Read and check the file's content. A broken entry is left out; with no room left there is no plan. */
export function parseHousePlan(raw: unknown): HousePlan | null {
  if (!isObject(raw)) return null;
  const shapes: { info: HousePlanRoomInfo; polygon: MapPoint[]; at: MapPoint }[] = [];
  for (const entry of (Array.isArray(raw.rooms) ? raw.rooms : []).slice(0, MOST.rooms)) {
    if (!isObject(entry)) continue;
    const label = words(entry.name, 24);
    const id = typeof entry.id === 'string' ? entry.id : label ? placeKey(label).replaceAll('_', '-') : '';
    const polygon = outline(entry.shape);
    if (!label || !ID.test(id) || !polygon || shapes.some((shape) => shape.info.id === id)) continue;
    const named = numbers(entry.label, 2);
    const at = named && pointInPolygon({ x: named[0]!, y: named[1]! }, polygon) ? { x: named[0]!, y: named[1]! } : middle(polygon);
    const areas = (Array.isArray(entry.areas) ? entry.areas : []).flatMap((area) => (typeof area === 'string' && placeKey(area) ? [placeKey(area)] : [])).slice(0, 12);
    shapes.push({ info: { id, label, areas: [...new Set([placeKey(id), placeKey(label), ...areas])] }, polygon, at });
  }
  if (!shapes.length) return null;

  const walls = rows(raw.walls, 4);
  const windows = [...rows(raw.windows, 4), ...rows(raw.garageDoors, 4)];
  const doors = rows(raw.doors, 6);
  const screens = rows(raw.screens, 4);
  const cuts = [...windows, ...rows(raw.openings, 4), ...doors.map((door) => door.slice(0, 4))];

  const xs = [...shapes.flatMap((s) => s.polygon.map((p) => p.x)), ...walls.flatMap((w) => [w[0]!, w[2]!])];
  const ys = [...shapes.flatMap((s) => s.polygon.map((p) => p.y)), ...walls.flatMap((w) => [w[1]!, w[3]!])];
  const left = Math.min(...xs); const back = Math.max(...ys);
  const wide = Math.max(...xs) - left; const deep = back - Math.min(...ys);
  const scale = (CANVAS - 2 * MARGIN) / Math.max(wide, deep);
  // centred in the canvas both ways
  const x0 = (CANVAS - wide * scale) / 2; const y0 = (CANVAS - deep * scale) / 2;
  const X = (x: number) => r1(x0 + (x - left) * scale);
  const Y = (y: number) => r1(y0 + (back - y) * scale);
  const place = (p: MapPoint): MapPoint => ({ x: X(p.x), y: Y(p.y) });
  const boxOf = (points: readonly MapPoint[]): Box => {
    const px = points.map((p) => p.x); const py = points.map((p) => p.y);
    const x = Math.min(...px); const y = Math.min(...py);
    return { x, y, w: r1(Math.max(...px) - x), h: r1(Math.max(...py) - y) };
  };

  const ink: HouseInk[] = [];
  const add = (tone: HouseInkTone, w: number, d: string, at: number, more: Partial<HouseInk> = {}) => { ink.push({ tag: 'path', d, tone, w, at: r1(at), ...more }); };
  const line = (a: number, b: number, c: number, d: number) => `M${X(a)} ${Y(b)}L${X(c)} ${Y(d)}`;

  const blocks: Box[] = [];
  for (const piece of (Array.isArray(raw.furniture) ? raw.furniture : []).slice(0, MOST.lines)) {
    if (!isObject(piece)) continue;
    const drawn = furniture(piece, X, Y, scale);
    if (!drawn) continue;
    add('furniture', 3.5, drawn.d, drawn.box.y);
    if (piece.kind !== 'steps' && piece.kind !== 'hatch') blocks.push(drawn.box);
  }
  for (const wall of walls) for (const part of cutWall(wall, cuts)) {
    add('wall', 5, line(part[0]!, part[1]!, part[2]!, part[3]!), Math.min(Y(part[1]!), Y(part[3]!)), { cap: 'square', main: true });
  }
  for (const [a, b, c, d] of windows as [number, number, number, number][]) {
    const long = Math.hypot(c - a, d - b) || 1; // two thin lines, a pane apart
    const ox = (d - b) / long * 2.3 / scale; const oy = (c - a) / long * 2.3 / scale;
    add('window', 2, line(a - ox, b + oy, c - ox, d + oy) + line(a + ox, b - oy, c + ox, d - oy), Math.min(Y(b), Y(d)));
  }
  for (const [hx, hy, ex, ey, sx, sy] of doors as [number, number, number, number, number, number][]) {
    const h = place({ x: hx, y: hy }); const e = place({ x: ex, y: ey }); const s = place({ x: sx, y: sy });
    const radius = r1(Math.hypot(e.x - h.x, e.y - h.y));
    const sweep = (s.x - h.x) * (e.y - h.y) - (s.y - h.y) * (e.x - h.x) > 0 ? 1 : 0;
    add('rail', 1.9, `M${h.x} ${h.y}L${s.x} ${s.y}A${radius} ${radius} 0 0 ${sweep} ${e.x} ${e.y}`, Math.min(h.y, e.y, s.y));
  }
  for (const [a, b, c, d] of rows(raw.partitions, 4) as [number, number, number, number][]) add('rail', 1.9, line(a, b, c, d), Math.min(Y(b), Y(d)));
  for (const [a, b, c, d] of screens as [number, number, number, number][]) {
    // a thin line with small posts along it
    const top = Math.min(Y(b), Y(d));
    add('rail', 2.2, line(a, b, c, d), top);
    const count = Math.max(1, Math.round(Math.hypot(c - a, d - b) * scale / 44));
    let posts = '';
    for (let i = 0; i <= count; i += 1) posts += `M${r1(X(a + (c - a) * i / count) - 2.5)} ${r1(Y(b + (d - b) * i / count) - 2.5)}h5v5h-5z`;
    add('wall', 0.5, posts, top, { fill: true });
  }

  const rooms = Object.fromEntries(shapes.map(({ info, polygon, at }): [string, HousePlanRoom] => {
    const drawn = polygon.map(place);
    return [info.id, { floor: 1, polygon: drawn, center: place(at), crop: boxOf(drawn) }];
  }));
  const whole = boxOf([place({ x: left, y: back }), place({ x: left + wide, y: back - deep })]);
  const pad = 8;
  const view = { box: { x: r1(whole.x - pad), y: r1(whole.y - pad), w: r1(whole.w + 2 * pad), h: r1(whole.h + 2 * pad) }, rooms, ink, blocks };

  const tags: HouseTag[] = [];
  for (const entry of (Array.isArray(raw.tags) ? raw.tags : []).slice(0, MOST.tags)) {
    if (!isObject(entry)) continue;
    const name = words(entry.name, 14);
    if (!name || typeof entry.entity !== 'string' || !TAG_ENTITY.test(entry.entity)) continue;
    tags.push({ name, entity: entry.entity, kind: entry.kind === 'dog' || entry.kind === 'cat' ? entry.kind : 'person' });
  }
  return { view: { version: fingerprint(JSON.stringify(view)), ...view }, rooms: shapes.map(({ info }) => info), tags };
}

function fingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) hash = Math.imul(hash ^ value.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

/** One piece of furniture as a single line drawing, from its box (or its circle) and its kind. */
function furniture(piece: Record<string, unknown>, X: (x: number) => number, Y: (y: number) => number, scale: number): { d: string; box: Box } | null {
  const ring = (cx: number, cy: number, r: number) => `M${r1(cx - r)} ${r1(cy)}a${r1(r)} ${r1(r)} 0 1 0 ${r1(2 * r)} 0a${r1(r)} ${r1(r)} 0 1 0 ${r1(-2 * r)} 0z`;
  const circle = numbers(piece.circle, 3);
  if (circle) {
    const [x, y, r] = circle as [number, number, number];
    if (!(r > 0)) return null;
    const size = r * scale;
    return { d: ring(X(x), Y(y), size), box: { x: r1(X(x) - size), y: r1(Y(y) - size), w: r1(2 * size), h: r1(2 * size) } };
  }
  const at = numbers(piece.box, 4);
  if (!at || at[0] === at[2] || at[1] === at[3]) return null;
  const x = Math.min(X(at[0]!), X(at[2]!)); const y = Math.min(Y(at[1]!), Y(at[3]!));
  const w = Math.abs(X(at[2]!) - X(at[0]!)); const h = Math.abs(Y(at[3]!) - Y(at[1]!));
  const rect = (bx: number, by: number, bw: number, bh: number, want: number) => {
    const r = r1(Math.max(0, Math.min(want, bw / 2, bh / 2)));
    if (!(bw > 0) || !(bh > 0)) return '';
    return `M${r1(bx + r)} ${r1(by)}h${r1(bw - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${r1(bh - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}h${r1(2 * r - bw)}a${r} ${r} 0 0 1 ${-r} ${-r}v${r1(2 * r - bh)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
  };
  const short = Math.min(w, h);
  let d = rect(x, y, w, h, piece.kind === 'tub' || piece.kind === 'toilet' ? 9 : piece.kind === 'drums' ? 26 : 3);
  switch (piece.kind) {
    case 'bed': {
      // two pillows at the head: the left end of a bed lying across, the far end of one lying front to back
      const p = short * .06;
      if (w > h) d += rect(x + p, y + p, w * .2, h / 2 - 1.5 * p, 4) + rect(x + p, y + h / 2 + p / 2, w * .2, h / 2 - 1.5 * p, 4) + rect(x + w * .28, y, w * .72, h, 4);
      else d += rect(x + p, y + p, w / 2 - 1.5 * p, h * .2, 4) + rect(x + w / 2 + p / 2, y + p, w / 2 - 1.5 * p, h * .2, 4) + rect(x, y + h * .3, w, h * .7, 4);
      break;
    }
    case 'sofa':
    case 'tub': d += rect(x + short * .14, y + short * .14, w - short * .28, h - short * .28, 8); break;
    case 'sink': { const sw = Math.min(w * .5, 30); const sh = Math.min(h * .55, 19); d += rect(x + (w - sw) / 2, y + (h - sh) / 2, sw, sh, 5); break; }
    case 'stove': for (const i of [.28, .72]) for (const j of [.28, .72]) d += ring(x + w * i, y + h * j, short * .15); break;
    case 'washer': d += ring(x + w / 2, y + h / 2, short * .32); break;
    case 'drums': d += ring(x + w * .35, y + h * .5, short * .28) + ring(x + w * .7, y + h * .28, short * .15) + ring(x + w * .72, y + h * .7, short * .15); break;
    case 'steps': {
      const across = piece.across === true; // treads drawn across a flight that climbs left to right
      const treads = Math.max(2, Math.min(16, typeof piece.count === 'number' ? Math.round(piece.count) : 4));
      for (let i = 1; i < treads; i += 1) d += across ? `M${r1(x + w * i / treads)} ${r1(y)}v${r1(h)}` : `M${r1(x)} ${r1(y + h * i / treads)}h${r1(w)}`;
      break;
    }
    case 'hatch': {
      // a dashed outline: a way up, not a thing on the floor
      d = '';
      const dash = 6; const gap = 4;
      for (let t = 0; t < w; t += dash + gap) { const s = r1(Math.min(dash, w - t)); d += `M${r1(x + t)} ${r1(y)}h${s}M${r1(x + t)} ${r1(y + h)}h${s}`; }
      for (let t = 0; t < h; t += dash + gap) { const s = r1(Math.min(dash, h - t)); d += `M${r1(x)} ${r1(y + t)}v${s}M${r1(x + w)} ${r1(y + t)}v${s}`; }
      break;
    }
  }
  return { d, box: { x: r1(x), y: r1(y), w: r1(w), h: r1(h) } };
}

/** The room an area name means, by its id, its name, or one of its `areas`. */
export function roomForArea(plan: HousePlan, area: string): string | null {
  const key = placeKey(area);
  return key ? plan.rooms.find((room) => room.areas.includes(key))?.id ?? null : null;
}

type Placed = { entity_id: string; room: string | null; floor: number | null; x: number | null; y: number | null };

/**
 * Where a saved row stands in this house. A row saved for another house (the made-up one, or an
 * older drawing) keeps its room when this house has it, and moves to that room's middle when its
 * spot is outside the room; a room this house does not have leaves it unsorted. Nothing is written:
 * the row itself changes only when a Keeper moves the mark.
 */
export function placeInHouse<T extends Placed>(row: T, view: HousePlanView): T {
  if (row.room === null) return row;
  const room = Object.hasOwn(view.rooms, row.room) ? view.rooms[row.room] : undefined;
  if (!room) return { ...row, room: null, floor: null, x: null, y: null };
  const { crop, polygon, center } = room;
  let at: MapPoint;
  const saved = row.x === null || row.y === null ? null : { x: row.x * CANVAS / 100, y: row.y * CANVAS / 100 };
  // Just outside the walls is a Keeper's hand; far outside is another house's drawing.
  const near = 60;
  if (saved && saved.x >= crop.x - near && saved.x <= crop.x + crop.w + near && saved.y >= crop.y - near && saved.y <= crop.y + crop.h + near) {
    if (pointInPolygon(saved, polygon)) return row.floor === 1 ? row : { ...row, floor: 1 };
    at = clampToPolygon(saved, polygon, center);
  } else at = spotInRoom(row.entity_id, room);
  return { ...row, floor: 1, x: percent(at.x), y: percent(at.y) };
}

const percent = (value: number) => Math.round(value / CANVAS * 10_000) / 100;

/** A steady spot of its own about a room's middle for a mark nobody has placed yet. */
function spotInRoom(entityId: string, room: HousePlanRoom): MapPoint {
  let hash = 0x811c9dc5;
  for (let i = 0; i < entityId.length; i += 1) hash = Math.imul(hash ^ entityId.charCodeAt(i), 0x01000193);
  hash >>>= 0;
  const spread = (part: number) => (part % 101) / 100 - .5;
  const at = { x: room.center.x + spread(hash) * room.crop.w * .5, y: room.center.y + spread(hash >>> 9) * room.crop.h * .5 };
  return pointInPolygon(at, room.polygon) ? at : clampToPolygon(at, room.polygon, room.center);
}

/** A room's middle with that spread, in percent of the canvas: where a new mark is first put. */
export function firstSpot(view: HousePlanView, roomId: string, entityId: string): { x: number; y: number } | null {
  const room = Object.hasOwn(view.rooms, roomId) ? view.rooms[roomId] : undefined;
  if (!room) return null;
  const at = spotInRoom(entityId, room);
  return { x: percent(at.x), y: percent(at.y) };
}
