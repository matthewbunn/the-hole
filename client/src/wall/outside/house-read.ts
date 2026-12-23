/**
 * Which house the picture shows, read once and kept while the page is open
 * (docs/LIVE-HOUSE.md): the household's own where the server says there is one
 * for this viewer, else the made-up one that ships with the client. The version
 * in a picture's address changes when the pictures do, so the browser may keep
 * them for good.
 */
import { useEffect, useState } from 'react';
import { call } from '../../api.ts';
import { placed } from '../../base.ts';
import { houseAt, SAMPLE_HOUSE, type House } from './house.ts';

/** Where a screen reads the house: the wall's own login-free routes, or a signed-in person's. */
export type OutsideDoor = 'wall' | 'portal';
const DOORS: Readonly<Record<OutsideDoor, string>> = { wall: '/api/panel/m/map/house/', portal: '/api/m/map/house/' };

/** A list of pictures that would not load is asked for again after this long. */
const RETRY_MS = 60_000;

const held = new Map<string, House>();

async function readHouse(door: OutsideDoor, version: string | null): Promise<House> {
  if (version === null) {
    const answer = await fetch(placed(`${SAMPLE_HOUSE}house.json`), { credentials: 'same-origin' });
    if (!answer.ok) throw new Error('the made-up house would not load');
    return houseAt(await answer.json() as House, (file) => `${SAMPLE_HOUSE}${file}`);
  }
  const at = (file: string) => `${DOORS[door]}${file}?v=${encodeURIComponent(version)}`;
  return houseAt(await call<House>(at('house.json')), at);
}

/** The house to draw: undefined while it is on its way, null while it cannot be had (it is asked for again). */
export function useHouse(door: OutsideDoor, version: string | null): House | null | undefined {
  const key = version === null ? '' : `${door} ${version}`;
  const [read, setRead] = useState<{ key: string; house: House | null } | null>(null);
  const house = held.get(key) ?? (read?.key === key ? read.house : undefined);
  const here = Boolean(held.get(key));
  useEffect(() => {
    if (here) return undefined;
    let live = true;
    let timer: number | undefined;
    const ask = async () => {
      try {
        const got = await readHouse(door, version);
        held.set(key, got);
        if (live) setRead({ key, house: got });
      } catch {
        if (!live) return;
        setRead({ key, house: null });
        timer = window.setTimeout(() => void ask(), RETRY_MS);
      }
    };
    void ask();
    return () => { live = false; window.clearTimeout(timer); };
  }, [door, version, key, here]);
  return house;
}
