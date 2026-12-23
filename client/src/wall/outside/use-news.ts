import { useMemo } from 'react';
import type { MapOutsideRead } from '../../api.ts';
import { outsideNews, type OutsideNews, type OutsidePick } from './outside.ts';

/**
 * What the screens say for one read of the house. The hours, the days and the
 * sun are worked out once for each read and each tick of the clock; a finger on
 * the strip changes only the moment shown, so nothing else is drawn again.
 */
export function useOutsideNews({ weather, outside }: MapOutsideRead, now: Date, pick: OutsidePick = null): OutsideNews {
  const news = useMemo(() => outsideNews(weather ?? undefined, outside, now), [weather, outside, now]);
  return useMemo(
    () => (pick ? { ...news, shown: outsideNews(weather ?? undefined, outside, now, pick).shown } : news),
    [news, weather, outside, now, pick],
  );
}
