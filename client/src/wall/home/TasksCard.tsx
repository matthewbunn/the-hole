import type { CSSProperties } from 'react';
import type { CalendarCountdown, TasksBoard } from '../../api.ts';
import { taskRings, tasksPartLine } from './tasks.ts';
import type { WallPlaceId } from './places.ts';
import { PersonMark } from '../people/PersonMark.tsx';
import { CountdownLine } from '../countdowns/CountdownLine.tsx';

/**
 * TASKS on the home board: one ring per person, filled to how much is done, the
 * count in words, a gold ring and "All done!" when the list is finished (ISC-17,
 * ISC-18). A ring is a button: it opens that list behind its PIN (ISC-21).
 * No hooks here, so the card renders the same on the server and in a test.
 *
 * One place waits on it (places.ts): the nearest countdown in place of the
 * foot's "Tap your name" line (lane D4). Without one the foot keeps its line.
 */
export function TasksCard({ board, onRing, countdowns, now, places = [] }: {
  board: TasksBoard | null | undefined;
  onRing: (id: string) => void;
  /** The calendar block's countdowns, for the countdown place. */
  countdowns?: CalendarCountdown[];
  now?: Date;
  /** The board's places that are on. */
  places?: readonly WallPlaceId[];
}) {
  const rings = board ? taskRings(board) : [];
  const rows = Math.max(1, Math.ceil(rings.length / 3));
  const countdown = places.includes('countdown');
  return (
    <section className="wall-card wall-tasks" data-wall-card="tasks" data-rows={rows} aria-label="Tasks">
      <h2 className="wall-label">Tasks {board ? <em>{tasksPartLine(board)}</em> : null}</h2>
      {/* No board is not an empty board: the wall does not have today's (ISC-178), in FAMILY's words. */}
      {!board ? <p className="wall-tasks-none">No task lists are on the wall today</p> : rings.length === 0 ? <p className="wall-tasks-none">No task lists today</p> : (
        <div className="wall-doers">
          {rings.map((ring) => (
            <button
              key={ring.id}
              type="button"
              className="wall-doer"
              data-wall-ring={ring.id}
              data-done={ring.finished ? 'true' : 'false'}
              aria-label={`${ring.name}: ${ring.total === 0 ? 'nothing today' : ring.finished ? 'all done' : `${ring.words} tasks done`}. Open the list with a PIN`}
              onClick={() => onRing(ring.id)}
            >
              <span className="wall-ring" style={{ '--p': ring.finished ? 100 : ring.pct } as CSSProperties}><PersonMark shape="ring" id={ring.id} initial={ring.initial} /></span>
              <b>{ring.name}</b>
              <span className="wall-doer-count">{ring.words}</span>
            </button>
          ))}
        </div>
      )}
      {countdown
        ? <div className="wall-place" data-place="countdown"><CountdownLine countdowns={countdowns} now={now ?? new Date()} /></div>
        : <p className="wall-tasks-foot">Tap your name to tick your tasks</p>}
    </section>
  );
}
