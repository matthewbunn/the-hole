import type { GroceryWidget, HomeWidgets, OwleryWidget, Person } from './api.ts';
import type { IconName } from './icons.tsx';

/**
 * THE DAY PLAN — what the home page says, worked out with no React in sight.
 *
 * Home answers one question for whoever holds the device: what is mine to do
 * today? Every module offers at most one line, and only when it has something
 * for THIS person right now. A module with nothing to say says nothing — no
 * "nothing today", no "0 candles burn", no tile that exists to be empty.
 *
 * Nothing here invents data. Every line is built from a payload the server
 * already sends: the `/api/home` widgets.
 */

export type Slot = 'morning' | 'any' | 'evening';

export type HomeItem = {
  /** Stable: one per module line, used as the React key and by the tests. */
  key: 'letters' | 'keeper-grocery';
  icon: IconName;
  title: string;
  meta: string;
  href: string;
  slot: Slot;
  /** The words on the one button, when this line is Up next. */
  cta: string;
  /** One more sentence the Up next card may carry. */
  note?: string;
  letter?: boolean;
};

export type DayPlan = {
  /** The first unfinished thing, or null when nothing is left. */
  next: HomeItem | null;
  /** Everything else still to do, in the order of the day. */
  today: HomeItem[];
  /** Reserved for lines that invite without counting toward today's tasks. */
  invitations: HomeItem[];
  /** Finished today, for the folded "Done today" list. */
  done: HomeItem[];
  /** For the Keepers: empty for everyone who is not an admin. */
  keepers: HomeItem[];
  /** How many tasks are still to do, Up next included. */
  toGo: number;
};

export type DayInput = {
  role: Person['role'];
  widgets: HomeWidgets;
};

type Line = { pending?: HomeItem; done?: HomeItem };

/** Morning before anything, anything before evening. */
const SLOT_ORDER: Record<Slot, number> = { morning: 0, any: 1, evening: 2 };
function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "a", "a and b", "a, b and c". */
export function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

// ── the lines, one per module ──────────────────────────────────────────────

function lettersLine(widget: OwleryWidget | undefined): Line {
  // Reading is private: the Owlery never says a letter was opened, so a letter
  // is never "done" here — it simply stops waiting.
  if (!widget || widget.sealed <= 0) return {};
  const one = widget.sealed === 1;
  return {
    pending: {
      key: 'letters',
      icon: 'letter',
      title: one ? 'A letter is waiting for you' : `${widget.sealed} letters are waiting for you`,
      meta: 'in the Owlery',
      href: '/owlery',
      slot: 'any',
      cta: one ? 'Open your letter' : 'Open your letters',
      letter: true,
    },
  };
}

// ── for the Keepers ─────────────────────────────────────────────────────────

function keeperLines(
  role: Person['role'],
  widgets: HomeWidgets,
): HomeItem[] {
  if (role !== 'admin') return [];
  const out: HomeItem[] = [];
  const grocery: GroceryWidget | undefined = widgets.grocery;
  if (grocery && grocery.needs > 0) {
    out.push({
      key: 'keeper-grocery',
      icon: 'basket',
      title: 'Groceries',
      meta: `${plural(grocery.needs, 'thing')} on the list, ready to order`,
      href: '/grocery',
      slot: 'any',
      cta: 'Open the list',
    });
  }
  return out;
}

// ── the plan ────────────────────────────────────────────────────────────────

function byDay(a: HomeItem, b: HomeItem): number {
  return SLOT_ORDER[a.slot] - SLOT_ORDER[b.slot];
}

export function planDay(input: DayInput): DayPlan {
  const { widgets } = input;
  const lines: Line[] = [lettersLine(widgets.owlery)];
  const pending = lines.flatMap((line) => (line.pending ? [line.pending] : [])).sort(byDay);
  const done = lines.flatMap((line) => (line.done ? [line.done] : [])).sort(byDay);
  return {
    next: pending[0] ?? null,
    today: pending.slice(1),
    invitations: [],
    done,
    keepers: keeperLines(input.role, widgets),
    toGo: pending.length,
  };
}

/** "Groceries and letters are done." */
export function doneLine(done: readonly HomeItem[]): string {
  if (done.length === 0) return '';
  const named = done.map((item) => item.title.toLocaleLowerCase());
  const sentence = `${joinWords(named)} ${named.length > 1 ? 'are' : 'is'} done.`;
  return sentence[0]!.toLocaleUpperCase() + sentence.slice(1);
}

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });
const DAY_MONTH = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });

/** "Saturday · 26 September" */
export function homeDateLine(now: Date, timeZone?: string): string {
  if (timeZone) {
    const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone });
    const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone });
    return `${weekday.format(now)} · ${dayMonth.format(now)}`;
  }
  return `${WEEKDAY.format(now)} · ${DAY_MONTH.format(now)}`;
}

export function greeting(now: Date): string {
  const h = now.getHours();
  if (h >= 5 && h < 12) return 'Good morning';
  if (h >= 12 && h < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * The one line under the greeting: the next birthday in the house, within a
 * month. Her own birthday is said to her, not about her.
 */
export function birthdayLine(
  people: readonly { id: string; name: string; birthday?: string | null }[],
  meId: string,
  today: Date,
): string | null {
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const soon = people
    .flatMap((person) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(person.birthday ?? '');
      if (!m) return [];
      const next = new Date(today.getFullYear(), Number(m[2]) - 1, Number(m[3]));
      if (next < midnight) next.setFullYear(next.getFullYear() + 1);
      const days = Math.round((next.getTime() - midnight.getTime()) / 86_400_000);
      return [{ person, days, age: next.getFullYear() - Number(m[1]), next }];
    })
    .sort((a, b) => a.days - b.days)[0];
  if (!soon || soon.days > 30) return null;
  const when = soon.days === 0
    ? 'today'
    : soon.days === 1
      ? 'tomorrow'
      : soon.days < 7
        ? `on ${WEEKDAY.format(soon.next)}`
        : `in ${soon.days} days`;
  if (soon.person.id === meId) {
    return soon.days === 0 ? `Happy birthday! You are ${soon.age} today.` : `You turn ${soon.age} ${when}.`;
  }
  return `${soon.person.name} turns ${soon.age} ${when}.`;
}
