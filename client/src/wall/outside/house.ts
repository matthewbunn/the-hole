/**
 * One house as its `house.json` lists it (docs/LIVE-HOUSE.md): its pictures,
 * its lamps and the places a label can stand, everything in the pictures' own
 * px. The made-up house ships with the client; a household's own comes from
 * this server, which has checked it (server/modules/map/outside-house.ts).
 */
import type { HouseArt, HouseBox, HousePictures } from './house-scene.ts';

/** `at` is the thing itself, `tag` its label's own corner, `path` the way power comes in, as an SVG path. */
export type HousePlace = { at: readonly [number, number]; tag: readonly [number, number]; path?: string };
export type House = HouseArt & {
  /** Where the land ends, in px from the top: the camera's own eye level. */
  horizon: number;
  /** What each lamp is called, and the part of the picture that switches it. */
  lights: Readonly<Record<string, { name: string; spot: HouseBox }>>;
  places: Readonly<Record<string, HousePlace>>;
};

/** Where the made-up house's pictures are served. */
export const SAMPLE_HOUSE = '/house/sample/';

/** The same house with an address in place of every file name. */
export function houseAt(house: House, address: (file: string) => string): House {
  const set = ({ looks, glows }: HousePictures): HousePictures => ({
    looks: Object.fromEntries(Object.entries(looks).map(([look, file]) => [look, address(file)])),
    glows: Object.fromEntries(Object.entries(glows).map(([id, glow]) => [id, { ...glow, src: address(glow.src) }])),
  });
  return {
    ...house,
    bare: set(house.bare),
    ...(house.snow ? { snow: set(house.snow) } : {}),
    ...(house.far ? { far: address(house.far) } : {}),
  };
}
