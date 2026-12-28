/**
 * An open list at the kitchen wall (run ISA wall-kit F8: ISC-70, ISC-73,
 * ISC-120; the approved mockup beats-6-tasks). Drawn inside OpenWallList when it is hosted on the wall
 * (`paged`); the phone and /panel/tasks keep the rows they had.
 *
 *   the card, left    the person's ring with every tick a notch, and "6 of 12 done".
 *   the list, right   one part of the day at a time: the current part first, under its word and its
 *                     picture, with the other parts one tap away as word buttons (wallListPages). Each
 *                     task is a row: its painted picture, its words and a tick box.
 *
 * Nothing scrolls: rows that do not fit go to the next page behind a word button (useFitRows). Every
 * state is said in words or drawn as a shape, never by colour alone. Touch surfaces are HTML; the part
 * pictures are presentation only.
 *
 *   all done          the ring turns gold, "All done!" in words, and a banner over the list says so
 *                     (a drawn shape and words, never an emoji).
 */
import { useMemo, useRef, useState } from 'react';
import type { TaskItem, TaskPart, TasksToday } from '../api.ts';
import { TASK_PART_LABEL, taskKey, wallListPages, type TaskPerson, type WallListPage } from '../tasks-client.ts';
import { tapPoint, type TapPoint } from '../tick.ts';
import { fitPageWords, useFitRows, type FitSelectors } from '../wall/views/fit-rows.ts';
import { TaskPersonMark, TaskPictureMark } from './TaskMarks.tsx';
import './tasks-wall-list.css';

export type TasksWallListProps = {
  person: TaskPerson;
  today: TasksToday;
  saving: (item: TaskItem, step?: string) => boolean;
  onMark: (item: TaskItem, step?: string, at?: TapPoint) => void;
};

/** A row's picture. */
export const WALL_ROW_PICTURE = 112;

/** The rows a page holds: whole rows only, a task's steps paged with it. */
const ROWS_FIT: FitSelectors = { item: '.twl-row', label: '.twl-row-heading', group: '.twl-rows-group', part: '.twl-step' };
const WHEN_WORD = { now: 'now', earlier: 'earlier', later: 'later' } as const;

/** The part of the day as a small painting in the wall's line style: presentation only. */
export function PartPicture({ part, size }: { part: TaskPart; size: number }) {
  return (
    <svg className="twl-part-pic" data-part={part} viewBox="0 0 84 84" width={size} height={size} aria-hidden="true" focusable="false">
      {part === 'morning' ? <>
        <path className="fill" d="M24 58a18 18 0 0 1 36 0z" />
        <g className="line"><path d="M14 58h56" /><path d="M24 58a18 18 0 0 1 36 0" /><path d="M42 22v8M20 34l6 5M64 34l-6 5M10 48h7M67 48h7" /><path d="M30 68h24" /></g>
      </> : part === 'evening' ? <>
        <path className="fill" d="M52 14a28 28 0 1 0 18 44a24 24 0 0 1-18-44z" />
        <g className="line"><path d="M52 14a28 28 0 1 0 18 44a24 24 0 0 1-18-44z" /><path d="M64 18l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" /></g>
      </> : part === 'afternoon' ? <>
        <circle className="fill" cx="42" cy="42" r="15" />
        <g className="line"><circle cx="42" cy="42" r="15" /><path d="M42 10v9M42 65v9M10 42h9M65 42h9M19 19l6 6M59 59l6 6M65 19l-6 6M25 59l-6 6" /></g>
      </> : <>
        <circle className="fill" cx="42" cy="42" r="26" />
        <g className="line"><circle cx="42" cy="42" r="26" /><path d="M42 26v16l11 8" /></g>
      </>}
    </svg>
  );
}

/** "2 of 5 done", "all 5 done", "done" for one. */
function doneWords(page: Pick<WallListPage, 'done' | 'total'>): string {
  if (page.done < page.total) return `${page.done} of ${page.total} done`;
  return page.total === 1 ? 'done' : `all ${page.total} done`;
}
/** A task's second line: what there is to know beside its name, in words. */
function rowWords(item: TaskItem): string {
  if (item.state === 'sent_back') return item.note ? `Have another look: ${item.note}` : 'Have another look';
  const words: string[] = [];
  if (item.your_turn) words.push('your turn');
  if (item.habit && item.streak !== null && item.streak > 0) words.push(`${item.streak} ${item.streak === 1 ? 'day' : 'days'} in a row`);
  if (item.part === 'anytime') words.push('any time today');
  if (typeof item.href === 'string') words.push('ticks itself');
  return words.join(' · ');
}
const keptItem = (item: TaskItem) => typeof item.href === 'string';

