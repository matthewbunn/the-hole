/**
 * The pieces every Together page is made of. A page draws the same on a phone, a computer and the kitchen wall: `wall`
 * takes its controls away and its sizes come from the stylesheet (`.tg-wall`).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TogetherSection, TogetherViews } from '../../api.ts';
import type { Fall } from './words.ts';

export type Partner = { readonly name: string; readonly username: string; readonly glyph: string };

export type SectionProps<N extends TogetherSection> = {
  readonly data: TogetherViews[N];
  readonly wall: boolean;
  /** The two people, and which of them is signed in here (null on the wall). */
  readonly people: readonly Partner[];
  readonly me: string | null;
  /** A change is on its way to the house: no second one starts until it answers. */
  readonly busy: boolean;
  /** Send one change. True when the house took it; when it did not, the page has already said why. */
  readonly act: (action: string, fields?: Record<string, unknown>) => Promise<boolean>;
  readonly open: (section: TogetherSection) => void;
  readonly say: (message: string) => void;
};

/** The nine line drawings from the approved overview. */
const ART: Readonly<Record<TogetherSection, string>> = {
  home: 'M4 22L24 5 44 22M10 21V42H38V21M20 42V29Q24 24 28 29V42M17 20L24 26 31 20A4 4 0 0 0 24 16A4 4 0 0 0 17 20Z',
  notes: 'M4 14L24 4 44 14V40H4ZM4 14L20 25M44 14L28 25M4 40L18 27M44 40L30 27M17 24Q17 18 24 22Q31 18 31 24Q31 27 24 32Q17 27 17 24Z',
  dates: 'M5 6H20L18 17Q13 27 7 17ZM12 22V36M6 36H18M6 13H18M27 11H42L40 22Q34 32 29 22ZM34 27V41M28 41H40M28 18H40M22 29V37M18 33H26M36 2V8M33 5H39',
  care: 'M11 34Q11 29 17 24Q24 15 31 24Q39 31 37 36C35 44 28 38 24 38S12 44 11 34ZM12 19A4 6 -30 1 1 5 23A4 6 -30 1 1 12 19ZM21 10A4 6 0 1 1 13 10A4 6 0 1 1 21 10ZM35 10A4 6 0 1 1 27 10A4 6 0 1 1 35 10ZM43 23A4 6 30 1 1 36 19A4 6 30 1 1 43 23Z',
  tonight: 'M5 18H43V42H5ZM5 18L3 10 40 3 42 11ZM10 9L15 15M20 7L25 13M30 5L35 11M20 24L31 30 20 36Z',
  meals: 'M6 24H42Q42 40 24 40Q6 40 6 24ZM4 24H44M14 43H34M15 18C21 12 9 11 15 5M24 18C30 12 18 11 24 5M33 18C39 12 27 11 33 5M10 30H38',
  memories: 'M4 8H44V40H4ZM9 13H39V35H9ZM9 30L18 20 30 35M26 28L32 22 39 30M33 17A3 3 0 1 1 27 17A3 3 0 1 1 33 17Z',
  goodnight: 'M35 34A19 19 0 0 1 15 6A19 19 0 1 0 35 34ZM32 4L34 12 42 14 34 16 32 24 30 16 22 14 30 12ZM41 25V31M38 28H44',
  utility: 'M6 6H42V19H6ZM6 24H42V37H6ZM12 12H14M12 30H14M30 12H36M30 30H36M24 37V43M14 43H34',
};

export function Art({ of }: { of: TogetherSection }) {
  return <svg className="tg-art" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d={ART[of]} /></svg>;
}

const PAW = ART.care;
/** The dog's own mark: drawn, so it looks the same on every screen in the house. */
export function Paw() {
  return <svg className="tg-paw" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d={PAW} /></svg>;
}

export function Card({ title, children, className = '', aside }: { title?: ReactNode; children?: ReactNode; className?: string; aside?: ReactNode }) {
  return (
    <section className={`tg-card ${className}`.trim()}>
      {title || aside ? <div className="tg-card-head">{title ? <h2>{title}</h2> : null}{aside}</div> : null}
      {children}
    </section>
  );
}

/**
 * A button that keeps its focus while a change is on its way: it says it is busy instead of being switched off, so a
 * keyboard never loses its place, and a second press does nothing.
 */
