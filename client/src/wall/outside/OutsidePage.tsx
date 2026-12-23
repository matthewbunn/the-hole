/**
 * Outside, THE HOUSE's second page (docs/LIVE-HOUSE.md, the approved mockup):
 * the house in the weather there is now, edge to edge, with what matters about
 * it written on dark glass over the picture.
 *
 * - A finger along the hours, or on a day, turns the sky and the numbers to
 *   that moment. A dashed gold frame says it is a forecast, and the labels step
 *   aside, because they always say how the house is now.
 * - A window or a lamp in the picture is its own switch, and so is its label.
 *   Doors, locks, the car and the meter are only read.
 * - What is not known is said in words: an old reading, no hours, a lamp that
 *   cannot be read, a picture that would not load. The page draws what is left.
 *
 * `OutsidePageView` is a plain function of what the page knows, so a test can
 * draw every state; `OutsidePage` keeps it in step with the house.
 */
import { useEffect, useState } from 'react';
import type { MapOutsideRead } from '../../api.ts';
import { WALL_H, WALL_W } from '../contract.ts';
import { useFrontReducedMotion } from '../front/LeadPhoto.tsx';
import { houseClock } from '../home/header.ts';
import { degrees } from '../weather/sky.ts';
import type { WallOutside } from './context.ts';
import { placeHouse } from './framing.ts';
import type { House } from './house.ts';
import { useHouse } from './house-read.ts';
import { useOutsideLive } from './live.ts';
import { Mark } from './marks.tsx';
import { OutsideForecast } from './OutsideFoot.tsx';
import { OutsidePin, OutsidePins, OutsideSpots } from './OutsidePins.tsx';
import { OutsideScene } from './OutsideScene.tsx';
import {
  condWord, dateWords, lampWord, litWords, NO_NEWS, NO_PICTURE, outsideFacts, outsideLabels, outsideLamps, skyFor, spanWords, timeWords, whenWords,
  type OutsideLabel, type OutsideLamp, type OutsideNews, type OutsidePick,
} from './outside.ts';
import { useOutsideNews } from './use-news.ts';
import './outside.css';

export function OutsidePage({ first, now, onHome, onMap }: { first: NonNullable<WallOutside['told']>; now: Date; onHome: () => void; onMap: () => void }) {
  const { told, off, reason, power } = useOutsideLive('wall', { told: first, asked: first.asked });
  const read = told ?? first;
  const { weather, outside } = read;
  const house = useHouse('wall', outside.house);
  /** False once not one of the house's pictures would load. */
  const [drawn, setDrawn] = useState(true);
  const [pick, setPick] = useState<OutsidePick>(null);
  const [lights, setLights] = useState(false);
  const calm = useFrontReducedMotion();
  const news = useOutsideNews(read, now, pick);
  useEffect(() => { if (off) onMap(); }, [off, onMap]);

  const lit = outsideLamps(outside, house ?? null).flatMap(({ id, state }) => (state === 'on' ? [id] : []));
  return (
    <>
      {house === undefined ? null : (
        <OutsideScene width={WALL_W} height={WALL_H} house={house} sky={skyFor(news, outside, weather?.now?.unit ?? null)} snow={outside.snow} lit={lit}
          motion={outside.motion && !calm} quality={outside.quality} onHouse={setDrawn} />
      )}
      <OutsidePageView read={read} news={news} now={now} house={house} drawn={drawn} calm={calm} pick={pick} lights={lights} reason={reason}
        onPick={setPick} onLights={setLights} onLamp={power} onHome={onHome} onMap={onMap} />
    </>
  );
}

export type OutsidePageViewProps = {
  read: MapOutsideRead;
  news: OutsideNews;
  now: Date;
  /** The house on the screen: undefined while it is on its way, null when its list would not load. */
  house: House | null | undefined;
  /** False once not one of its pictures would load. */
  drawn: boolean;
  /** Nothing moves: the device asks for less motion. */
  calm: boolean;
  pick: OutsidePick;
  /** The foot shows the lights instead of the forecast. */
  lights: boolean;
  /** Why the house did not switch a light, in its own words. */
  reason: string | null;
  onPick: (pick: OutsidePick) => void;
  onLights: (on: boolean) => void;
  onLamp: (lamp: OutsideLamp) => void;
  onHome: () => void;
  onMap: () => void;
};