/** The whole day is done: every task on the list today ticked. */
export function allDone(today: TasksToday): boolean {
  return today.items.length > 0 && today.items.every((item) => item.done);
}
/** The banner over the list on an all-done day: drawn stars and the words. It paints the jewel ground, so --on-*. */
function Hooray({ name }: { name: string }) {
  return (
    <div className="twl-hooray" role="status">
      <span className="twl-hooray-stars" aria-hidden="true"><i /><i /><i /></span>
      <b>All done!</b>
      <span className="twl-hooray-words">Every task today, {name}.</span>
    </div>
  );
}

/** The person's card: their ring and their count. */
function PersonCard({ person, today }: Pick<TasksWallListProps, 'person' | 'today'>) {
  const total = today.items.length, done = today.items.filter((item) => item.done).length, all = allDone(today);
  // The ring: a circle of radius 141 (300 px across, an 18 px stroke), its fill as long as the share done.
  const around = 2 * Math.PI * 141, share = total ? done / total : 0;
  const now = TASK_PART_LABEL[today.current_part];
  return (
    <section className="card twl-her" data-all-done={all ? 'true' : undefined} aria-label={`${person.name} today`}>
      <p className="label twl-label">Today <em>{today.current_part === 'anytime' ? 'any time' : `it’s the ${now.toLowerCase()}`}</em></p>
      <div className="twl-bigring" data-share={Math.round(share * 100)}>
        <svg viewBox="0 0 300 300" width="300" height="300" aria-hidden="true" focusable="false">
          <circle className="twl-ring-track" cx="150" cy="150" r="141" />
          <circle className="twl-ring-fill" cx="150" cy="150" r="141" strokeDasharray={`${(all ? 1 : share) * around} ${around}`} transform="rotate(-90 150 150)" />
          {total > 1 ? Array.from({ length: total - 1 }, (_, i) => <line key={i} className="twl-notch" x1="150" y1="0" x2="150" y2="20" transform={`rotate(${((i + 1) * 360) / total} 150 150)`} />) : null}
        </svg>
        <TaskPersonMark id={person.id} name={person.name} size={236} />
      </div>
      <p className="twl-count" role="status">{all ? 'All done!' : <>{done} of {total} <small>done</small></>}</p>
    </section>
  );
}

/** The tick box: a shape, filled with a tick when done, and its state in words for a reader. */
function TickBox({ item, saving, onMark }: { item: TaskItem; saving: boolean; onMark: TasksWallListProps['onMark'] }) {
  const label = `${item.name} · ${item.done ? 'done' : 'not done yet'}`;
  // The tick is an element of its own, drawn only when done: the box is then never an empty control, so it takes the
  // press like every other button (test/smooth-press.test.ts) and its tick scales with it.
  const mark = <span className="twl-tick-mark" aria-hidden="true" />;
  if (keptItem(item)) return <span className={`twl-tick is-row`} data-tick={item.done ? '' : undefined} role="img" aria-label={`${label} · ticks itself`}>{mark}</span>;
  return (
    <button type="button" className={`btn btn-quiet twl-tick is-row`} data-tick={item.done ? '' : undefined} aria-pressed={item.done}
      aria-label={`${item.done ? 'Untick' : 'Tick'} ${item.name} · ${TASK_PART_LABEL[item.part]}`} data-saving={saving ? '' : undefined}
      onClick={(event) => onMark(item, undefined, tapPoint(event))}>{mark}</button>
  );
}

