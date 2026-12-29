/**
 * The house's place in the portal: the Family Map, and Outside behind it
 * (docs/LIVE-HOUSE.md). Two tabs stand at one spot over both pages, so nothing
 * moves under a finger that goes from one to the other. While Outside is
 * switched off there are no tabs and this is the Map alone.
 *
 * The open page stands in the address, so a link and a reload come back to it.
 * Changing pages adds nothing to the history: Back leaves the house.
 */
import { useState } from 'react';
import { replaceAddress } from '../navigation.ts';
import { Map } from './Map.tsx';
import { Outside } from './Outside.tsx';
import './map-builder/map-builder.css';

export type HousePage = 'map' | 'outside';
const PAGES = [['map', 'Map'], ['outside', 'Outside']] as const;

const inAddress = (): HousePage => (new URLSearchParams(window.location.search).get('view') === 'outside' ? 'outside' : 'map');

/** `onBuild` opens the map builder; only a Keeper has it. */
export function MapDoor({ onBuild }: { onBuild?: () => void } = {}) {
  const [page, setPage] = useState(inAddress);
  /** Outside is switched on: the Map's own read of the house says so, and so does an open Outside. */
  const [both, setBoth] = useState(page === 'outside');
  const show = (next: HousePage) => {
    if (next === page) return;
    setPage(next);
    replaceAddress(next === 'outside' ? '/map?view=outside' : '/map');
    window.scrollTo(0, 0);
  };
  return (
    <>
      {both ? <HouseTabs page={page} onPage={show} /> : null}
      {onBuild && page === 'map' ? <button type="button" className="map-build" onClick={onBuild}>Edit map</button> : null}
      {page === 'outside' ? <Outside onOff={() => { setBoth(false); show('map'); }} /> : <Map onOutside={setBoth} />}
    </>
  );
}

export function HouseTabs({ page, onPage }: { page: HousePage; onPage: (page: HousePage) => void }) {
  return (
    <div className="house-tabs" role="group" aria-label="The house" data-page={page}>
      {PAGES.map(([id, name]) => <button key={id} type="button" data-name={name} aria-pressed={id === page} onClick={() => onPage(id)}>{name}</button>)}
    </div>
  );
}
