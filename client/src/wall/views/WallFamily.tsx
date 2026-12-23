/**
 * FAMILY (ISC-21, ISC-29, ISC-32): the tasks board for everyone at home, each
 * list ticked behind its own PIN. A second page, Together, is there only while
 * its two adults let the wall read it. One page at a time, so neither scrolls (ISC-2).
 */
import { useEffect, useState } from 'react';
import { TasksWall } from '../../screens/TasksWall.tsx';
import type { WallPanel } from '../contract.ts';
import { WallTogether } from './WallTogether.tsx';
import { WallViewBar, type WallPage } from './WallViewBar.tsx';

export const FAMILY_PAGES: readonly WallPage[] = [
  { id: 'tasks', label: 'Tasks' },
];
/** The two adults' own page, only while they let the wall read it. */
const TOGETHER_PAGE: WallPage = { id: 'together', label: 'Together' };
/** The pages offered now and the one shown: a page that went away falls back to the tasks. */
export function familyPages(page: string, together: boolean): { pages: readonly WallPage[]; shown: string } {
  const pages = together ? [...FAMILY_PAGES, TOGETHER_PAGE] : FAMILY_PAGES;
  return { pages, shown: pages.some((one) => one.id === page) ? page : 'tasks' };
}

export function WallFamily({
  panel,
  panelAsked = 0,
  reload,
  onHome,
  focusPerson,
}: {
  panel: WallPanel;
  /** When the read that brought `panel` was asked (answer-order.ts); the tasks board shows its snapshot only when it is the newer. */
  panelAsked?: number;
  reload: () => Promise<void>;
  onHome: () => void;
  focusPerson: string | null;
}) {
  const blocks = panel.blocks;
  const [page, setPage] = useState('tasks');
  // A ring tap lands on a PIN, which lives on the tasks page.
  useEffect(() => { if (focusPerson) setPage('tasks'); }, [focusPerson]);
  const { pages, shown } = familyPages(page, blocks.map?.together === true);
  return (
    <div className="wall-family">
      <WallViewBar door="family" onHome={onHome} pages={pages} page={shown} onPage={setPage} />
      <div className="wall-view-body wall-family-tasks" hidden={shown !== 'tasks'}>
        {blocks.tasks ? (
          <TasksWall
            initial={blocks.tasks}
            hosted
            initialAsked={panelAsked}
            focusPerson={focusPerson}
            onTicked={() => { void reload(); }}
          />
        ) : <p className="wall-pane-empty">No task lists are on the wall today.</p>}
      </div>
      {shown === 'together' ? <div className="wall-view-body"><WallTogether /></div> : null}
    </div>
  );
}