/** A task's steps as tick chips, each its own tap (a task that ticks itself has none to tap). */
function Steps({ item, saving, onMark }: { item: TaskItem; saving: TasksWallListProps['saving']; onMark: TasksWallListProps['onMark'] }) {
  if (!item.steps.length || keptItem(item)) return null;
  return (
    <span className="twl-steps">
      {item.steps.map((step) => (
        <button key={step.id} type="button" className={`btn btn-quiet twl-step${step.done ? ' is-done' : ''}`} aria-pressed={step.done}
          data-saving={saving(item, step.id) ? '' : undefined} onClick={(event) => onMark(item, step.id, tapPoint(event))}>
          <span className="twl-step-box" data-tick={step.done ? '' : undefined} aria-hidden="true" />{step.name}<span className="tasks-sr">{step.done ? 'Done' : 'To do'}</span>
        </button>
      ))}
    </span>
  );
}

function Row({ item, saving, onMark }: { item: TaskItem; saving: TasksWallListProps['saving']; onMark: TasksWallListProps['onMark'] }) {
  const words = rowWords(item);
  return (
    <div className={`twl-row${item.done ? ' is-done' : ''}`} data-task={taskKey(item)} data-sent-back={item.state === 'sent_back' ? '' : undefined}>
      <span className="twl-pic"><TaskPictureMark picture={item.picture} name={item.name} size={WALL_ROW_PICTURE} /></span>
      <div className="twl-words">
        <b className="twl-name">{item.name}</b>
        {words ? <span className="twl-sub">{words}</span> : null}
        <Steps item={item} saving={saving} onMark={onMark} />
      </div>
      <TickBox item={item} saving={saving(item)} onMark={onMark} />
    </div>
  );
}

export function TasksWallList({ person, today, saving, onMark }: TasksWallListProps) {
  const { first, pages } = useMemo(() => wallListPages(today), [today]);
  const [chosen, setChosen] = useState<TaskPart | null>(null);
  const shown = pages.find((page) => page.part === chosen) ?? pages.find((page) => page.part === first) ?? null;
  const [rowPage, setRowPage] = useState(0);
  const rows = useRef<HTMLDivElement>(null);
  const fit = useFitRows(rows, ROWS_FIT, shown !== null, rowPage);
  const all = allDone(today);
  const pageCount = fit.pages;
  const onPage = Math.min(rowPage, pageCount - 1);
  const choose = (part: TaskPart) => { setChosen(part); setRowPage(0); };
  return (
    <div className="twl" data-all-done={all ? 'true' : undefined}>
      <PersonCard person={person} today={today} />
      <section className="card twl-list tasks-open-sheet" data-wall-list="" aria-label={`${person.name}’s list`}>
        {shown ? <>
          <header className="twl-head">
            <PartPicture part={shown.part} size={84} />
            <div className="twl-head-words">
              <h2 className="twl-part-word">{shown.part === 'anytime' ? 'Any time' : TASK_PART_LABEL[shown.part]}</h2>
              <p className="twl-part-sub"><b>{WHEN_WORD[shown.when]}</b> {doneWords(shown)}</p>
            </div>
            <nav className="twl-others" aria-label="The other parts of the day">
              {pages.filter((page) => page !== shown).map((page) => (
                <button key={page.part} type="button" className="btn btn-quiet twl-other" data-part={page.part} onClick={() => choose(page.part)}>
                  <PartPicture part={page.part} size={56} />
                  <span className="twl-other-words"><b>{page.part === 'anytime' ? 'Any time' : TASK_PART_LABEL[page.part]}</b>
                    <span>{page.when === 'now' ? 'now · ' : ''}{page.done === page.total ? <><i className="twl-done-mark" aria-hidden="true" />all done</> : `${page.total - page.done} to do`}</span></span>
                </button>
              ))}
            </nav>
          </header>
          <div className="twl-rule" />
            {all ? <Hooray name={person.name} /> : null}
            <div className="twl-rows" ref={rows}>
              <div className="twl-rows-group">
                {shown.items.map((item) => <Row key={taskKey(item)} item={item} saving={saving} onMark={onMark} />)}
              </div>
            </div>
          {pageCount > 1 ? <button type="button" className="btn btn-quiet tasks-list-more twl-more" data-wall-list-more="" onClick={() => setRowPage((onPage + 1) % pageCount)}>{fitPageWords(onPage, pageCount)}</button> : null}
        </> : <h2 className="twl-empty">Nothing on your list today.</h2>}
      </section>
    </div>
  );
}
