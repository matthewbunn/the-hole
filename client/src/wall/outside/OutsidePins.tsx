/**
 * What stands on the picture of the house (docs/LIVE-HOUSE.md): the labels,
 * each with a dotted line to what it names, the power on its way in, and a
 * switch over every lamp. On the wall and on a computer, wherever the picture
 * has room for them; a phone lists the same words under it. A light's label is
 * a switch too; the others are only read.
 */
import type { CSSProperties } from 'react';
import type { HousePlacing } from './framing.ts';
import { placedLabels, type OutsideLabel, type OutsideLamp } from './outside.ts';
import './scene.css';

/** How a screen draws its labels. */
export type PinLook = {
  /** Their class, in that screen's own stylesheet, and how tall it makes them, in px. */
  name: 'wall-outside-pin' | 'outside-pin';
  tall: number;
  /** Keeps a label's corner inside the picture, where the picture shows only a part of the house's own. */
  keep?: (corner: readonly [number, number]) => readonly [number, number];
};

/** One label's words: its name, what it says and the unit. */
export const labelWords = ({ name, value, unit }: Pick<OutsideLabel, 'name' | 'value' | 'unit'>) => (
  <><span>{name}</span><b>{value}{unit ? <> <small>{unit}</small></> : null}</b></>
);

/** One label: a switch where it names a light, else only words. */
export function OutsidePin({ label, name, style, onLamp }: { label: OutsideLabel; name: string; style?: CSSProperties; onLamp: (lamp: OutsideLamp) => void }) {
  const { lamp, tone } = label;
  if (!lamp) return <div className={name} data-tone={tone} style={style}>{labelWords(label)}</div>;
  return (
    <button type="button" className={name} data-tone={tone} aria-pressed={tone === 'on'} disabled={tone === 'unknown'} style={style} onClick={() => onLamp(lamp)}>
      {labelWords(label)}
    </button>
  );
}

export function OutsidePins({ labels, placing, look, calm, onLamp }: {
  labels: readonly OutsideLabel[];
  placing: HousePlacing;
  look: PinLook;
  /** Nothing moves: the device asks for less motion. */
  calm: boolean;
  onLamp: (lamp: OutsideLamp) => void;
}) {
  const { width, height, put, left, top, scale } = placing;
  const pins = placedLabels(labels).map((label) => {
    const corner = put(label.place.tag);
    return { label, at: put(label.place.at), corner: look.keep ? look.keep(corner) : corner, path: label.place.path };
  });
  const powered = pins.flatMap(({ label, path }) => (path ? [{ id: label.id, path, flows: label.tone === 'flow' }] : []));
  return (
    <>
      <svg className="wall-outside-lines" viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">
        {pins.map(({ label, at: [x, y], corner, path }) => {
          if (path) return null;
          const below = y > corner[1];
          return <g key={label.id}><path d={`M${x} ${below ? corner[1] + look.tall : corner[1]}V${y + (below ? -7 : 7)}`} /><circle cx={x} cy={y} r="6" /></g>;
        })}
        <g transform={`translate(${left} ${top}) scale(${scale})`}>{powered.map(({ id, path }) => <path key={id} d={path} />)}</g>
      </svg>
      {calm ? null : (
        <div className="wall-outside-sparks" style={{ transform: `translate(${left}px, ${top}px) scale(${scale})` }} aria-hidden="true">
          {powered.flatMap(({ id, path, flows }) => (flows ? [0, 1, 2].map((i) => <i key={`${id}${i}`} className="wall-outside-spark" style={{ offsetPath: `path('${path}')`, animationDelay: `${-0.8 * i}s` }} />) : []))}
        </div>
      )}
      {pins.map(({ label, corner }) => <OutsidePin key={label.id} label={label} name={look.name} style={{ left: corner[0], top: corner[1] }} onLamp={onLamp} />)}
    </>
  );
}

/** The lamps in the picture, each its own switch: as big as the light, never smaller than a finger (`touch`, in px). */
export function OutsideSpots({ lamps, placing: { put, scale }, name, touch, onLamp }: {
  lamps: readonly OutsideLamp[];
  placing: HousePlacing;
  name: 'wall-outside-spot' | 'outside-spot';
  touch: number;
  onLamp: (lamp: OutsideLamp) => void;
}) {
  return lamps.map((lamp) => {
    if (!lamp.spot) return null;
    const [x, y, w, h] = lamp.spot;
    const [middle, centre] = put([x + w / 2, y + h / 2]);
    const [width, height] = [Math.max(touch, w * scale), Math.max(touch, h * scale)];
    return (
      <button key={lamp.id} type="button" className={name} aria-label={lamp.name} aria-pressed={lamp.state === 'on'} disabled={lamp.state === 'unknown'}
        style={{ left: middle - width / 2, top: centre - height / 2, width, height }} onClick={() => onLamp(lamp)} />
    );
  });
}
