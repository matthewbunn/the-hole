/**
 * Outside on the phones and the computers (docs/LIVE-HOUSE.md, the approved
 * mockup): the wall's living picture cut to this screen, and the same words on
 * the same dark glass at a hand's distance.
 *
 * - Narrow, it is one column to scroll: the picture, the hours, the doors and
 *   the car, the lights, the week.
 * - Wide, the labels stand on the picture beside what they name, its windows
 *   and lamps are switches, and the week stands beside the hours.
 * - With no picture to stand on, everything the labels say is listed.
 *
 * `OutsideView` is a plain function of what the page knows, so a test can draw
 * every state; `Outside` keeps it in step with the house.
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import type { MapOutsideRead } from '../api.ts';
import { useFrontReducedMotion } from '../wall/front/LeadPhoto.tsx';
import { CLOCK_TICK_MS } from '../wall/home/header.ts';
import { cropHouse, placeHouse, type HousePlacing } from '../wall/outside/framing.ts';
import { HoursStrip, type StripLook } from '../wall/outside/HoursStrip.tsx';
import type { House } from '../wall/outside/house.ts';
import { useHouse } from '../wall/outside/house-read.ts';
import { useOutsideLive } from '../wall/outside/live.ts';
import { Mark, SkyMark } from '../wall/outside/marks.tsx';
import { OutsidePin, OutsidePins, OutsideSpots } from '../wall/outside/OutsidePins.tsx';
import { OutsideScene } from '../wall/outside/OutsideScene.tsx';
import {
  condWord, daySaid, dayWord, lampWord, litWords, NO_FORECAST, NO_HOURS, NO_NEWS, NO_PICTURE, outsideLabels, outsideLamps, skyFor, spanWords, warmth, weekOf, wetDay,
  whenWords, type OutsideLamp, type OutsideNews, type OutsidePick,
} from '../wall/outside/outside.ts';
import { useOutsideNews } from '../wall/outside/use-news.ts';
import { degrees } from '../wall/weather/sky.ts';
import '../outside.css';

export function Outside({ onOff }: { onOff: () => void }) {
  const { told, failed, off, reason, power } = useOutsideLive('portal');
  useEffect(() => { if (off) onOff(); }, [off, onOff]);
  if (!told) {
    return (
      <div className="map-loading" role={failed ? 'alert' : 'status'}>
        {failed ? 'The house is not answering. It is asked again every few seconds.' : 'Loading the house…'}
      </div>
    );
  }
  return <OutsideOpen read={told} reason={reason} onLamp={power} />;
}

function OutsideOpen({ read, reason, onLamp }: { read: MapOutsideRead; reason: string | null; onLamp: (lamp: OutsideLamp) => void }) {
  const { weather, outside } = read;
  const house = useHouse('portal', outside.house);
  /** False once not one of the house's pictures would load. */
  const [drawn, setDrawn] = useState(true);
  const [pick, setPick] = useState<OutsidePick>(null);
  const now = useNow();
  const calm = useFrontReducedMotion();
  const { root, room } = useRoom();
  const { box, inSight } = useInSight();
  const news = useOutsideNews(read, now, pick);

  const view = room && outsideRoom(room);
  const placing = view && house ? placeHouse(house, view.width, view.height, cropHouse(house, view.width, view.height, view.zoom)) : null;
  const lit = outsideLamps(outside, house ?? null).flatMap(({ id, state }) => (state === 'on' ? [id] : []));
  return (
    <OutsideView root={root} box={box} view={view} read={read} news={news} now={now} house={house} placing={drawn ? placing : null} calm={calm} pick={pick} reason={reason} onPick={setPick} onLamp={onLamp}
      picture={view && house !== undefined ? (
        <OutsideScene width={view.width} height={view.height} house={house} crop={placing?.crop} sky={skyFor(news, outside, weather?.now?.unit ?? null)} snow={outside.snow} lit={lit}
          motion={outside.motion && !calm && inSight} quality={outside.quality} onHouse={setDrawn} />
      ) : null} />
  );
}

// ---------------------------------------------------------------- the room there is

/** The page's own width, and the height of the window when it got that width: an address bar that folds away moves nothing. */
export type OutsideRoom = { width: number; tall: number };
export type OutsideRoomView = {
  wide: boolean;
  /** The picture's box, how much of the house it shows (framing.ts), and the glass under it. */
  width: number;
  height: number;
  zoom: number;
  /** The cards' width, and their distance from the page's edges. */
  inner: number;
  edge: number;
};

/** From this width on, the labels have room on the picture and the week beside the hours. */
const WIDE = 920;
/** A page that is not on the screen has no width at all; it is laid out as the narrowest phone. */
const NARROWEST = 280;
const GUTTER = 16;
/** What the hours and the week beside them take under a wide picture, with the space around them. */
const AHEAD = 268;

