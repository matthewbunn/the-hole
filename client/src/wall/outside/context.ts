/**
 * What the wall's own places share of Outside (docs/LIVE-HOUSE.md): the page
 * behind THE HOUSE, the sky behind the home board, the resting screen and the
 * weather in the header. The shell (WallPage.tsx) fills it from the panel it
 * already reads; outside the wall, and while Outside is off, nothing is told.
 */
import { createContext, useContext } from 'react';
import type { MapOutside, MapWeather } from '../../api.ts';

export type WallHousePage = 'map' | 'outside';

export type WallOutside = {
  /** The newest the panel said, and when it was asked on the page's count of answers (answer-order.ts); null while every place is off. */
  told: { weather: MapWeather | null; outside: MapOutside; asked: number } | null;
  /** The wall's clock, as its header shows it. */
  now: Date;
  /** The header's words when the wall has lost the house, else null. */
  lost: string | null;
  /** Which of its two pages THE HOUSE shows. */
  page: WallHousePage;
  /** Open THE HOUSE on this page. */
  open: (page: WallHousePage) => void;
  /** The resting screen or the newspaper is up over the home board, or gone again. */
  cover: (up: boolean) => void;
};

const OFF: WallOutside = { told: null, now: new Date(0), lost: null, page: 'map', open: () => {}, cover: () => {} };

export const WallOutsideContext = createContext<WallOutside>(OFF);
export const useWallOutside = (): WallOutside => useContext(WallOutsideContext);
