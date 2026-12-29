/**
 * WHICH HOUSE THE MAP SHOWS: the household's own plan when there is one (house-plan.ts), else the
 * made-up house in plan.ts. Everything that asks for the Map's rooms at run time asks here.
 *
 *   data/floor-plan.local.json  (or the path in BURROW_FLOOR_PLAN)
 *
 * The file is private: git ignores it, and data/floor-plan.example.json shows its shape with a
 * made-up house. It is read again when it changes, so an edit shows without a restart.
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { HAState } from '../../ha.ts';
import { parseHousePlan, placeKey, roomForArea, type HousePlan, type HouseTagKind } from './house-plan.ts';
import { ROOM_ART, type RoomArt } from './roomart.ts';
import { AREAS, ROOMS, type MapArea, type MapRoom } from './rooms.ts';

export type House = {
  /** The household's own plan, or null for the made-up house. */
  plan: HousePlan | null;
  rooms: readonly MapRoom[];
  roomById: ReadonlyMap<string, MapRoom>;
  areas: readonly MapArea[];
  roomArt: Record<string, RoomArt>;
};

const house = (plan: HousePlan | null, rooms: readonly MapRoom[], areas: readonly MapArea[], roomArt: Record<string, RoomArt>): House => (
  { plan, rooms, areas, roomArt, roomById: new Map(rooms.map((room) => [room.id, room])) }
);
const SAMPLE = house(null, ROOMS, AREAS, ROOM_ART);

export function houseOf(plan: HousePlan): House {
  const { view } = plan;
  return house(
    plan,
    plan.rooms.map(({ id, label }) => {
      const { center } = view.rooms[id]!;
      return { id, label, floor: 1, cx: center.x / 1067 * 100, cy: center.y / 1067 * 100 };
    }),
    // one floor, so no upstairs or downstairs; a room may be called Outside itself
    AREAS.filter((area) => area.id === 'outside' && !view.rooms[area.id]),
    // no painting: the screens draw a room's close-up from the plan itself
    Object.fromEntries(plan.rooms.map(({ id }) => [id, { crop: view.rooms[id]!.crop, art: '' }])),
  );
}

export function floorPlanPath(env: Record<string, string | undefined> = process.env): string {
  return env.BURROW_FLOOR_PLAN?.trim() || join(import.meta.dir, '..', '..', '..', 'data', 'floor-plan.local.json');
}

let held: { path: string; mtime: number; house: House } | null = null;
/** The house as it stands. A missing file is the made-up house; so is one that cannot be read, said once in the log. */
export function currentHouse(): House {
  const path = floorPlanPath();
  let mtime: number;
  try { mtime = statSync(path).mtimeMs; } catch { return SAMPLE; }
  if (held?.path === path && held.mtime === mtime) return held.house;
  let plan: HousePlan | null = null;
  try { plan = parseHousePlan(JSON.parse(readFileSync(path, 'utf8'))); } catch { /* said below */ }
  if (!plan) console.warn('[map] the floor plan file has no room Hearth can read, so the Map shows the sample house');
  held = { path, mtime, house: plan ? houseOf(plan) : SAMPLE };
  return held.house;
}

export type HouseTagSpot = { name: string; kind: HouseTagKind; room: string };

/**
 * Who is in which room, from the plan's own tags. A tag is here only while its sensor names a room
 * of this house and the house is in fresh touch; away, unknown or an old reading shows nothing.
 * Nothing is kept: no table, no log, no export.
 */
export function tagSpots(current: House, client: { getSync?(): { fresh: boolean }; getState(id: string): HAState | undefined } | undefined): HouseTagSpot[] {
  const { plan } = current;
  if (!plan?.tags.length || client?.getSync?.().fresh !== true) return [];
  return plan.tags.flatMap(({ name, kind, entity }) => {
    const state = client.getState(entity)?.state;
    const room = state && !['unknown', 'unavailable'].includes(placeKey(state)) ? roomForArea(plan, state) : null;
    return room ? [{ name, kind, room }] : [];
  });
}
