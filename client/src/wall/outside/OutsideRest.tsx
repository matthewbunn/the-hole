/**
 * Outside as the resting screen (docs/LIVE-HOUSE.md, the approved mockup): what
 * the wall shows in place of the newspaper once the setting is on. The time
 * and the weather, large enough to read from across the room; what about the
 * house asks for a look; a running timer; the coming hours and days; and the
 * house itself in the weather there is.
 *
 * The newspaper's rules say when it comes and when it goes (front/FrontPage.tsx,
 * front/front.ts). Like the newspaper, a touch brings the board back and
 * reaches nothing under it. A touch on the forecast opens Outside, where the
 * page is on.
 *
 * It says only what is so: nothing about the lights or the doors once the wall
 * has lost the house, an old temperature only beside its age, and no forecast
 * at all rather than an empty one.
 */
import { useMemo } from 'react';
import { WALL_H, WALL_W } from '../contract.ts';
import { useFrontReducedMotion } from '../front/LeadPhoto.tsx';
import { useFrontTimersRunning } from '../front/timers-read.ts';
import { houseClock } from '../home/header.ts';
import { degrees } from '../weather/sky.ts';
import { useWallOutside, type WallOutside } from './context.ts';
import type { House } from './house.ts';
import { useHouse } from './house-read.ts';
import { Mark } from './marks.tsx';
import { OutsideForecast } from './OutsideFoot.tsx';
import { labelWords } from './OutsidePins.tsx';
import { OutsideScene } from './OutsideScene.tsx';
import { condWord, dateWords, NO_NEWS, outsideLabels, outsideLamps, skyFor, spanWords, unheard, type OutsideNews } from './outside.ts';
import { useOutsideNews } from './use-news.ts';
import './outside.css';

/** The rows there is room for between the date and the forecast, the timer and the lost house not counted. */
const LOOKS = 3;

export function OutsideRest({ told, leaving }: { told: NonNullable<WallOutside['told']>; leaving: boolean }) {
  const { now, lost, open } = useWallOutside();
  const { weather } = told;
  const outside = useMemo(() => (lost === null ? told.outside : unheard(told.outside)), [told.outside, lost]);
  const read = useMemo(() => ({ weather, outside }), [weather, outside]);
  const house = useHouse('wall', outside.house);
  const calm = useFrontReducedMotion();
  const news = useOutsideNews(read, now);
  const lit = outsideLamps(outside, house ?? null).flatMap(({ id, state }) => (state === 'on' ? [id] : []));
  return (
    <div className="wall-rest" data-front="outside" data-front-leaving={leaving ? 'true' : undefined} role="region" aria-label="Outside">
      {house === undefined ? null : (
        <OutsideScene width={WALL_W} height={WALL_H} house={house} sky={skyFor(news, outside, weather?.now?.unit ?? null)} snow={outside.snow} lit={lit}
          motion={outside.motion && !calm} quality={outside.quality} />
      )}
      <OutsideRestView told={{ ...told, outside }} news={news} now={now} house={house ?? null} lost={lost} onOpen={outside.page ? () => open('outside') : null} />
    </div>
  );
}

export type OutsideRestViewProps = {
  told: NonNullable<WallOutside['told']>;
  news: OutsideNews;
  now: Date;
  house: House | null;
  lost: string | null;
  /** Opens Outside, or null where there is no such page. */
  onOpen: (() => void) | null;
};

/** The words over the picture: a plain function of what the wall knows, so a test can draw every state. */
export function OutsideRestView({ told: { weather, outside }, news, now, house, lost, onOpen }: OutsideRestViewProps) {
  const { shown, days, hours } = news;
  const clock = houseClock(now);
  const looks = outsideLabels(outside, house).filter(({ tone }) => tone === 'look');
  const away = lost ?? (outside.connected ? null : NO_NEWS.offline.word);
  return (
    <>
      <div className="wall-outside-shade" />
      <div className="wall-rest-clock"><b>{clock.time}<small>{clock.half}</small></b><p>{dateWords(now.getTime())}</p></div>
      <div className="wall-rest-look">
        {away ? <p className="wall-rest-away" role="status"><Mark name="unknown" /><span>{away}</span></p> : null}
        <RunningTimer />
        {looks.slice(0, LOOKS).map((label) => <div key={label.id} className="wall-outside-pin" data-tone="look">{labelWords(label)}</div>)}
        {looks.length > LOOKS ? <p className="wall-rest-more">{`and ${looks.length - LOOKS} more`}</p> : null}
      </div>
      {shown.kind === 'none' ? null : (
        <div className="wall-rest-now" data-kind={shown.kind}>
          <b>{shown.kind === 'old' ? shown.temperature : degrees(shown.temp)}</b>
          <div>
            <p>{shown.kind === 'old' ? shown.word : condWord(shown.cond)}</p>
            <p>{shown.kind === 'old' ? shown.age : spanWords(shown)}</p>
          </div>
        </div>
      )}
      {days.length || hours.length ? (
        <section className="wall-outside-foot" aria-label="Forecast"><OutsideForecast news={news} now={now} unit={weather?.now?.unit ?? null} /></section>
      ) : null}
      {onOpen && (days.length || hours.length) ? <button type="button" className="wall-rest-open" data-front-lead="" aria-label="Open Outside" onClick={onOpen} /> : null}
    </>
  );
}

/** The timers' view changes every second while one runs, so it is read in this one small leaf. */
function RunningTimer() {
  const running = useFrontTimersRunning();
  const timer = running[0];
  if (!timer) return null;
  return (
    <div className="wall-outside-pin wall-rest-timer" data-tone="on">
      <span>{timer.label}</span>
      <b>{timer.clock} <small>{running.length > 1 ? `left, and ${running.length - 1} more` : 'left'}</small></b>
    </div>
  );
}