export function outsideRoom({ width: given, tall }: OutsideRoom): OutsideRoomView {
  const width = Math.max(NARROWEST, given);
  const wide = width >= WIDE;
  const inner = Math.min(width - 2 * GUTTER, 1288);
  const height = wide ? Math.min(width * 0.517, Math.max(440, Math.min(tall * 0.7, tall - AHEAD))) : Math.min(width * 1.18, 560, Math.max(300, tall * 0.62));
  return {
    wide, width, height: Math.round(height),
    // On a large window the picture shows more of its land rather than larger grain.
    zoom: wide ? Math.min(1, Math.max(0.78, width / 1340)) : 0.887,
    inner, edge: (width - inner) / 2,
  };
}

function useRoom(): { root: Ref<HTMLElement>; room: OutsideRoom | null } {
  const [room, setRoom] = useState<OutsideRoom | null>(null);
  const root = useCallback((page: HTMLElement) => {
    const measure = () => {
      const width = page.clientWidth;
      setRoom((known) => (known?.width === width ? known : { width, tall: window.innerHeight }));
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(page);
    return () => sizes.disconnect();
  }, []);
  return { root, room };
}

/** Whether any of the picture can be seen; scrolled away, it stands still and leaves the battery alone. */
function useInSight(): { box: Ref<HTMLDivElement>; inSight: boolean } {
  const [inSight, setInSight] = useState(true);
  const box = useCallback((scene: HTMLDivElement) => {
    const sight = new IntersectionObserver((seen) => setInSight(seen[seen.length - 1]!.isIntersecting));
    sight.observe(scene);
    return () => sight.disconnect();
  }, []);
  return { box, inSight };
}

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = window.setInterval(tick, CLOCK_TICK_MS);
    // A phone that slept wakes with an old clock.
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, []);
  return now;
}

// ---------------------------------------------------------------- the page

export type OutsideViewProps = {
  root?: Ref<HTMLElement>;
  box?: Ref<HTMLDivElement>;
  /** The living picture, or nothing while the house is on its way. */
  picture?: ReactNode;
  /** Null until the page has been measured. */
  view: OutsideRoomView | null;
  read: MapOutsideRead;
  news: OutsideNews;
  now: Date;
  /** The house on the screen: undefined while it is on its way, null when its list would not load. */
  house: House | null | undefined;
  /** Where the house lies in the picture; null while it is not in it. */
  placing: HousePlacing | null;
  calm: boolean;
  pick: OutsidePick;
  /** Why the house did not switch a light, in its own words. */
  reason: string | null;
  onPick: (pick: OutsidePick) => void;
  onLamp: (lamp: OutsideLamp) => void;
};

export function OutsideView({ root, box, picture = null, view, read, news, now, house, placing, calm, pick, reason, onPick, onLamp }: OutsideViewProps) {
  const { weather, outside } = read;
  const unit = weather?.now?.unit ?? null;
  const lamps = outsideLamps(outside, house ?? null);
  const labels = outsideLabels(outside, house ?? null);
  const { shown, days, hours } = news;
  const ahead = shown.kind === 'hour' || shown.kind === 'day';
  const pinned = Boolean(view?.wide && placing);
  const listed = pinned ? [] : labels.filter(({ lamp }) => !lamp);
  const missing = house !== undefined && view !== null && !placing;
  return (
    <section ref={root} className="outside-screen" data-wide={view?.wide || undefined} data-ahead={ahead || undefined} style={view ? { '--edge': `${view.edge}px` } as CSSProperties : undefined}>
      <div ref={box} className="outside-scene" style={{ height: view?.height }}>
        {picture}
        <div className="outside-shade" />
        {pinned && placing ? (
          <>
            <OutsideSpots lamps={lamps} placing={placing} name="outside-spot" touch={TOUCH} onLamp={onLamp} />
            <OutsidePins labels={labels} placing={placing} look={{ ...PIN, keep: onPicture(placing) }} calm={calm} onLamp={onLamp} />
          </>
        ) : null}
        <h1>Outside</h1>
        <NowWords news={news} sample={outside.sample} now={now} />
        {ahead ? <button type="button" className="outside-back" onClick={() => onPick(null)}><Mark name="back" />Back to now</button> : null}
      </div>
      {view ? (
        <div className="outside-cards">
          {!hours.length && !days.length ? (shown.kind === 'none' ? null : <p className="outside-card outside-none"><Mark name="clock" /><span>{NO_FORECAST}</span></p>) : (
            <div className="outside-ahead">
              <Hours view={view} news={news} now={now} unit={unit} pick={pick} onPick={onPick} />
              {view.wide && days.length ? <Week news={news} now={now} unit={unit} long={false} onPick={onPick} /> : null}
            </div>
          )}
          {missing ? <p className="outside-card outside-none"><Mark name="house" /><span>{NO_PICTURE}</span></p> : null}
          {listed.length ? <div className="outside-things">{listed.map((label) => <OutsidePin key={label.id} label={label} name={PIN.name} onLamp={onLamp} />)}</div> : null}
          {lamps.length ? <Lights lamps={lamps} onLamp={onLamp} /> : null}
          {!view.wide && days.length ? <Week news={news} now={now} unit={unit} long onPick={onPick} /> : null}
        </div>
      ) : null}
      {reason ? <p className="outside-reason" role="alert"><Mark name="unknown" /><span>{reason}</span></p> : null}
    </section>
  );
}

