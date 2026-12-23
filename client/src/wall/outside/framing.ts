/**
 * How a house's picture lies in a box on the screen (docs/LIVE-HOUSE.md):
 * which part of it shows, where one of its own points lands, and how much of
 * the box is left for the sky. Pure numbers, so the lamps' switches and the
 * labels stand exactly where the canvases draw the house.
 */
import type { House } from './house.ts';
import type { HouseBox } from './house-scene.ts';
import type { SkyFraming } from './sky-scene.ts';

export type HousePlacing = {
  width: number;
  height: number;
  /** The part of the picture the box shows, in the picture's own px; it covers the box from its centre. */
  crop: HouseBox;
  /** One px of the picture, in px of the box, and where the picture's own corner lies. */
  scale: number;
  left: number;
  top: number;
  /** A point of the picture, in the box's px. */
  put: (point: readonly [number, number]) => [number, number];
  /** The top of the box in which sky can be seen, in px. */
  strip: number;
};

/** The sky is drawn this far past the horizon, for the mist that lies on it. */
const PAST_HORIZON = 34;

/** The house in a box: the whole picture, or the part named. */
export function placeHouse(house: House, width: number, height: number, crop: HouseBox = [0, 0, house.width, house.height]): HousePlacing {
  const [x, y, wide, high] = crop;
  const scale = Math.max(width / wide, height / high);
  const left = (width - wide * scale) / 2 - x * scale;
  const top = (height - high * scale) / 2 - y * scale;
  return {
    width, height, crop, scale, left, top,
    put: ([a, b]) => [left + a * scale, top + b * scale],
    strip: Math.min(height, Math.max(PAST_HORIZON, Math.ceil(top + house.horizon * scale + PAST_HORIZON))),
  };
}

/** The strip of sky over the house. The picture hides everything below its own horizon, so no more than that is drawn. */
export const skyOver = ({ width, height, strip }: HousePlacing): SkyFraming => ({
  width, height: strip, horizon: PAST_HORIZON,
  // A wide lens for the narrow strip a view from above leaves, and the whole sky's own for a picture that leaves more of it.
  reach: Math.max(0.56, (1.1 * strip) / height),
});

/** The sky with no house in front of it. */
export const skyAlone = (width: number, height: number): SkyFraming => ({ width, height, horizon: 40 });

/** A label's height on the wall and a little land under it, as a part of the picture's height. */
const LABEL = 0.08;

/**
 * The part of the picture a smaller screen shows: the box's own shape, `zoom`
 * of the most the picture can give it, around the lamps, with some sky over the
 * horizon and the lowest lamp and the lowest label still in it.
 */
export function cropHouse(house: House, width: number, height: number, zoom: number): HouseBox {
  const shape = width / height;
  const wide = Math.min(house.width, house.height * shape) * zoom;
  const high = wide / shape;
  const spots = Object.values(house.lights).map(({ spot }) => spot);
  const middle = spots.length ? spots.reduce((sum, [x, , w]) => sum + x + w / 2, 0) / spots.length : house.width / 2;
  const lowest = Math.max(0, ...spots.map(([, y, , h]) => y + h), ...Object.values(house.places).map(({ tag }) => tag[1] + LABEL * house.height));
  const held = (value: number, most: number): number => Math.round(Math.min(Math.max(value, 0), most));
  return [
    held(middle - wide / 2, house.width - wide), held(Math.max(house.horizon * 0.18, lowest - high), house.height - high),
    Math.round(wide), Math.round(high),
  ];
}
