/**
 * The map builder's draft: what someone has moved, taken off or renamed and not saved yet. Pure, so the
 * screen only draws it. A draft holds changes, never a copy of the devices: a fresh read of the house can
 * land under it at any time.
 */
import { clampToPolygon, pointInPolygon, type MapPoint } from '../../../../server/modules/map/geometry.ts';
import { MAP_PLAN } from '../../../../server/modules/map/plan.ts';
import type { MapMapping, MapMappingDevice, MapMappingPatch } from '../../api.ts';
import { MAP_HOUSE_BOX, type HouseBox } from '../map-house.ts';

export type Floor = 1 | 2;
/** Where a mark stands: x and y in percent of the map's canvas, as they are saved. */
export type Spot = { room: string; floor: Floor; x: number; y: number };
export type Change = { spot?: Spot | null; name?: string };
export type Draft = Readonly<Record<string, Change>>;

type RoomShape = { floor: Floor; polygon: readonly MapPoint[]; center: MapPoint };
const { width: W, height: H } = MAP_PLAN.canvas;

/** The rooms of the house on screen, in canvas px: the household's own, or the made-up house's. */
export function builderRooms(mapping: Pick<MapMapping, 'plan'>): Record<string, RoomShape> {
  return (mapping.plan?.rooms ?? MAP_PLAN.rooms) as Record<string, RoomShape>;
}
export const builderBox = (mapping: Pick<MapMapping, 'plan'>): HouseBox => mapping.plan?.box ?? MAP_HOUSE_BOX;

/** How far outside the walls a drop still means the nearest room: a porch camera hangs on the outer wall. In canvas px. */
export const NEAR_WALL = 45;

const percent = (value: number, whole: number) => Math.round(value / whole * 10_000) / 100;
const spotOf = (room: string, shape: RoomShape, at: MapPoint): Spot => ({ room, floor: shape.floor, x: percent(at.x, W), y: percent(at.y, H) });

/** The spot a point on the plan means, or null when it is out in the open. */
export function spotAt(rooms: Record<string, RoomShape>, floor: Floor, at: MapPoint): Spot | null {
  let near: Spot | null = null;
  let best = NEAR_WALL;
  for (const [id, shape] of Object.entries(rooms)) {
    if (shape.floor !== floor) continue;
    if (pointInPolygon(at, shape.polygon)) return spotOf(id, shape, at);
    const edge = clampToPolygon(at, shape.polygon, shape.center);
    const far = Math.hypot(edge.x - at.x, edge.y - at.y);
    if (far < best) { best = far; near = spotOf(id, shape, edge); }
  }
  return near;
}

export function roomMiddle(rooms: Record<string, RoomShape>, id: string): Spot | null {
  const shape = Object.hasOwn(rooms, id) ? rooms[id] : undefined;
  return shape ? spotOf(id, shape, shape.center) : null;
}

/** A client point in canvas px, given the box of the plan as drawn. */
export function canvasPoint(bounds: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, box: HouseBox, x: number, y: number): MapPoint {
  return { x: box.x + (x - bounds.left) / (bounds.width || 1) * box.w, y: box.y + (y - bounds.top) / (bounds.height || 1) * box.h };
}

/** One arrow key's step: a percent of the canvas, five with Shift. */
export function stepped(rooms: Record<string, RoomShape>, spot: Spot, key: string, large: boolean): Spot | null {
  const by = large ? 5 : 1;
  const move = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[key];
  return move ? spotAt(rooms, spot.floor, { x: (spot.x + move[0]!) * W / 100, y: (spot.y + move[1]!) * H / 100 }) : null;
}

/** Where the family sees this device now. A hidden mark is not on the map, wherever it was left. */
export function savedSpot(device: MapMappingDevice): Spot | null {
  const { room, floor, x, y, hidden } = device;
  return hidden || room === null || floor === null || x === null || y === null ? null : { room, floor, x, y };
}

