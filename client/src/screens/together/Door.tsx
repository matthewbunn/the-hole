/**
 * Home's way in, only for the two people Together is set up for (`widgets.map.together`): what waits behind the
 * door, in one line. Home draws nothing here for anyone else, and the server refuses them the page itself.
 */
import { api } from '../../api.ts';
import { Icon } from '../../icons.tsx';
import { useLive } from './live.ts';
import { waiting } from './words.ts';

const EVERY_MS = 60_000;

export function TogetherDoor({ go }: { go: (href: string) => void }) {
  const live = useLive('door', api.together, EVERY_MS);
  if (live.trouble === 'gone') return null;
  return (
    <section className="home-section" aria-labelledby="home-together">
      <div className="home-sec"><h2 id="home-together">Just the two of you</h2></div>
      <div className="home-sheet home-rows">
        <button className="home-row" type="button" data-href="/together" onClick={() => go('/together')}>
          <span className="home-ic"><Icon name="heart" /></span>
          <span className="home-txt">
            <span className="home-t">Together</span>
            <span className="home-m">{live.data ? waiting(live.data) : 'Notes, dates and the house'}</span>
          </span>
          <span className="home-end"><Icon name="chev" className="i home-chev" /></span>
        </button>
      </div>
    </section>
  );
}
