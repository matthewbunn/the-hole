/**
 * The coming hours as a strip a finger moves along (docs/LIVE-HOUSE.md): the
 * line of the temperature with the night behind it, the chances of rain under
 * it and the hours below, and a knob on the moment the page shows. The numbers
 * are hours-curve.ts's; this only draws them and tells which moment is meant.
 *
 * Everything on it is drawn and one element takes the finger: a slider, so it
 * is one stop for a keyboard and says the moment in words. On the wall a touch
 * means its moment at once. On a page that scrolls the first move decides: a
 * finger going up or down scrolls the page, one going sideways moves the knob.
 * With no `onPick` it is a picture, as on the resting screen.
 */
import { Fragment, memo, useId, useMemo, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { houseTimeZone } from '../home/header.ts';
import { degrees } from '../weather/sky.ts';
import { hoursCurve, momentAt, placeOf, type CurveBox, type HoursCurve } from './hours-curve.ts';
import { SkyMark } from './marks.tsx';
import { condWord, timeWords, warmth, whenWords, type OutsideNews, type OutsidePick } from './outside.ts';
import './scene.css';

/** The strip's measures on one screen, in its own px. */
export type StripLook = {
  box: CurveBox;
  height: number;
  /** The top of the skies over the line, and of the hours under the floor. */
  markY: number;
  wordY: number;
  /** How far a temperature stands over the line, and a chance of rain over its bar. */
  gap: number;
  say: number;
  /** The first part of its class names: the wall's stylesheet, or the phone's and the computer's. */
  prefix: 'wall-outside' | 'outside';
};

const HOUR = 3_600_000;
/** A finger that has gone this far sideways on a page that scrolls means the strip, in px. */
const SIDEWAYS = 6;

/** Everything on the strip but the knob; it is not drawn again while a finger moves. */
const Drawing = memo(function Drawing({ curve, look, unit, isNight }: { curve: HoursCurve; look: StripLook; unit: string | null; isNight: (at: number) => boolean }) {
  const id = useId();
  const { box, night, area, bars, line, sun, ticks, high, low } = curve;
  const tall = box.floor - box.top;
  return (
    <>
      <svg className="wall-outside-curve" viewBox={`0 0 ${box.width} ${look.height}`} aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={`${id}-warm`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={box.top} y2={box.bottom}>
            {[0, 0.25, 0.5, 0.75, 1].map((down) => <stop key={down} offset={down} stopColor={warmth(high - down * (high - low), unit)} />)}
          </linearGradient>
          <linearGradient id={`${id}-fade`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="white" /><stop offset="1" stopColor="black" /></linearGradient>
          <mask id={`${id}-down`}><rect x="0" y={box.top - 6} width={box.width} height={tall + 6} fill={`url(#${id}-fade)`} /></mask>
        </defs>
        {night.map((part) => <rect key={part.x} data-part="night" x={part.x} y={box.top - look.gap - 2} width={part.width} height={tall + look.gap + 2} rx="8" />)}
        <g mask={`url(#${id}-down)`}><path data-part="area" d={area} fill={`url(#${id}-warm)`} /></g>
        {bars.map((bar) => <rect key={bar.x} data-part="rain" x={bar.x} y={bar.y} width={bar.width} height={bar.height} rx="3" />)}
        <path data-part="floor" d={`M${box.inset} ${box.floor}H${box.width - box.inset}`} />
        <path data-part="line" d={line} stroke={`url(#${id}-warm)`} />
        {sun.map(({ t, x, type }) => {
          const up = type === 'rise';
          return <path key={t} data-part="sun" d={`M${x - 9} ${box.floor - 3}a9 9 0 0 1 18 0M${x - 5} ${box.floor - (up ? 18 : 22)}l5 ${up ? -5 : 5}l5 ${up ? 5 : -5}`} />;
        })}
      </svg>
      {ticks.map(({ at, x, y, cond, temp, now, time }) => {
        const first = now ? '' : undefined;
        const left = now ? 14 : x;
        return (
          <Fragment key={at}>
            {now ? null : <i style={{ left, top: look.markY }}><SkyMark cond={cond} night={isNight(at)} /></i>}
            <b data-first={first} style={{ left, top: y - look.gap - (now ? 6 : 0) }}>{degrees(temp)}</b>
            {time ? <span data-now={first} data-first={first} style={{ left, top: look.wordY }}>{now ? 'Now' : timeWords(at)}</span> : null}
          </Fragment>
        );
      })}
      {sun.map(({ t, x }) => <span key={t} data-sun="" style={{ left: x, top: look.wordY }}>{timeWords(t)}</span>)}
      {bars.map((bar) => (bar.say ? <em key={bar.x} style={{ left: bar.x + bar.width / 2, top: bar.y - look.say }}>{bar.wet}%</em> : null))}
    </>
  );
});

export type HoursStripProps = {
  news: OutsideNews;
  now: Date;
  unit: string | null;
  look: StripLook;
  pick: OutsidePick;
  onPick?: (pick: OutsidePick) => void;
  /** The page under it scrolls. */
  scrolls?: boolean;
  /** What stands in its place when the source has no hours to draw. */
  none?: ReactNode;
};

export function HoursStrip({ news, now, unit, look, pick, onPick, scrolls = false, none = null }: HoursStripProps) {
  const { hours, sun, shown, isNight } = news;
  const zone = houseTimeZone();
  const curve = useMemo(() => hoursCurve(hours, look.box, sun, zone), [hours, look.box, sun, zone]);
  const finger = useRef<{ id: number; x: number; along: boolean } | null>(null);
  if (!curve) return none;

  const at = pick?.kind === 'hour' ? Math.min(curve.to, Math.max(curve.from, pick.at)) : curve.from;
  const hand = placeOf(curve, at);
  const drawn = (
    <>
      <Drawing curve={curve} look={look} unit={unit} isNight={isNight} />
      <svg className="wall-outside-curve" viewBox={`0 0 ${look.box.width} ${look.height}`} aria-hidden="true" focusable="false">
        {at > curve.from ? <path data-part="hand" d={`M${hand.x} ${look.box.top - look.gap}V${look.box.floor}`} /> : null}
        <circle data-part="knob" cx={hand.x} cy={hand.y} r="12" />
      </svg>
    </>
  );
  const size = { width: look.box.width, height: look.height };
  if (!onPick) return <div className={`${look.prefix}-hours`} role="img" aria-label="The next 24 hours" style={size}>{drawn}</div>;

  const to = (moment: number) => { if (moment !== at) onPick(moment > curve.from ? { kind: 'hour', at: moment } : null); };
  /** The moment under a finger, however the page is scaled. */
  const under = (event: PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return momentAt(curve, (event.clientX - rect.left) * (look.box.width / rect.width));
  };
  const down = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || finger.current) return;
    const along = !scrolls || event.pointerType === 'mouse';
    finger.current = { id: event.pointerId, x: event.clientX, along };
    event.currentTarget.setPointerCapture(event.pointerId);
    if (along) to(under(event));
  };
  const move = (event: PointerEvent<HTMLElement>) => {
    const held = finger.current;
    if (held?.id !== event.pointerId) return;
    held.along ||= Math.abs(event.clientX - held.x) >= SIDEWAYS;
    if (held.along) to(under(event));
  };
  const up = (event: PointerEvent<HTMLElement>) => {
    if (finger.current?.id !== event.pointerId) return;
    finger.current = null;
    to(under(event));
  };
  // The page took the finger to scroll, or the finger was lost: nothing more is meant by it.
  const gone = (event: PointerEvent<HTMLElement>) => { if (finger.current?.id === event.pointerId) finger.current = null; };
  const key = (event: KeyboardEvent<HTMLElement>) => {
    const moment = event.key === 'Home' ? curve.from
      : event.key === 'End' ? curve.to
      : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? Math.floor(at / HOUR + 1) * HOUR
      : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? Math.ceil(at / HOUR - 1) * HOUR
      : null;
    if (moment === null) return;
    event.preventDefault();
    to(Math.min(curve.to, Math.max(curve.from, moment)));
  };
  const ahead = shown.kind === 'hour' || shown.kind === 'day';
  return (
    <div
      className={`${look.prefix}-hours`}
      role="slider"
      tabIndex={0}
      aria-label="The next 24 hours"
      aria-valuemin={0}
      aria-valuemax={Math.round((curve.to - curve.from) / 60_000)}
      aria-valuenow={Math.round((at - curve.from) / 60_000)}
      aria-valuetext={ahead ? [whenWords(shown, now), condWord(shown.cond), degrees(shown.temp)].filter(Boolean).join(', ') : 'Now'}
      style={size}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={gone}
      onLostPointerCapture={gone}
      onKeyDown={key}
    >
      {drawn}
    </div>
  );
}
