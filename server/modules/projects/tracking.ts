import { dayOf, shiftDay, daySpan } from '../calendar/time.ts';
import { badRequest } from '../../lib/http.ts';
import { validDay } from '../../lib/restore.ts';
import type { Board, Issue } from './model.ts';

// A sprint's history belongs to the sprint. Later changes to an issue must
// never rewrite the points or unfinished work recorded at close.
export function snapshot(board: Board, at: string, closing = false) {
  const sprint = board.sprints.find((s) => s.state === 'active');
  if (!sprint) return;
  const items = board.issues.filter((i) => !i.archived && i.sprint === sprint.id);
  const open = items.filter((i) => i.status !== 'done');
  const points = (items: Issue[]) => items.reduce((sum, i) => sum + i.points, 0);
  const value = {
    day: dayOf(Date.parse(at)),
    total: items.length,
    open: open.length,
    points: points(items),
    remaining: points(open),
  };
  const log = (sprint.samples ??= []);
  const last = log.at(-1);
  if (
    !last ||
    last.open !== value.open ||
    last.total !== value.total ||
    last.points !== value.points ||
    last.remaining !== value.remaining ||
    (closing && last.day !== value.day)
  )
    log.push(value);
}

// Calculate on calendar days, keeping the original month day across February.
// Skip missed occurrences rather than generating an overdue queue.
export function nextDates(item: Issue, today: string) {
  const due = item.due!;
  const duration = item.start ? daySpan(item.start, due) - 1 : 0;
  const anchor = item.anchor ?? Number(due.slice(-2));
  let next: string;
  if (item.repeat === 'monthly') {
    const after = due > today ? due : today;
    const base = new Date(after + 'T00:00:00Z');
    function inMonth(offset: number) {
      const last = new Date(base);
      last.setUTCMonth(last.getUTCMonth() + offset + 1, 0);
      last.setUTCDate(Math.min(anchor, last.getUTCDate()));
      return last.toISOString().slice(0, 10);
    }
    next = inMonth(0);
    if (next <= after) next = inMonth(1);
  } else {
    const step = item.repeat === 'weekly' ? 7 : 1;
    const late = daySpan(due, today) - 1;
    next = shiftDay(due, Math.max(1, Math.floor(late / step) + 1) * step);
  }
  if (!validDay(next)) throw badRequest('Next occurrence is outside the supported date range');
  const start = shiftDay(next, -duration);
  if (!validDay(start)) throw badRequest('Next occurrence is outside the supported date range');
  return { due: next, start };
}

export function inbox(board: Board, user: string) {
  const all = (board.inboxes ??= []);
  const current = all.find((entry) => entry.user === user);
  if (current) return current;
  const entry = { user, watching: [] as number[], unread: [] as number[] };
  all.push(entry);
  return entry;
}

// Store history offsets, never copies of comments or files. Avoid turning
// personal reads into board edits that would invalidate other open editors.
export function notify(board: Board, from: number, members: string[]) {
  if (board.inboxes) board.inboxes = board.inboxes.filter((entry) => members.includes(entry.user));
  const items = new Map(board.issues.map((i) => [i.number, i]));
  for (let index = from; index < board.history.length; index++) {
    const event = board.history[index]!;
    const item = event.issue && items.get(event.issue);
    if (!item) continue;
    const audience = new Set([item.assignee, item.reporter]);
    for (const row of board.inboxes ?? []) if (row.watching.includes(item.number)) audience.add(row.user);
    for (const user of audience) {
      if (!user || user === event.by || !members.includes(user)) continue;
      const entry = inbox(board, user);
      entry.unread.push(index);
      if (entry.unread.length > 100) entry.unread.shift();
    }
  }
}
