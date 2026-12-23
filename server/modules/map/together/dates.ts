import { currentMapHomeAssistant, isCalendarDemo, isMapDemo } from '../../../demo/index.ts';
import { badRequest, forbidden } from '../../../lib/http.ts';
import { rid } from '../../../lib/ids.ts';
import { exactKeys } from '../../../lib/restore.ts';
import { anyStale, syncedAt, viewFeeds } from '../../calendar/feeds.ts';
import { clockLabel, dayOf, instantOf, shiftDay } from '../../calendar/time.ts';
import { eventsBetween } from '../../calendar/view.ts';
import { panelWeather, type WeatherView } from '../weather.ts';
import { object, type TogetherContext } from './core.ts';

const kinds = ['restaurant', 'activity', 'home', 'movie'] as const;
type Kind = typeof kinds[number];
type Idea = { id: string; title: string; kind: Kind; cost: number; minutes: number; outdoors: boolean };
type Plan = { id: string; title: string; start: number; end: number };
type Journal = { budget: number; ideas: Idea[]; plans: Plan[] };

const inspiration: Idea[] = [
  { id: 'supper', title: 'Take turns choosing courses at a neighborhood bistro', kind: 'restaurant', cost: 60, minutes: 120, outdoors: false },
  { id: 'sweet', title: 'Split two desserts at a nearby café', kind: 'restaurant', cost: 20, minutes: 60, outdoors: false },
  { id: 'walk', title: 'Pack a thermos for a sunset walk with the dog', kind: 'activity', cost: 0, minutes: 60, outdoors: true },
  { id: 'books', title: 'Pick a book for each other at a bookstore', kind: 'activity', cost: 30, minutes: 90, outdoors: false },
  { id: 'music', title: 'Make a playlist of songs from our first year', kind: 'home', cost: 0, minutes: 45, outdoors: false },
  { id: 'paint', title: 'Paint portraits of each other over dessert', kind: 'home', cost: 10, minutes: 90, outdoors: false },
  { id: 'film', title: 'Before Sunrise and homemade popcorn', kind: 'movie', cost: 5, minutes: 120, outdoors: false },
  { id: 'double', title: 'Rewatch a film from our first date nights', kind: 'movie', cost: 0, minutes: 150, outdoors: false },
];

const validBudget = (value: unknown): value is number => typeof value === 'number'
  && Number.isInteger(value) && value >= 0 && value <= 100_000;
const validTitle = (title: unknown): title is string => typeof title === 'string'
  && title.length >= 1 && title.length <= 100 && title.trim() === title && !/[\p{Cc}\p{Cf}]/u.test(title);

function validIdea(item: Record<string, unknown>): item is Idea {
  return typeof item.id === 'string' && /^idea_[a-f0-9]{20}$/.test(item.id) && validTitle(item.title) && kinds.some(k => item.kind === k) && validBudget(item.cost)
    && typeof item.minutes === 'number' && Number.isInteger(item.minutes)
    && item.minutes >= 15 && item.minutes <= 240 && typeof item.outdoors === 'boolean';
}

export function validate(value: unknown): boolean {
  if (!object(value)
    || !exactKeys(value, ['ideas', 'plans', 'budget']) || !validBudget(value.budget)
    || !Array.isArray(value.ideas) || !Array.isArray(value.plans)) return false;
  return value.ideas.length <= 80 && value.plans.length <= 100
    && new Set(value.ideas.map(i => i?.id)).size === value.ideas.length
    && new Set(value.plans.map(p => p?.id)).size === value.plans.length
    && value.ideas.every(i => object(i) && exactKeys(i, ['id', 'title', 'kind', 'cost', 'minutes', 'outdoors'])
      && validIdea(i))
    && value.plans.every(p => p && exactKeys(p, ['id', 'title', 'start', 'end'])
      && typeof p.id === 'string' && /^date_[a-f0-9]{20}$/.test(p.id) && validTitle(p.title)
      && Number.isSafeInteger(p.start) && Number.isSafeInteger(p.end) && p.start > 0
      && p.end > p.start && p.end < 8.64e15 && p.end - p.start <= 240 * 60_000);
}

function journal(ctx: TogetherContext) {
  return ctx.load<Journal>({ budget: validBudget(ctx.config.budget) ? ctx.config.budget : 60, ideas: [], plans: [] });
}

export function weatherForDate(view: WeatherView | undefined, day: string, today: string) {
  const forecast = view?.forecast.find(f => f.day === day)?.condition;
  const current = day === today && !view?.now?.stale ? view?.now?.condition : null;
  const condition = [current, forecast].find(c => c && /rain|snow|pour|hail|lightning|exceptional|wind|fog/.test(c));
  return { condition: condition || forecast || current || null, indoors: Boolean(condition) };
}

// RFC 5545 uses UTC instants, CRLF, escaped text and lines folded by byte count.
function calendarFile(plan: Plan, now: number) {
  const stamp = (at: number) => new Date(at).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const title = plan.title.replace(/[\\;,]/g, ch => '\\' + ch);
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Hearth//Together//EN', 'BEGIN:VEVENT',
    'UID:' + plan.id + '@hearth.local', 'DTSTAMP:' + stamp(now),
    'DTSTART:' + stamp(plan.start), 'DTEND:' + stamp(plan.end), 'CLASS:PRIVATE',
    'SUMMARY:' + title, 'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(line => {
    let folded = '';
    let bytes = 0;
    for (const ch of line) {
      const size = Buffer.byteLength(ch);
      if (bytes + size > 75) {
        folded += '\r\n ';
        bytes = 1;
      }
      folded += ch;
      bytes += size;
    }
    return folded;
  }).join('\r\n') + '\r\n';
}

