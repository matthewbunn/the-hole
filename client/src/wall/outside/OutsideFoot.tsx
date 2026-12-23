/**
 * The dark glass at the foot of Outside on the wall (docs/LIVE-HOUSE.md): the
 * coming hours and the seven days. On the page a finger moves along the hours
 * and picks a day; on the resting screen the same glass is only a picture.
 */
import { useMemo } from 'react';
import { degrees } from '../weather/sky.ts';
import { HoursStrip, type StripLook } from './HoursStrip.tsx';
import { Mark, SkyMark } from './marks.tsx';
import { daySaid, dayWord, NO_FORECAST, NO_HOURS, warmth, weekOf, wetDay, type OutsideNews, type OutsidePick } from './outside.ts';

const STRIP: StripLook = {
  box: { width: 0, top: 82, bottom: 127, floor: 173, rain: 25, inset: 30, apart: 64 },
  height: 214, markY: 6, wordY: 183, gap: 33, say: 21, prefix: 'wall-outside',
};
/** The glass between its rims, and what the days take of it: 102 px each and their own edges (outside.css). */
const GLASS = 1869;
const daysTake = (days: number): number => (days ? Math.ceil(days * 102 + 25.5) : 0);

const Nothing = ({ words }: { words: string }) => <p className="wall-outside-none"><Mark name="clock" /><span>{words}</span></p>;

export type OutsideForecastProps = {
  news: OutsideNews;
  now: Date;
  unit: string | null;
  pick?: OutsidePick;
  /** Left out where nothing can be picked. */
  onPick?: (pick: OutsidePick) => void;
};

export function OutsideForecast({ news, now, unit, pick = null, onPick }: OutsideForecastProps) {
  const { hours, days } = news;
  const look = useMemo<StripLook>(() => ({ ...STRIP, box: { ...STRIP.box, width: GLASS - daysTake(days.length) } }), [days.length]);
  if (!hours.length && !days.length) return <Nothing words={NO_FORECAST} />;
  return (
    <>
      <HoursStrip news={news} now={now} unit={unit} look={look} pick={pick} onPick={onPick} none={<Nothing words={NO_HOURS} />} />
      {days.length ? <DayColumns news={news} now={now} unit={unit} onPick={onPick} /> : null}
    </>
  );
}

/** Seven columns, warm at the top and cold at the foot. */
function DayColumns({ news, now, unit, onPick }: Omit<OutsideForecastProps, 'pick'>) {
  const { days, hours } = news;
  const { today, shown, down } = weekOf(news, now);
  const here = hours[0]?.temp ?? null;
  return (
    <ol className="wall-outside-days">
      {days.map((day) => {
        const isToday = day.day === today;
        const on = day.day === shown;
        const wet = wetDay(day);
        const column = (
          <>
            <span>{isToday ? 'Today' : dayWord(day.day)}</span>
            <q><SkyMark cond={day.condition} />{wet === null ? null : <em>{wet}%</em>}</q>
            <b>{degrees(day.high)}</b>
            <u>
              {day.high === null || day.low === null ? null
                : <i style={{ top: `${down(day.high)}%`, bottom: `${100 - down(day.low)}%`, backgroundImage: `linear-gradient(180deg, ${warmth(day.high, unit)}, ${warmth(day.low, unit)})` }} />}
              {isToday && here !== null ? <s style={{ top: `${down(here)}%` }} /> : null}
            </u>
            <small>{degrees(day.low)}</small>
          </>
        );
        return (
          <li key={day.day}>
            {onPick
              ? <button type="button" className="wall-outside-day" aria-pressed={on} aria-label={daySaid(day, today)} onClick={() => onPick(isToday ? null : { kind: 'day', day: day.day })}>{column}</button>
              : <div className="wall-outside-day" role="img" aria-label={daySaid(day, today)} data-on={on || undefined}>{column}</div>}
          </li>
        );
      })}
    </ol>
  );
}
