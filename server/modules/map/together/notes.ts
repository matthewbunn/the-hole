import { sharedHomeAssistant } from '../../../ha.ts';
import { badRequest, forbidden, notFound, tooMany } from '../../../lib/http.ts';
import { rid } from '../../../lib/ids.ts';
import { classifyMedia } from '../../../media.ts';
import { inkPoints } from '../../owlery/ink.ts';
import { MAX_STATE_BYTES, type TogetherContext } from './core.ts';

// Keep private recordings out of the shared /media library. Only the authenticated
// note detail route ever returns a recording, a drawing, or the body of a note.
type Stroke = { p: [number, number][] };
type Note = {
  id: string;
  from: string;
  to: string;
  created: number;
  when: 'now' | 'time' | 'arrival';
  due: number | null;
  delivered: number | null;
  seen: boolean;
  heart: boolean;
  text: string;
  strokes: Stroke[];
  audio: string | null;
};

const MAX_NOTES = 250;
const MAX_VOICE = 512 * 1024;
const YEAR = 366 * 86_400_000;

function fits(notes: Note[]) {
  // Leave room for future delivery timestamps even when the last send fills the mailbox.
  return Buffer.byteLength(JSON.stringify(notes)) + 12 * notes.filter(n => n.delivered === null).length <= MAX_STATE_BYTES;
}

function drawing(strokes: unknown): Stroke[] {
  if (!Array.isArray(strokes) || JSON.stringify(strokes).length > 100 * 1024) {
    throw badRequest('Please shorten the drawing.');
  }
  return strokes.map((s) => ({ p: inkPoints(s?.p) }));
}

function voiceMime(audio: unknown): string | null {
  if (audio === null) return null;
  if (typeof audio === 'string' && audio.length <= 4 * Math.ceil(MAX_VOICE / 3)) {
    const bytes = Buffer.from(audio, 'base64');
    if (bytes.length >= 16 && bytes.length <= MAX_VOICE && bytes.toString('base64') === audio) {
      const media = classifyMedia(bytes);
      if (media?.kind === 'audio') return media.mime;
    }
  }
  throw badRequest('Please record a shorter voice message in a supported audio format.');
}

function timestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 8.64e15;
}

function content(n: Pick<Note, 'text' | 'strokes' | 'audio' | 'heart'>): boolean {
  return typeof n.text === 'string' && n.text.length <= 1000 && n.text === n.text.trim()
    && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(n.text)
    && typeof n.heart === 'boolean'
    && (n.heart ? !n.text && !n.strokes.length && !n.audio : !!(n.text || n.strokes.length || n.audio));
}

/** Old or edited backups must pass the same media and delivery rules as new notes. */
export function validate(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > MAX_NOTES) return false;
  const ids = new Set<string>();
  try {
    return value.every((n: Note) => {
      if (!n || Object.keys(n).length !== 12 || typeof n.id !== 'string' || !/^love_[a-f0-9]{20}$/.test(n.id) || ids.has(n.id)) return false;
      ids.add(n.id);
      const scheduled = n.when === 'time';
      return typeof n.from === 'string' && !!n.from && typeof n.to === 'string' && !!n.to && n.to !== n.from
        && timestamp(n.created) && ['now', 'arrival', 'time'].includes(n.when)
        && (scheduled ? timestamp(n.due) && n.due > n.created && n.due <= n.created + YEAR : n.due === null)
        && (n.delivered === null
          ? n.when !== 'now' && !n.seen
          : timestamp(n.delivered) && n.delivered >= (n.due ?? n.created))
        && typeof n.seen === 'boolean' && (!n.heart || n.when === 'now')
        && JSON.stringify(drawing(n.strokes)) === JSON.stringify(n.strokes)
        && (n.audio === null || !!voiceMime(n.audio)) && content(n);
    }) && fits(value);
  } catch {
    return false;
  }
}

function forPair(ctx: TogetherContext, note: Note): boolean {
  return ctx.people.some((p) => p.username === note.from) && ctx.people.some((p) => p.username === note.to);
}

function visible(ctx: TogetherContext, note: Note): boolean {
  return !ctx.wall && forPair(ctx, note) && (ctx.me?.username === note.from
    || (ctx.me?.username === note.to && note.delivered !== null));
}

function find(ctx: TogetherContext, notes: Note[], id: unknown): Note {
  const note = notes.find((n) => n.id === id);
  if (!note || !visible(ctx, note)) throw notFound('No such note.');
  return note;
}

export function read(ctx: TogetherContext) {
  const notes = ctx.load<Note[]>([]).filter((note) => forPair(ctx, note));
  return {
    unread: notes.filter((n) => n.delivered !== null && !n.seen && (ctx.wall || ctx.me?.username === n.to)).length,
    canNotify: !ctx.wall && ctx.config.notify === true,
    canPrint: !ctx.wall && ctx.config.print === true,
    notes: notes.filter((note) => visible(ctx, note))
      .sort((a, b) => (b.delivered ?? b.created) - (a.delivered ?? a.created))
      .map(({ id, from, to, when, created, due, delivered, seen, heart, strokes, audio }) =>
        ({ id, from, to, when, created, due, delivered, seen, heart, drawing: !!strokes.length, voice: !!audio })),
  };
}

