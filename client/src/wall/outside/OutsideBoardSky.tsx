import { WALL_H, WALL_W } from '../contract.ts';
import { useFrontReducedMotion } from '../front/LeadPhoto.tsx';
import { useWallOutside, type WallOutside } from './context.ts';
import { OutsideScene } from './OutsideScene.tsx';
import { skyFor, unheard } from './outside.ts';
import { useOutsideNews } from './use-news.ts';
import './outside.css';

/**
 * The sky behind the home board (docs/LIVE-HOUSE.md): the weather there is
 * now, under dark glass, so the header's words read over every sky. No house in
 * it: the cards would cover it. The shell keeps it made while a door, a photo
 * or the resting screen is up (`away`), so coming home never starts a new
 * picture, and it draws nothing until then.
 */
export function OutsideBoardSky({ away }: { away: boolean }) {
  const { told, now, lost } = useWallOutside();
  return told?.outside.board ? <Sky told={told} now={now} lost={lost !== null} away={away} /> : null;
}

function Sky({ told, now, lost, away }: { told: NonNullable<WallOutside['told']>; now: Date; lost: boolean; away: boolean }) {
  const { weather, outside } = told;
  const calm = useFrontReducedMotion();
  const news = useOutsideNews(told, now);
  return (
    <>
      <OutsideScene width={WALL_W} height={WALL_H} house={null} sky={skyFor(news, lost ? unheard(outside) : outside, weather?.now?.unit ?? null)} snow={outside.snow} lit={[]}
        motion={outside.motion && !calm} quality={outside.quality} away={away} />
      {away ? null : <div className="wall-scene-veil" />}
    </>
  );
}