function localTime(start: number, end: number) {
  return { day: dayOf(start), time: clockLabel(start) + ' – ' + clockLabel(end) };
}

/** Consider all registered calendars together. Never copy their titles or locations into plans. */
export function read(ctx: TogetherContext) {
  const book = journal(ctx);
  const today = dayOf(ctx.now);
  const plans = book.plans.filter(p => p.end > ctx.now).sort((a, b) => a.start - b.start)
    .map(p => ({ ...p, ...localTime(p.start, p.end) }));
  const demo = isCalendarDemo(ctx.db);
  const feeds = viewFeeds(ctx.db, ctx.now);
  const calendar = demo || !syncedAt(feeds) ? 'local'
    : anyStale(feeds.filter(f => f.state !== 'not_connected')) ? 'stale' : 'connected';
  const events = demo ? [] : eventsBetween(ctx.db, today, shiftDay(today, 6));
  const occupied = events.map(e => e.all_day
    ? { start: instantOf(e.start_date!), end: instantOf(e.end_date!) }
    : { start: Date.parse(e.start!), end: Date.parse(e.end!) });
  const taken = [...occupied, ...plans];
  const weather = isMapDemo() ? undefined : panelWeather(ctx.db, currentMapHomeAssistant(), new Date(ctx.now));
  const windows = Array.from({ length: 7 }, (_, i) => {
    const day = shiftDay(today, i);
    const from = instantOf(day, '17:00:00');
    const until = instantOf(day, '23:00:00');
    return { from, until, ...weatherForDate(weather, day, today) };
  });

  function dateOptions(idea: Idea) {
    return windows.flatMap(({ from, until, indoors, condition }) => {
      if (idea.outdoors && indoors) return [];
      for (let start = from; start + idea.minutes * 60_000 <= until; start += 30 * 60_000) {
        const end = start + idea.minutes * 60_000;
        if (start <= ctx.now || taken.some(t => start < t.end && end > t.start)) continue;
        return [{ start, end, condition, ...localTime(start, end) }];
      }
      return [];
    });
  }

  const used = new Set(book.plans.map(p => p.title));
  const ideas = [...book.ideas, ...inspiration];
  // Rotate equally good suggestions once a day so a live refresh won't change a choice mid-tap.
  const offset = Math.floor(instantOf(today) / 86_400_000) % ideas.length;
  const suggestions = ideas.flatMap((idea, i) => {
    if (idea.cost > book.budget) return [];
    const slots = dateOptions(idea);
    return slots.length ? [{ ...idea, ...slots[0], slots, favorite: i < book.ideas.length, order: (i + offset) % ideas.length }] : [];
  }).sort((a, b) => a.day.localeCompare(b.day)
    || Number(used.has(a.title)) - Number(used.has(b.title))
    || Number(b.favorite) - Number(a.favorite) || a.order - b.order);
  return {
    budget: book.budget, calendar, next: plans.at(0) ?? null, suggestion: suggestions.at(0) ?? null,
    suggestions: ctx.wall ? [] : suggestions, favorites: ctx.wall ? [] : book.ideas, plans: ctx.wall ? [] : plans.map(p => ({ ...p, ical: calendarFile(p, ctx.now) })),
  };
}

export function act(ctx: TogetherContext, action: string, body: Record<string, unknown>) {
  if (!ctx.me || ctx.wall) throw forbidden();
  const book = journal(ctx);
  switch (action) {
    case 'budget':
      if (!validBudget(body.budget)) throw badRequest('Choose a whole number from 0 to 100000.');
      book.budget = body.budget;
      break;
    case 'favorite': {
      const idea = { ...body, id: rid('idea'), title: typeof body.title === 'string' ? body.title.trim() : '' };
      if (!validIdea(idea)) throw badRequest('Check the name, type, cost and length of your date.');
      if (book.ideas.length >= 80) throw badRequest('Remove a favorite before adding another.');
      if (book.ideas.some(i => i.title.toLowerCase() === idea.title.toLowerCase())) throw badRequest('Already a favorite.');
      const { id, title, kind, cost, minutes, outdoors } = idea;
      book.ideas.unshift({ id, title, kind, cost, minutes, outdoors });
      break;
    }
    case 'remove':
      book.ideas = book.ideas.filter(i => i.id !== body.id);
      break;
    case 'plan': {
      const selected = read(ctx).suggestions.find(s => s.id === body.id);
      const slot = selected?.slots.find(s => s.start === body.start);
      if (!selected || !slot) throw badRequest('That time or idea is no longer available. Choose a new date.');
      book.plans = book.plans.filter(p => p.end > ctx.now - 30 * 86_400_000);
      if (book.plans.length >= 100) throw badRequest('Your date book is full.');
      book.plans.push({ id: rid('date'), title: selected.title, start: slot.start, end: slot.end });
      break;
    }
    case 'cancel':
      book.plans = book.plans.filter(p => p.id !== body.id);
      break;
    default:
      throw badRequest('Unknown date action.');
  }
  ctx.save(book);
}