export function detail(ctx: TogetherContext, id: string) {
  const { text, strokes, audio } = find(ctx, ctx.load<Note[]>([]), id);
  return { text, strokes, audio, mime: voiceMime(audio) };
}

async function event(name: string, payload: Record<string, string | boolean>): Promise<boolean> {
  try {
    const ha = await sharedHomeAssistant(AbortSignal.timeout(2000));
    return !!ha && await ha.fireEvent(name, payload);
  } catch {
    return false;
  }
}

function notify(ctx: TogetherContext, note: Note): void {
  if (ctx.config.notify !== true) return;
  // The inbox is authoritative. Home Assistant only gets a best-effort signal,
  // never message content, and a failed alert cannot duplicate a delivery.
  void event('burrow_love_note', { sender: note.from, recipient: note.to, heart: note.heart });
}

/** Run after the presence check. The wall and inbox only observe delivery. */
export function tick(ctx: TogetherContext, arrivals: string[]): void {
  const notes = ctx.load<Note[]>([]);
  const ready = notes.filter((n) => forPair(ctx, n) && n.delivered === null && ctx.now >= n.created &&
    (n.when === 'arrival' ? arrivals.includes(n.to) : n.due !== null && n.due <= ctx.now));
  if (!ready.length) return;
  for (const note of ready) note.delivered = ctx.now;
  ctx.save(notes);
  for (const note of ready) notify(ctx, note);
}

function compose(ctx: TogetherContext, from: string, heart: boolean, body: Record<string, unknown>): Note {
  const partner = ctx.people.find((p) => p.username !== from);
  if (!partner) throw forbidden();
  const when = heart ? 'now' : body.when ?? 'now';
  if (when !== 'now' && when !== 'arrival' && when !== 'time') throw badRequest('Choose a delivery time.');
  const due = when === 'time' ? body.due : null;
  if (when === 'time' && (!timestamp(due) || due <= ctx.now || due > ctx.now + YEAR)) {
    throw badRequest('Pick a future delivery time within one year.');
  }
  const audio = heart ? null : body.audio ?? null;
  voiceMime(audio);
  const note: Note = {
    id: rid('love'), from, to: partner.username, created: ctx.now, when,
    due: typeof due === 'number' ? due : null, delivered: when === 'now' ? ctx.now : null, seen: false,
    heart, text: !heart && typeof body.text === 'string' ? body.text.trim() : '',
    strokes: heart ? [] : drawing(body.strokes ?? []),
    audio: typeof audio === 'string' ? audio : null,
  };
  if (!content(note)) throw badRequest('Add a message of up to 1,000 characters, a drawing, or a recording.');
  return note;
}

export async function act(ctx: TogetherContext, action: string, body: Record<string, unknown>) {
  const me = ctx.me?.username;
  if (ctx.wall || !me || !ctx.people.some((p) => p.username === me)) throw forbidden();
  const notes = ctx.load<Note[]>([]);
  switch (action) {
    case 'send':
    case 'heart': {
      if (notes.length >= MAX_NOTES) throw badRequest('This mailbox is full. Delete an old note to make room.');
      if (notes.filter((n) => n.from === me && n.created > ctx.now - 60_000).length >= 10) {
        throw tooMany('Please wait a minute before sending another note.');
      }
      const note = compose(ctx, me, action === 'heart', body);
      notes.unshift(note);
      if (!fits(notes)) throw badRequest('This mailbox is full. Delete an old note to make room.');
      ctx.save(notes);
      if (note.delivered !== null) notify(ctx, note);
      return;
    }
    case 'open': {
      const note = find(ctx, notes, body.id);
      if (note.to !== me) throw forbidden();
      note.seen = true;
      ctx.save(notes);
      return;
    }
    case 'delete': {
      const note = find(ctx, notes, body.id);
      ctx.save(notes.filter((n) => n !== note));
      return;
    }
    case 'print': {
      const note = find(ctx, notes, body.id);
      if (ctx.config.print !== true || note.delivered === null || note.to !== me) throw forbidden();
      if (!note.heart && !note.text && !note.strokes.length) throw badRequest('A voice message has no printable text or drawing.');
      const ok = await event('burrow_print_note', {
        sender: note.from, recipient: note.to, text: note.heart ? '♥' : note.text, strokes: JSON.stringify(note.strokes),
      });
      if (!ok) throw badRequest('Home Assistant did not confirm the print request.');
      return;
    }
    default:
      throw badRequest('Unknown note action.');
  }
}
