/**
 * A household's own floor plan, drawn (docs/FLOOR-PLAN.md): the whole house, or one room of it.
 * The sample house has painted pictures; a plan from a private file is drawn here from its strokes,
 * in the Map's own ink. And the name tags that stand on it.
 */
import { memo } from 'react';
import type { HousePlanView, HouseTagSpot } from '../api.ts';
import { pointInPolygon } from '../../../server/modules/map/geometry.ts';
import { mapPointToHouse } from './map-house.ts';
import './house-plan.css';

type Box = { x: number; y: number; w: number; h: number };

/** Drawn again only when the plan itself changes: a poll hands over an equal copy every few seconds. */
export const HousePlanArt = memo(function HousePlanArt({ plan, crop, label }: { plan: HousePlanView; crop?: Box; label?: string }) {
  const view = crop ?? { x: 0, y: 0, w: 1067, h: 1067 };
  return (
    <svg className={`house-plan-art${crop ? ' is-room' : ''}`} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      {plan.ink.map((stroke, i) => (
        <path key={i} className={`house-ink-${stroke.tone}${stroke.fill ? ' is-filled' : ''}`} d={stroke.d} strokeWidth={stroke.w * (stroke.tone === 'furniture' ? .55 : 1)} strokeLinecap={stroke.cap as 'square' | undefined} />
      ))}
    </svg>
  );
}, (a, b) => a.plan.version === b.plan.version && a.label === b.label && a.crop?.x === b.crop?.x && a.crop?.y === b.crop?.y && a.crop?.w === b.crop?.w);

/** A box of the plan, as large as its parent allows, for a page that shows the plan by itself. Children stand in percent of the canvas. */
export function HousePlanSheet({ plan, label, children }: { plan: HousePlanView; label?: string; children?: React.ReactNode }) {
  const { box } = plan;
  const origin = mapPointToHouse({ x: 0, y: 0 }, box);
  return (
    <div className="house-plan-sheet" style={{ aspectRatio: `${box.w} / ${box.h}` }}>
      <div style={{ position: 'absolute', left: `${origin.x}%`, top: `${origin.y}%`, width: `${1067 / box.w * 100}%`, height: `${1067 / box.h * 100}%` }}>
        <HousePlanArt plan={plan} label={label} />
        {children}
      </div>
    </div>
  );
}

/** A tag's face: a person's first letter, or their animal. */
export function TagFace({ tag }: { tag: Pick<HouseTagSpot, 'name' | 'kind'> }) {
  if (tag.kind === 'person') return <>{[...tag.name][0]!.toUpperCase()}</>;
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {tag.kind === 'dog' ? (
        <>
          <path className="tag-line" d="M7 5.5c3-2 7-2 10 0 1.2 3 .8 6-.6 8.500l-1.400 4.500c-.8 2-5.200 2-6 0l-1.400-4.500C6.200 11.500 5.800 8.500 7 5.500z" />
          <path d="M7.300 4.800C4 4.500 1.800 8 2 13c.1 2.600 2.600 2.800 3.600.6C6.700 11 6.200 7.500 7.300 4.800zM16.700 4.800C20 4.500 22.200 8 22 13c-.1 2.600-2.600 2.800-3.600.6C17.300 11 17.800 7.500 16.700 4.800z" />
        </>
      ) : <path className="tag-line" d="M5 10V3.500l4 3.200c2-.6 4-.6 6 0l4-3.200V10c1 5-2.500 9-7 9s-8-4-7-9zM2 12.500l3 .5M2 16l3-.8M22 12.500l-3 .5M22 16l-3-.8" />}
      <circle cx="9.600" cy="10.500" r="1.200" /><circle cx="14.400" cy="10.500" r="1.200" />
      <path d="M9.800 14.200h4.400c0 1.700-1 2.600-2.200 2.600s-2.200-.9-2.200-2.600z" />
    </svg>
  );
}

export function NameTag({ tag, roomLabel, className = '', x, y }: { tag: HouseTagSpot; roomLabel: string; className?: string; x: string; y: string }) {
  return (
    <span className={`house-tag${tag.kind === 'person' ? '' : ' is-pet'} ${className}`} style={{ left: x, top: y }} role="img" aria-label={`${tag.name}: ${roomLabel}`} data-house-tag={tag.name}>
      <i aria-hidden="true"><TagFace tag={tag} /></i>
      <b aria-hidden="true">{tag.name}</b>
    </span>
  );
}

/**
 * Where each tag stands on the page's plan, in canvas px: in its room, clear of the room's name, the
 * marks and the other tags where there is space, else as far from them as the room allows.
 */
export function pageTagSpots(plan: HousePlanView, tags: readonly HouseTagSpot[], marks: readonly { x: number; y: number }[]): { tag: HouseTagSpot; x: number; y: number }[] {
  const taken = [...marks];
  return tags.flatMap((tag) => {
    const room = plan.rooms[tag.room];
    if (!room) return [];
    const { crop, center, polygon } = room;
    let best = center; let bestScore = -Infinity;
    for (let i = 1; i < 12; i += 1) for (let j = 1; j < 12; j += 1) {
      const p = { x: crop.x + crop.w * i / 12, y: crop.y + crop.h * j / 12 };
      if (!pointInPolygon(p, polygon)) continue;
      // a tag is wider than it is tall, so what is beside it counts as nearer than what is above it
      const near = [...taken, center].reduce((min, o) => Math.min(min, Math.hypot((o.x - p.x) / 2, o.y - p.y)), 60);
      const score = near - Math.hypot(p.x - center.x, p.y - center.y) / 50;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    taken.push(best);
    return [{ tag, ...best }];
  });
}

/** How a room's name is lettered on the phone page's plan: whole, or in two lines when the room is narrow, smaller when it is tight. */
export function planRoomLabel(plan: HousePlanView, room: { id: string; label: string }): { x: number; y: number; lines: string[]; size: number } {
  const { center, crop } = plan.rooms[room.id]!;
  const words = room.label.split(' ');
  const ways = words.length > 1 ? [[room.label], [words[0]!, words.slice(1).join(' ')]] : [[room.label]];
  const fits = (lines: string[], size: number) => Math.max(...lines.map((line) => line.length)) * size * .56 <= crop.w - 8 && lines.length * size * 1.1 <= crop.h - 6;
  for (const size of [32, 27, 22]) for (const lines of ways) if (fits(lines, size)) return { ...center, lines, size };
  return { ...center, lines: ways.at(-1)!, size: 18 };
}
