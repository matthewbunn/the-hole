/**
 * What Together says, as plain functions of what the server answered: no React, no clock of its own. The house's zone
 * and moment come from the overview, so a phone in another time zone still says the house's evening.
 */
import type { TogetherOverview, TogetherSection } from '../../api.ts';

export const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const COUNTS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
/** A count that opens a line: "Two movie matches", "12 checks fine". */
export const counted = (count: number, one: string, many = `${one}s`) => `${COUNTS[count] ?? count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

/** The hour of a moment in a zone, 0 to 23; an unknown zone falls back to this device's own. */
function hourIn(at: number, zone: string): number {
  try {
    return Number(new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' }).format(at)) % 24;
  } catch {
    return new Date(at).getHours();
  }
}

export function partOfDay(at: number, zone: string): string {
  const hour = hourIn(at, zone);
  return hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : 'Good evening';
}

export function longDate(at: number, zone: string): string {
  const style = { weekday: 'long', month: 'long', day: 'numeric' } as const;
  try {
    return new Intl.DateTimeFormat('en-US', { ...style, timeZone: zone }).format(at);
  } catch {
    return new Intl.DateTimeFormat('en-US', style).format(at);
  }
}

/** A house day (YYYY-MM-DD) as people write it. */
export function dayWords(day: string, style: 'short' | 'long' = 'long'): string {
  const at = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(at.getTime())) return day;
  return new Intl.DateTimeFormat('en-US', style === 'long'
    ? { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }
    : { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(at);
}

/** Only the weekday, for a date in the coming week. */
export function weekday(day: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long' }).format(new Date(`${day}T12:00:00Z`));
}

/** A clock time on this device: letters and care are read on the phone in the reader's hand. */
export function clock(at: number | string): string {
  return new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** A time the house wrote down as 24 hours (14:30), as people say it. */
export function houseTime(time: string): string {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** "5:42 PM" today, "yesterday 5:42 PM", "Tue 5:42 PM" this week, "Mar 4, 5:42 PM" before that. */
export function moment(at: number | string, now = Date.now()): string {
  const then = new Date(at);
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(then).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 0) return clock(at);
  if (days === 1) return `yesterday ${clock(at)}`;
  if (days === -1) return `tomorrow ${clock(at)}`;
  if (Math.abs(days) < 7) return `${then.toLocaleDateString('en-US', { weekday: 'short' })} ${clock(at)}`;
  return `${then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${clock(at)}`;
}

/** How far off a day is: today, tomorrow, in 17 days, 3 days ago. */
export function daysAway(days: number): string {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return days > 0 ? `In ${plural(days, 'day')}` : `${plural(-days, 'day')} ago`;
}

/** What falls outside: drops, flakes, or nothing to draw. */
export type Fall = 'rain' | 'snow' | 'storm' | null;
export function falling(condition: string | undefined): Fall {
  if (!condition) return null;
  if (condition.includes('snow') || condition === 'hail') return 'snow';
  if (condition.includes('lightning')) return 'storm';
  return condition === 'rainy' || condition === 'pouring' ? 'rain' : null;
}

const OUTSIDE: Readonly<Record<string, string>> = {
  'clear-night': 'A clear night', sunny: 'Sun at the windows', partlycloudy: 'A few clouds', cloudy: 'Cloudy outside',
  fog: 'Fog at the windows', rainy: 'Rain at the windows', pouring: 'Pouring outside', hail: 'Hail outside',
  lightning: 'Thunder about', 'lightning-rainy': 'A storm outside', snowy: 'Snow coming down', 'snowy-rainy': 'Sleet outside',
  windy: 'Windy outside', 'windy-variant': 'Windy outside', exceptional: 'Wild weather outside',
};
export function outside(condition: string | undefined): string | null {
  return condition && Object.hasOwn(OUTSIDE, condition) ? OUTSIDE[condition]! : null;
}

export function letters(unread: number): string {
  return unread === 0 ? 'All caught up' : counted(unread, 'sealed letter');
}

/** Someone's place, in the fewest honest words. */
export function whereabouts(person: { status?: string; room?: string | null; etaMinutes?: number | null }): string {
  if (person.room) return person.room;
  if (person.status === 'returning') return person.etaMinutes == null ? 'On the way home' : `Home in ${person.etaMinutes} min`;
  if (person.status === 'away') return 'Out';
  if (person.status === 'home') return 'At home';
  return 'No reading';
}

/** The title and its line under "Hearth · Together". The wall greets a person only when one is plainly standing there. */
export function heading(view: TogetherOverview, wall: boolean): { title: string; line: string } {
  const hello = partOfDay(view.now, view.zone);
  const mine = view.people.find((person) => person.username === view.me)?.name;
  const name = wall ? view.greeting : mine;
  const line = [outside(view.weather?.condition), view.days ? `${plural(view.days, 'day')} together` : null].filter(Boolean);
  return { title: name ? `${hello}, ${name}` : hello, line: line.length ? line.join(' · ') : 'A place for the two of you' };
}

/** One tile: what is true now, or the first thing to do when nothing is set up. `warn` marks one that wants a look. */
export type Tile = { readonly id: TogetherSection; readonly title: string; readonly hint: string; readonly warn?: boolean };

function place(view: TogetherOverview): string {
  if (view.inbound) return view.inbound.eta == null ? `${view.inbound.name} is on the way home` : `${view.inbound.name} is ${view.inbound.eta} min away`;
  if (!view.sensors.configured) return 'Connect room sensors';
  if (!view.sensors.connected) return 'Waiting for the house';
  const known = view.locations.filter((one) => one.room || one.status !== 'unknown');
  if (!known.length) return 'No reading right now';
  if (known.length === view.locations.length) {
    const [first] = known;
    if (first!.room && known.every((one) => one.room === first!.room)) return `Both in the ${first!.room.toLowerCase()}`;
    if (known.every((one) => !one.room && one.status === 'home')) return 'Everyone is home';
    if (known.every((one) => !one.room && one.status === 'away')) return 'Everyone is out';
  }
  return known.map((one) => (one.room ? `${one.name} · ${one.room}`
    : `${one.name} is ${one.status === 'returning' ? 'on the way home' : one.status === 'away' ? 'out' : 'home'}`)).join(', ');
}

/** The nine tiles, in the order the approved overview puts them. */
export function tiles(view: TogetherOverview): readonly Tile[] {
  const rows: [TogetherSection, string, string, boolean?][] = [
    ['home', 'Where’s everyone?', place(view)],
    ['notes', 'Love notes', view.unread ? letters(view.unread) : 'Send a little heart'],
    ['dates', 'Date night', view.nextDate
      ? `${view.nextDate}${view.nextDay ? ` on ${weekday(view.nextDay)}` : ''}` : view.suggestion ? `Idea: ${view.suggestion}` : 'Find an open evening'],
    ['care', 'Dog care', view.request ? `${view.pet ?? 'Someone'} wants to go out` : view.due ? `${view.due} is due`
      : view.pet ? `${view.pet} is all set` : 'Set up a care plan', !!view.request],
    ['tonight', 'Tonight together', view.matches ? counted(view.matches, 'movie match', 'movie matches')
      : view.resume ? `Keep watching ${view.resume}` : 'Add your first pick'],
    ['meals', 'What should we eat?', view.dinner ?? (view.meal ? `Idea: ${view.meal}` : 'Save a favorite meal')],
    ['memories', 'Our memories', view.celebration ? view.celebration.title
      : view.trip ? tripWords(view.trip) : view.days ? `${plural(view.days, 'day')} of us` : 'Plan a trip together'],
    ['goodnight', 'Goodnight', view.attention ? `${counted(view.attention, 'thing')} to look at`
      : view.unknown ? `${counted(view.unknown, 'check')} to make by hand` : 'The house is ready', view.attention > 0],
    ['utility', 'Utility room', view.issues ? `${counted(view.issues, 'monitor')} ${view.issues === 1 ? 'needs' : 'need'} a look`
      : view.watts !== null ? `House using ${view.watts.toLocaleString('en-US')} W`
      : view.offline ? `${counted(view.offline, 'reading')} missing`
      : view.monitors ? 'Everything is running' : 'Add a house monitor', view.issues > 0],
  ];
  return rows.map(([id, title, hint, warn]) => ({ id, title, hint, ...(warn ? { warn } : {}) }));
}

function tripWords(trip: { title: string; days: number }): string {
  if (trip.days === 0) return `${trip.title} is today`;
  if (trip.days === 1) return `${trip.title} is tomorrow`;
  return `${plural(trip.days, 'day')} until ${trip.title}`;
}

/** Home's one line about it: the two most pressing things behind the door. */
export function waiting(view: TogetherOverview): string {
  const soon = view.trip && view.trip.days >= 0 && view.trip.days <= 30 ? tripWords(view.trip) : null;
  const things = [
    view.request ? `${view.pet ?? 'Someone'} wants to go out` : null,
    view.celebration?.title ?? null,
    view.unread ? letters(view.unread) : null,
    view.inbound ? place(view) : null,
    view.nextDate && view.nextDay ? `${view.nextDate} on ${weekday(view.nextDay)}` : null,
    soon,
  ].filter((one) => one !== null);
  return things.slice(0, 2).join(' · ') || (view.days ? `${plural(view.days, 'day')} together` : 'A place for the two of you');
}

export const SECTION_TITLE: Readonly<Record<TogetherSection, string>> = {
  home: 'Where’s everyone?', notes: 'Love notes', dates: 'Date night', care: 'Dog care', tonight: 'Tonight together',
  meals: 'What should we eat?', memories: 'Our memories', goodnight: 'Goodnight', utility: 'Utility room',
};

/** The page a path names under /together: null for the overview and for a page that does not exist. */
export function sectionOf(path: string): TogetherSection | null {
  const name = /^\/together\/([a-z]+)\/?$/.exec(path)?.[1];
  return name && Object.hasOwn(SECTION_TITLE, name) ? name as TogetherSection : null;
}