/** The least a finger needs, and how a label is drawn here. */
const TOUCH = 44;
const PIN = { name: 'outside-pin', tall: 48 } as const;
/** The words about now lie over the picture's top left corner, this far down and across. */
const WORDS = { right: 320, bottom: 212 };

/** Keeps a label's corner inside the part of the picture shown, and off the words about now. */
const onPicture = ({ width, height }: HousePlacing) => ([x, y]: readonly [number, number]): readonly [number, number] => {
  const left = Math.min(Math.max(x, GUTTER), width - GUTTER - 130);
  const top = Math.min(Math.max(y, left < WORDS.right ? WORDS.bottom : 76), height - PIN.tall - 8);
  return [left, top];
};

/** What it is like now, or at the moment picked. */
function NowWords({ news: { shown }, sample, now }: { news: OutsideNews; sample: boolean; now: Date }) {
  if (shown.kind === 'none') {
    const { word, why } = NO_NEWS[shown.why];
    return <div className="outside-now"><h2>Now</h2><strong>{word}</strong><small>{why}</small></div>;
  }
  if (shown.kind === 'old') {
    return <div className="outside-now"><h2>Last word <em>{shown.age}</em></h2><b>{shown.temperature}</b><strong>{shown.word}</strong><small>The sky follows the clock.</small></div>;
  }
  const tag = shown.kind !== 'now' ? 'Forecast' : sample ? 'Sample weather' : null;
  return (
    <div className="outside-now">
      <h2>{whenWords(shown, now)}{tag ? <> <em>{tag}</em></> : null}</h2>
      <b>{degrees(shown.temp)}</b>
      <strong>{condWord(shown.cond)}</strong>
      <small>{spanWords(shown)}</small>
    </div>
  );
}

// ---------------------------------------------------------------- the cards

const NARROW_HOURS: StripLook = {
  box: { width: 0, top: 66, bottom: 104, floor: 141, rain: 20, inset: 16, apart: 54 },
  height: 172, markY: 9, wordY: 150, gap: 26, say: 15, prefix: 'outside',
};
const WIDE_HOURS: StripLook = {
  box: { width: 0, top: 80, bottom: 146, floor: 194, rain: 28, inset: 20, apart: 56 },
  height: 232, markY: 14, wordY: 206, gap: 28, say: 15, prefix: 'outside',
};

type Ahead = { news: OutsideNews; now: Date; unit: string | null; onPick: (pick: OutsidePick) => void };

function Hours({ view: { wide, inner }, news, now, unit, pick, onPick }: Ahead & { view: OutsideRoomView; pick: OutsidePick }) {
  const beside = wide && news.days.length > 0;
  // The card's own rims are not the strip's.
  const width = (beside ? Math.round(inner * 0.556) : inner) - 3;
  const look = useMemo<StripLook>(() => {
    const base = wide ? WIDE_HOURS : NARROW_HOURS;
    return { ...base, box: { ...base.box, width } };
  }, [wide, width]);
  return (
    <div className="outside-card outside-strip">
      <HoursStrip news={news} now={now} unit={unit} look={look} pick={pick} onPick={onPick} scrolls none={<p className="outside-none"><Mark name="clock" /><span>{NO_HOURS}</span></p>} />
    </div>
  );
}

function Lights({ lamps, onLamp }: { lamps: readonly OutsideLamp[]; onLamp: (lamp: OutsideLamp) => void }) {
  return (
    <section className="outside-card" aria-label="Lights">
      <h2>Lights <small>{litWords(lamps)}</small></h2>
      <div className="outside-lamps">
        {lamps.map((lamp) => (
          <button key={lamp.id} type="button" className="outside-lamp" data-state={lamp.state} aria-pressed={lamp.state === 'on'} disabled={lamp.state === 'unknown'} onClick={() => onLamp(lamp)}>
            <Mark name={lamp.state} /><span>{lamp.name} <small>{lampWord(lamp.state)}</small></span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Seven rows, cold on the left and warm on the right. */
function Week({ news, now, unit, long, onPick }: Ahead & { long: boolean }) {
  const { today, shown, down } = weekOf(news, now);
  return (
    <ol className="outside-card outside-week" aria-label="The week">
      {news.days.map((day) => {
        const wet = wetDay(day);
        return (
          <li key={day.day}>
            <button type="button" aria-pressed={day.day === shown} aria-label={daySaid(day, today)} onClick={() => onPick(day.day === today ? null : { kind: 'day', day: day.day })}>
              <span>{day.day === today ? 'Today' : dayWord(day.day, long ? 'long' : 'short')}</span>
              <i><SkyMark cond={day.condition} /></i>
              <em>{wet === null ? null : `${wet}%`}</em>
              <small>{degrees(day.low)}</small>
              <u>{day.high === null || day.low === null ? null : <s style={{ left: `${100 - down(day.low)}%`, right: `${down(day.high)}%`, backgroundImage: `linear-gradient(90deg, ${warmth(day.low, unit)}, ${warmth(day.high, unit)})` }} />}</u>
              <b>{degrees(day.high)}</b>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