export function OutsidePageView({ read, news, now, house, drawn, calm, pick, lights, reason, onPick, onLights, onLamp, onHome, onMap }: OutsidePageViewProps) {
  const { weather, outside } = read;
  const unit = weather?.now?.unit ?? null;
  const placing = house && drawn ? placeHouse(house, WALL_W, WALL_H) : null;
  const lamps = outsideLamps(outside, house ?? null);
  const labels = outsideLabels(outside, house ?? null);
  const ahead = news.shown.kind === 'hour' || news.shown.kind === 'day';
  const clock = houseClock(now);
  const nothing = news.shown.kind === 'none' && !news.days.length && !news.hours.length;
  return (
    <div className="wall-outside" data-ahead={ahead ? '' : undefined}>
      <div className="wall-outside-shade" />
      {placing ? <><OutsideSpots lamps={lamps} placing={placing} name="wall-outside-spot" touch={TOUCH} onLamp={onLamp} /><OutsidePins labels={labels} placing={placing} look={PIN} calm={calm} onLamp={onLamp} /></> : null}
      <header className="wall-outside-bar">
        <button type="button" data-wall-home="" aria-label="Home: back to the board" onClick={onHome}><Mark name="home" /><span>HOME</span></button>
        <h1>THE HOUSE</h1>
        <nav aria-label="THE HOUSE pages">
          <button type="button" aria-pressed="false" data-wall-page="map" onClick={onMap}><span>MAP</span></button>
          <button type="button" aria-pressed="true" data-wall-page="outside"><Mark name="house" /><span>OUTSIDE</span></button>
        </nav>
        <p className="wall-outside-when"><span>{dateWords(now.getTime())}</span><b>{clock.time}<small>{clock.half}</small></b></p>
      </header>
      <NowColumn news={news} read={read} now={now} onNow={() => onPick(null)} />
      {placing || house === undefined ? null : <Listed labels={labels} onLamp={onLamp} />}
      {reason ? <p className="wall-outside-reason" role="alert"><Mark name="unknown" /><span>{reason}</span></p> : null}
      {lamps.length ? (
        <button type="button" className="wall-outside-swap" onClick={() => onLights(!lights)}>
          {lights ? <><Mark name="curve" />Forecast</> : <><Mark name="on" />Lights <em>{litWords(lamps)}</em></>}
        </button>
      ) : null}
      {lights && lamps.length ? (
        <section className="wall-outside-foot" aria-label="Lights">
          <div className="wall-outside-lights" style={{ gridTemplateColumns: `repeat(${Math.max(5, Math.ceil(lamps.length / 2))}, 1fr)` }}>
            {lamps.map((lamp) => (
              <button key={lamp.id} type="button" className="wall-outside-light" data-state={lamp.state} aria-pressed={lamp.state === 'on'} disabled={lamp.state === 'unknown'} onClick={() => onLamp(lamp)}>
                <Mark name={lamp.state} /><span>{lamp.name}<em>{lampWord(lamp.state)}</em></span>
              </button>
            ))}
          </div>
        </section>
      ) : nothing ? null : (
        <section className="wall-outside-foot" aria-label="Forecast"><OutsideForecast news={news} now={now} unit={unit} pick={pick} onPick={onPick} /></section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- now, or the moment picked

function NowColumn({ news, read: { weather, outside }, now, onNow }: { news: OutsideNews; read: MapOutsideRead; now: Date; onNow: () => void }) {
  const { shown } = news;
  const note = (words: string) => <p className="wall-outside-note"><Mark name="clock" /><span>{words}</span></p>;
  if (shown.kind === 'none') {
    const { word, why } = NO_NEWS[shown.why];
    return (
      <section className="wall-outside-now" data-kind="none">
        <div className="wall-outside-head"><h2>Now</h2></div>
        <p className="wall-outside-word">{word}</p>
        {note(why)}
      </section>
    );
  }
  if (shown.kind === 'old') {
    return (
      <section className="wall-outside-now" data-kind="old">
        <div className="wall-outside-head"><h2>Last word</h2><span className="wall-outside-tag">{shown.age}</span></div>
        <b className="wall-outside-big">{shown.temperature}</b>
        <p className="wall-outside-word">{shown.word}</p>
        {note(shown.why === 'offline' ? `${NO_NEWS.offline.word}, so the sky follows the clock. Weather and lights come back on their own.`
          : `No news since ${timeWords(shown.since)}, so the sky follows the clock and shows no rain or snow.`)}
      </section>
    );
  }
  const isNow = shown.kind === 'now';
  const facts = outsideFacts(news, outside, weather?.now?.unit ?? null);
  return (
    <section className="wall-outside-now" data-kind={isNow ? 'now' : 'forecast'}>
      <div className="wall-outside-head">
        <h2>{whenWords(shown, now)}</h2>
        {!isNow ? <span className="wall-outside-tag">Forecast</span> : outside.sample ? <span className="wall-outside-tag">Sample weather</span> : null}
      </div>
      <b className="wall-outside-big">{degrees(shown.temp)}</b>
      <p className="wall-outside-word">{condWord(shown.cond)}</p>
      <p className="wall-outside-span">{spanWords(shown)}</p>
      {facts.length ? <dl className="wall-outside-facts">{facts.map(({ id, name, value }) => <div key={id}><Mark name={id} /><dt>{name}</dt><dd>{value}</dd></div>)}</dl> : null}
      {isNow ? null : <button type="button" className="wall-outside-back" onClick={onNow}><Mark name="back" />Back to now</button>}
    </section>
  );
}

// ---------------------------------------------------------------- what stands on the picture

/** The least a finger needs. */
const TOUCH = 64;
const PIN = { name: 'wall-outside-pin', tall: 72 } as const;

/** With no picture to stand beside, the labels are a list. */
function Listed({ labels, onLamp }: { labels: readonly OutsideLabel[]; onLamp: (lamp: OutsideLamp) => void }) {
  return (
    <div className="wall-outside-listed">
      <p className="wall-outside-note"><Mark name="house" /><span>{NO_PICTURE}</span></p>
      {labels.map((label) => <OutsidePin key={label.id} label={label} name={PIN.name} onLamp={onLamp} />)}
    </div>
  );
}
