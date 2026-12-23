import { useEffect, useRef } from 'react';
import { houseOffset } from './outside.ts';
import { OutsidePicture, type PictureAsk } from './picture.ts';
import type { SkyQualityChoice } from './sky-scene.ts';
import './scene.css';

export type OutsideSceneProps = PictureAsk & {
  quality: SkyQualityChoice;
  /** Nobody can see it now: it stays made, takes no room and draws no frames. */
  away?: boolean;
  /** Told when the house is in the picture, and when none of its looks would load. */
  onHouse?: (shown: boolean) => void;
};

/**
 * The living picture on a page (docs/LIVE-HOUSE.md): a box the page places,
 * with the sky, the house and the weather in it (picture.ts). It is light, not
 * interface: it takes no finger and says nothing to a screen reader, and
 * everything it shows is also said in words beside it.
 */
export function OutsideScene({ quality, away = false, onHouse, ...ask }: OutsideSceneProps) {
  const box = useRef<HTMLDivElement>(null);
  const picture = useRef<OutsidePicture | null>(null);
  const told = useRef(onHouse);
  told.current = onHouse;
  useEffect(() => {
    const made = new OutsidePicture(box.current!, { quality, offsetMinutes: houseOffset(Date.now()), onHouse: (shown) => told.current?.(shown) });
    picture.current = made;
    return () => { picture.current = null; made.dispose(); };
  }, [quality]);
  // After every draw of the page: the picture itself knows when nothing in it is new.
  useEffect(() => { picture.current?.show({ ...ask, motion: ask.motion && !away }); });
  return <div ref={box} className="wall-scene" aria-hidden="true" hidden={away} />;
}