const same = (a: Spot | null, b: Spot | null) => a === b || (!!a && !!b && a.room === b.room && a.floor === b.floor && a.x === b.x && a.y === b.y);

export type Mark = { device: MapMappingDevice; name: string; spot: Spot | null; moved: boolean };
export function marksOf(devices: readonly MapMappingDevice[], draft: Draft): Mark[] {
  return devices.map((device) => {
    const change = draft[device.entity_id];
    const saved = savedSpot(device);
    const spot = change?.spot === undefined ? saved : change.spot;
    return { device, name: change?.name ?? device.display_name, spot, moved: !same(spot, saved) };
  });
}

/** What Save sends: one patch for each device that really differs from what is saved. */
export function patchesOf(devices: readonly MapMappingDevice[], draft: Draft): MapMappingPatch[] {
  return marksOf(devices, draft).flatMap(({ device, name, spot, moved }) => {
    const renamed = name !== device.display_name;
    if (!moved && !renamed) return [];
    return [{
      entity_id: device.entity_id,
      ...(!moved ? {} : spot
        // hero: what someone put on the map shows on the whole floor, not only in its room's close-up
        ? { ...spot, room_x: null, room_y: null, hidden: false, hero: 1 as const }
        : { room: null, floor: null, x: null, y: null, room_x: null, room_y: null }),
      ...(renamed ? { display_name: name } : {}),
    }];
  });
}

/** What is still unsaved once `sent` has landed: only what changed again while it was on its way. */
export function afterSave(draft: Draft, sent: Draft): Draft {
  return Object.fromEntries(Object.entries(draft).filter(([id, change]) => sent[id] !== change));
}

export type Kind = MapMappingDevice['kind'];
export type GroupId = Kind | 'minor';
export const GROUPS: readonly { id: GroupId; title: string }[] = [
  { id: 'light', title: 'Lights' },
  { id: 'media', title: 'TVs and speakers' },
  { id: 'lock', title: 'Locks' },
  { id: 'vacuum', title: 'Robot vacuums' },
  { id: 'camera', title: 'Cameras' },
  { id: 'door', title: 'Doors and windows' },
  { id: 'motion', title: 'Motion' },
  { id: 'switch', title: 'Switches and plugs' },
  { id: 'temp', title: 'Temperature' },
  { id: 'minor', title: 'Settings and other bits' },
];
export const OPEN_AT_FIRST: readonly GroupId[] = ['light', 'media', 'lock', 'vacuum'];

/** The list beside the map. What the house calls a setting waits in the last group, unless it is on the map. */
export function groupsOf(marks: readonly Mark[], minor: ReadonlySet<string>, areas: Readonly<Record<string, string>>, query: string): { id: GroupId; title: string; marks: Mark[] }[] {
  const needle = query.trim().toLowerCase();
  const found = marks
    .filter(({ device, name }) => !needle || [name, device.entity_id, areas[device.entity_id] ?? ''].some((text) => text.toLowerCase().includes(needle)))
    .toSorted((a, b) => a.name.localeCompare(b.name) || a.device.entity_id.localeCompare(b.device.entity_id));
  return GROUPS.flatMap((group) => {
    const mine = found.filter(({ device, spot }) => (!spot && minor.has(device.entity_id) ? 'minor' : device.kind) === group.id);
    return mine.length ? [{ ...group, marks: mine }] : [];
  });
}

/** What the mark does once it is on the map, in one line. */
export const WHAT_IT_DOES: Readonly<Record<Kind, string>> = {
  light: 'Tap it on the Map to turn it on or off.',
  switch: 'One tap on the Map turns its power on or off.',
  media: 'Tap it on the Map to see what is playing.',
  camera: 'Tap it on the Map to look through it.',
  door: 'Shows open or closed on the Map page.',
  motion: 'Footprints show in this room when something moves.',
  temp: 'Its reading shows beside the name of the room.',
  lock: 'Shows locked or unlocked on the Map page. A tap never unlocks it.',
  vacuum: 'Shows whether it is out cleaning, on the Map page.',
};