export function Act({ children, onPress, busy = false, kind = 'plain', label, pressed, off = false }: {
  children: ReactNode;
  onPress: () => unknown;
  busy?: boolean;
  kind?: 'plain' | 'main' | 'link';
  label?: string;
  pressed?: boolean;
  off?: boolean;
}) {
  const idle = busy || off;
  return (
    <button type="button" className={`tg-btn${kind === 'main' ? ' is-main' : kind === 'link' ? ' is-link' : ''}`} aria-label={label}
      aria-pressed={pressed} aria-disabled={idle || undefined} data-busy={busy || undefined} onClick={() => { if (!idle) void onPress(); }}>
      {children}
    </button>
  );
}

/** A form's own button. */
export function Send({ children, busy = false, kind = 'main' }: { children: ReactNode; busy?: boolean; kind?: 'plain' | 'main' }) {
  return <button type="submit" className={`tg-btn${kind === 'main' ? ' is-main' : ''}`} aria-disabled={busy || undefined} data-busy={busy || undefined}>{children}</button>;
}

/** A button that asks once more, in the same place, before it does something that cannot be taken back. */
export function Ask({ children, question, yes, onYes, busy = false }: { children: ReactNode; question: string; yes: string; onYes: () => unknown; busy?: boolean }) {
  const [asking, setAsking] = useState(false);
  const keep = useRef<HTMLSpanElement | null>(null);
  useEffect(() => { if (asking) keep.current?.querySelector('button')?.focus(); }, [asking]);
  if (!asking) return <Act busy={busy} onPress={() => setAsking(true)}>{children}</Act>;
  return (
    <span className="tg-ask" role="group" aria-label={question}>
      <span>{question}</span>
      <span ref={keep}><Act onPress={() => setAsking(false)}>Keep it</Act></span>
      <Act kind="main" busy={busy} onPress={onYes}>{yes}</Act>
    </span>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return <label className="tg-field"><span>{label}</span>{children}{hint ? <small>{hint}</small> : null}</label>;
}

/** One choice from a short list, in the phone's own picker. */
export function Pick<V extends string>({ value, options, change }: { value: V; options: readonly (readonly [V, string])[]; change: (next: V) => void }) {
  return (
    <select value={value} onChange={(event) => { const next = event.currentTarget.value as V; change(next); }}>
      {options.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select>
  );
}

export function Check({ on, change, children }: { on: boolean; change: (on: boolean) => void; children: ReactNode }) {
  return (
    <label className="tg-check">
      <input type="checkbox" checked={on} onChange={(event) => { const next = event.currentTarget.checked; change(next); }} />
      <span>{children}</span>
    </label>
  );
}

/** A part a person opens when they want it. It keeps what they typed inside it when it is closed. */
export function Fold({ title, children, open }: { title: ReactNode; children: ReactNode; open?: boolean }) {
  return <details className="tg-fold" open={open}><summary>{title}</summary><div className="tg-stack">{children}</div></details>;
}

/** Turn through what does not fit, one at a time and round again. `children` says where this is. */
export function Turn({ name, at, of, turn, children }: { name: string; at: number; of: number; turn: (next: number) => void; children: ReactNode }) {
  return (
    <div className="tg-turn">
      <Act label={`Previous ${name}`} onPress={() => turn((at + of - 1) % of)}>Previous</Act>
      <span aria-live="polite">{children}</span>
      <Act label={`Next ${name}`} onPress={() => turn((at + 1) % of)}>Next</Act>
    </div>
  );
}

/**
 * A list on the wall, which never scrolls. `fits` is how many lines its card has room for and `across` how many rows
 * stand on one line; a longer list turns its pages, and the turn takes the last line's place. Anywhere else (`fits`
 * 0) it is the plain list.
 */
export function Paged({ rows, fits, across = 1, name }: { rows: readonly ReactNode[]; fits: number; across?: 1 | 2; name: string }) {
  const [page, setPage] = useState(0);
  const className = across === 2 ? 'tg-rows is-two' : 'tg-rows';
  if (fits === 0 || rows.length <= fits * across) return <div className={className}>{rows}</div>;
  const size = Math.max(1, fits - 1) * across;
  const pages = Math.ceil(rows.length / size);
  const at = Math.min(page, pages - 1);
  return (
    <>
      <div className={className}>{rows.slice(at * size, (at + 1) * size)}</div>
      <Turn name={name} at={at} of={pages} turn={setPage}>{at + 1} of {pages}</Turn>
    </>
  );
}

/** Rain, snow or a storm drawn over the ground: decoration only, still where motion is unwelcome. */
export function Weather({ fall }: { fall: Fall }) {
  if (!fall) return null;
  return <div className={`tg-fall is-${fall}`} aria-hidden="true"><i /><i /></div>;
}

export function Glyph({ children, found }: { children: ReactNode; found?: boolean }) {
  return <span className={`tg-glyph${found ? ' is-found' : ''}`} aria-hidden="true">{children}</span>;
}
