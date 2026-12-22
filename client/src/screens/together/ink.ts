/**
 * The love note's drawing sheet, its rules only: strokes from 0 to 1000 across and down on a sheet twice as wide as it
 * is tall, the same strokes the Owlery's pad makes (../owlery-ink.ts) and the server checks (server/modules/owlery/ink.ts).
 * No React and no events in here: a caller reads the pointer first and hands numbers in.
 */
import type { InkStroke } from '../../api.ts';
import { sameInkPoint } from '../owlery-ink.ts';

export const MAX_STROKES = 256;
/** The points a letter holds before the sheet is full; the server's own limit is in bytes and a little higher. */
export const MAX_POINTS = 6500;

const points = (strokes: readonly InkStroke[]) => strokes.reduce((sum, stroke) => sum + stroke.p.length, 0);

/** No room for another line, or for more of this one. */
export function sheetFull(strokes: readonly InkStroke[]): boolean {
  return strokes.length >= MAX_STROKES || points(strokes) >= MAX_POINTS;
}

export function startLine(strokes: readonly InkStroke[], point: [number, number]): readonly InkStroke[] {
  return sheetFull(strokes) ? strokes : [...strokes, { p: [point] }];
}

/** A finger at rest adds nothing, and a full sheet takes no more. */
export function drawTo(strokes: readonly InkStroke[], point: [number, number]): readonly InkStroke[] {
  const last = strokes.at(-1);
  if (!last || points(strokes) >= MAX_POINTS || sameInkPoint(last.p.at(-1), point)) return strokes;
  return [...strokes.slice(0, -1), { p: [...last.p, point] }];
}

/** A line's points on a sheet 1000 wide and 500 tall. A dot is a line of no length, which a round pen draws as a dot. */
export function inkPath(stroke: InkStroke): string {
  const [first] = stroke.p;
  return first ? [first, ...stroke.p].map(([x, y]) => `${x},${y / 2}`).join(' ') : '';
}
