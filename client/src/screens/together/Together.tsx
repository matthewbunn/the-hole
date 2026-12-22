/**
 * /together: the private corner for the two adults Together is set up for. The overview is the door, and each of its
 * nine tiles opens a page of its own (/together/notes), so Back always does what a person expects. Everyone else is
 * told plainly that this is not theirs, and nothing of it is kept on the device.
 */
import { createElement, useCallback, useEffect, useRef, useState, type FunctionComponent } from 'react';
import { api, type TogetherOverview, type TogetherSection } from '../../api.ts';
import { back } from '../../navigation.ts';
import { placeNotice } from '../../notice.ts';
import { CareSection } from './CareSection.tsx';
import { DatesSection } from './DatesSection.tsx';
import { GoodnightSection } from './GoodnightSection.tsx';
import { HomeSection } from './HomeSection.tsx';
import { useLive, type Live } from './live.ts';
import { MealsSection } from './MealsSection.tsx';
import { MemoriesSection } from './MemoriesSection.tsx';
import { NotesSection } from './NotesSection.tsx';
import { Overview } from './Overview.tsx';
import type { SectionProps } from './parts.tsx';
import { TonightSection } from './TonightSection.tsx';
import { UtilitySection } from './UtilitySection.tsx';
import { clock, SECTION_TITLE, sectionOf } from './words.ts';
import './together.css';

const PAGES: { readonly [N in TogetherSection]: FunctionComponent<SectionProps<N>> } = {
  home: HomeSection, notes: NotesSection, dates: DatesSection, care: CareSection, tonight: TonightSection,
  meals: MealsSection, memories: MemoriesSection, goodnight: GoodnightSection, utility: UtilitySection,
};
/** One of the nine pages, given what it reads. The portal and the kitchen wall draw the same ones. */
export function drawPage<N extends TogetherSection>(name: N, props: SectionProps<N>) {
  return createElement<SectionProps<N>>(PAGES[name], props);
}

/** How often a page asks again while somebody looks at it: quickly where people and doors move, calmly elsewhere. */
export const EVERY_MS: Readonly<Record<TogetherSection | 'overview', number>> = {
  overview: 30_000, home: 15_000, care: 15_000, goodnight: 15_000, notes: 30_000, tonight: 30_000, utility: 30_000,
  dates: 60_000, meals: 60_000, memories: 60_000,
};
/** How long a page notice stays: long enough to read twice. */
const SAID_MS = 6_000;

/** What went wrong with a change, in the house's own words where it answered with some. */
export function refusal(error: unknown): string {
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 409) return 'This changed on the other phone. Here is the latest, so check it and try again.';
  if (typeof status === 'number' && status < 500 && error instanceof Error && error.message) return error.message;
  return 'The house did not answer, so this may not be saved. Check the page before you try again.';
}

function useNotice(): [string | null, (message: string | null) => void] {
  const [said, setSaid] = useState<{ words: string } | null>(null);
  useEffect(() => {
    if (!said) return;
    const timer = window.setTimeout(() => setSaid(null), SAID_MS);
    return () => window.clearTimeout(timer);
  }, [said]);
  return [said?.words ?? null, useCallback((message) => setSaid(message ? { words: message } : null), [])];
}

export function Together({ path, house, go }: { path: string; house: string; go: (to: string) => void }) {
  const section = sectionOf(path);
  const overview = useLive('overview', api.together, EVERY_MS.overview);
  const [notice, say] = useNotice();
  const open = (next: TogetherSection) => go(`/together/${next}`);
  return (
    <div className="tg">
      {overview.trouble === 'gone' ? <NotYours go={go} />
        : section ? <Section key={section} name={section} overview={overview} open={open} say={say} leave={() => back('/together', go)} />
        : <Front overview={overview} house={house} open={open} say={say} />}
      {notice ? <p ref={(element) => placeNotice(element)} className="page-notice" role="status">{notice}</p> : null}
    </div>
  );
}

function NotYours({ go }: { go: (to: string) => void }) {
  return (
    <section className="tg-card tg-letter-wall">
      <h1>Together is for two</h1>
      <p>This corner opens for the two people it was set up for, each on their own account.</p>
      <button type="button" className="tg-btn is-main" onClick={() => go('/')}>Back to the house</button>
    </section>
  );
}

/** The last read did not arrive: say how old the page is, and let the reader ask again. */
export function Trouble({ live }: { live: Pick<Live<unknown>, 'at' | 'trouble' | 'refresh'> }) {
  if (live.trouble !== 'lost') return null;
  return (
    <p className="tg-lost" role="status">
      {live.at === null ? 'The house is not answering.' : `The house is not answering. This is from ${clock(live.at)}.`}
      {' '}<button type="button" onClick={() => { void live.refresh(); }}>Try again</button>
    </p>
  );
}

function Front({ overview, house, open, say }: { overview: Live<TogetherOverview>; house: string; open: (section: TogetherSection) => void; say: (message: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const view = overview.data;
  async function heart() {
    const partner = view?.people.find((person) => person.username !== view.me);
    if (busy || !partner) return;
    setBusy(true);
    try {
      await api.togetherAct('notes', 'heart');
      say(`A heart is on its way to ${partner.name}.`);
    } catch (error) {
      say(refusal(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Trouble live={overview} />
      {view ? <Overview view={view} wall={false} house={house} open={open} heart={() => { void heart(); }} busy={busy} />
        : overview.trouble ? null : <p className="tg-wait">Opening Together</p>}
    </>
  );
}

function Section<N extends TogetherSection>({ name, overview, open, say, leave }: {
  name: N;
  overview: Live<TogetherOverview>;
  open: (section: TogetherSection) => void;
  say: (message: string | null) => void;
  leave: () => void;
}) {
  const live = useLive(name, (signal) => api.togetherSection(name, signal), EVERY_MS[name]);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const view = overview.data;

  async function act(action: string, fields?: Record<string, unknown>): Promise<boolean> {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    say(null);
    try {
      live.take(await api.togetherAct(name, action, fields));
      void overview.refresh();
      return true;
    } catch (error) {
      say(refusal(error));
      await live.refresh();
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <header className="tg-top">
        <button type="button" className="back" onClick={leave}>Back to Together</button>
        <h1>{SECTION_TITLE[name]}</h1>
      </header>
      <Trouble live={live} />
      {live.data && view ? drawPage(name, { data: live.data, wall: false, people: view.people, me: view.me, busy, act, open, say })
        : live.trouble === 'gone' ? <p className="tg-wait">This page is not here any more.</p>
        : live.trouble || overview.trouble ? null : <p className="tg-wait">One moment</p>}
    </>
  );
}
