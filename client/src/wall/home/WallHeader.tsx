import type { HouseBranding, MapWeather } from '../../api.ts';
import { houseClock } from './header.ts';
import { houseShortDate } from '../timers/model.ts';
import { TimerPills } from '../timers/Timers.tsx';
import type { WallPlaceId } from './places.ts';
import { HeaderWeather } from '../weather/HeaderWeather.tsx';
import { HeaderRoomGate, useHeaderRoom } from '../weather/HeaderRoom.tsx';
import { useWallOutside } from '../outside/context.ts';
import { TimerControl } from '../timer-start/TimerControl.tsx';
import { useRef } from 'react';
import { HolidayMotif, decorVisit } from '../holidays/HolidayDecor.tsx';

export type WallHeaderProps = {
  now: Date;
  lost: string | null;
  /** The Map block's weather, for the weather place. */
  weather?: MapWeather;
  /** The board's places that are on. */
  places?: readonly WallPlaceId[];
  /** The house's own name (houseName in data/family.local.json, or BURROW_HOUSE_NAME); THE HEARTH until the house answers. */
  branding?: HouseBranding;
};

/**
 * The home board's header: THE HEARTH, the house's date and a large clock, in
 * the house's own zone (ISC-27). When the Hearth has not answered for five
 * minutes the line under the name says so in words (ISC-92); it clears on the
 * next good read. While timers run, or a finished one's quiet notice stands,
 * they sit between the name and the clock and the date shortens to make room
 * (run ISA F8, ISC-113, ISC-115, ISC-155).
 *
 * Two places wait on it (places.ts, run ISA wall-kit): the
 * Timer control after the timers (lane I) and the weather before the date
 * (lane D3). The weather shares the row with one running timer at most and
 * never with the quiet notice (weather/HeaderRoom.tsx, the rule agreed with the
 * timers' owner): with two or more running, or the notice standing, it steps
 * out and the header is laid out exactly as with no weather, the date beside
 * the clock and the timers' row at its full width. With the weather there and
 * one timer running, the date moves under THE HEARTH, where the family's name
 * sits, so the timer keeps its room (the approved mockup's fullest header).
 * While the line under the name says the house is lost and the timers are in
 * the row, the weather gives its place to the timers too: the lost line holds
 * THE HEARTH's corner, the date is back beside the clock, and with the
 * weather's 340 px gone too the row would be narrower than the quiet notice and
 * the count pill need (ISC-202's measure); the reading the wall holds then is
 * only the last the house sent. While those lanes are off the header is as it
 * was.
 *
 * The timers change every second while one runs. The header reads none of it:
 * the pills are their own leaf, and the two facts the header lays out by come
 * from HeaderRoomGate, so the header draws again only when one of those changes
 * or its own props do.
 */
export function WallHeader(props: WallHeaderProps) {
  return <HeaderRoomGate><WallHeaderRow {...props} /></HeaderRoomGate>;
}

function WallHeaderRow({ now, lost, weather, places = [], branding }: WallHeaderProps) {
  const name = (branding?.houseName || 'The Hearth').toUpperCase();
  const clock = houseClock(now);
  const room = useHeaderRoom();
  // A touch on the weather opens the house in it, while that page is on (docs/LIVE-HOUSE.md).
  const { told, open } = useWallOutside();
  const outside = told?.outside.page ? () => open('outside') : undefined;
  const timers = room.timers;
  const weatherOn = places.includes('weather') && room.weather && !(lost && timers);
  const dateUnder = weatherOn && timers && !lost;
  // A hidden one: tap the house name five times in quick succession for fireworks.
  const taps = useRef<number[]>([]);
  const tapName = () => {
    const at = Date.now();
    taps.current = [...taps.current.filter((t) => at - t < 3_000), at];
    if (taps.current.length >= 5) { taps.current = []; decorVisit('fireworks'); }
  };
  return (
    <header className="wall-header" data-wall-card="header">
      <div className="wall-word" onClick={tapName}>
        {name}
        <HolidayMotif />
        {lost
          ? <small className="wall-lost" role="alert"><span className="wall-lost-mark" aria-hidden="true">!</span>{lost}</small>
          : <small>{dateUnder ? clock.date : 'FAMILY PORTAL'}</small>}
      </div>
      {timers ? <TimerPills /> : null}
      {places.includes('timer') ? <div className="wall-place" data-place="timer"><TimerControl /></div> : null}
      {weatherOn ? <div className="wall-place" data-place="weather"><HeaderWeather weather={weather} now={now} onOpen={outside} /></div> : null}
      <div className="wall-when">
        {dateUnder ? null : <div className="wall-date">{timers ? houseShortDate(now) : clock.date}</div>}
        <div className="wall-clock">{clock.time}<span>{clock.half}</span></div>
      </div>
    </header>
  );
}
