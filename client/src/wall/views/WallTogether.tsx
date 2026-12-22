/**
 * TOGETHER on the kitchen wall: FAMILY's third page, there only while its two adults let the wall read it
 * (`blocks.map.together`). The same overview and pages as on their phones, in the wall's sizes and to look at only:
 * the wall cannot know whose finger it is, so it counts letters without opening them and changes nothing
 * (docs/together/README.md). The server keeps what is private out of these answers; this file only draws them.
 *
 * It is mounted only while shown, so nothing is read behind another page, and the wall's own idle return closes it.
 */
import { useState } from 'react';
import { api, type TogetherOverview, type TogetherSection } from '../../api.ts';
import { useLive, type Live } from '../../screens/together/live.ts';
import { Overview } from '../../screens/together/Overview.tsx';
import { drawPage, EVERY_MS, Trouble } from '../../screens/together/Together.tsx';
import { SECTION_TITLE } from '../../screens/together/words.ts';

const nothing = () => {};
const never = async () => false;

export function WallTogether() {
  const [section, setSection] = useState<TogetherSection | null>(null);
  const overview = useLive('overview', api.panelTogether, EVERY_MS.overview);
  const view = overview.data;
  return (
    <div className="tg tg-wall">
      {overview.trouble === 'gone' ? <p className="tg-wait">Together is not on the wall any more.</p>
        : section ? <WallSection key={section} name={section} overview={overview} open={setSection} onBack={() => setSection(null)} />
        : (
          <>
            {view ? <Overview view={view} wall open={setSection} /> : overview.trouble ? null : <p className="tg-wait">Opening Together</p>}
            <Trouble live={overview} />
          </>
        )}
    </div>
  );
}

function WallSection<N extends TogetherSection>({ name, overview, open, onBack }: {
  name: N;
  overview: Live<TogetherOverview>;
  open: (section: TogetherSection) => void;
  onBack: () => void;
}) {
  const live = useLive(name, (signal) => api.panelTogetherSection(name, signal), EVERY_MS[name]);
  const view = overview.data;
  return (
    <>
      <header className="tg-top">
        <button type="button" className="tg-btn" onClick={onBack}>Back to Together</button>
        <h2>{SECTION_TITLE[name]}</h2>
        <Trouble live={live} />
      </header>
      {live.data && view ? drawPage(name, { data: live.data, wall: true, people: view.people, me: null, busy: false, act: never, open, say: nothing })
        : live.trouble === 'gone' ? <p className="tg-wait">This page is not on the wall any more.</p>
        : live.trouble || overview.trouble ? null : <p className="tg-wait">One moment</p>}
    </>
  );
}
