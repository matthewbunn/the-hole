/** Shared albums keep references only. Immich remains the source for every photo and clip. */
import { badRequest, forbidden, notFound } from '../../../lib/http.ts';
import { rid } from '../../../lib/ids.ts';
import { exactKeys, validDay } from '../../../lib/restore.ts';
import { daysLeft, nextYearly } from '../../calendar/countdowns.ts';
import { dayOf } from '../../calendar/time.ts';
import { assetImageResponse } from '../../pensieve/bytes.ts';
import { assetInfo, immichConfig, videoPlayback } from '../../pensieve/immich.ts';
import { uuid, visible } from '../../pensieve/items.ts';
import type { TogetherContext } from './core.ts';

type Photo = { id: string; live: boolean };
type Item = { id: string; label: string; packedBy: string | null };
type Entry = { id: string; kind: 'milestone' | 'trip'; title: string; day: string; items: Item[]; photos: Photo[] };
type Birthday = { forUser: string; message: string; photos: Photo[] };
type State = { since: string | null; entries: Entry[]; cards: Birthday[] };

const MAX_ENTRIES = 100;
const MAX_PHOTOS = 24;
const MAX_ITEMS = 80;
const limited = (s: unknown, max: number): s is string =>
  typeof s === 'string' && s.length > 0 && s.length <= max && s.trim() === s && !/[\u0000-\u001f\u007f]/.test(s);
const fields = (v: unknown, keys: string): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && exactKeys(v as Record<string, unknown>, keys.split(' '));
const list = (v: unknown, max: number, key: string, check: (item: unknown) => boolean): boolean =>
  Array.isArray(v) && v.length <= max && v.every(check) && new Set(v.map(item => item[key])).size === v.length;
const photosOk = (photos: unknown) => list(photos, MAX_PHOTOS, 'id', p =>
  fields(p, 'id live') && typeof p.id === 'string' && uuid(p.id) === p.id && typeof p.live === 'boolean');

export function validate(value: unknown): value is State {
  return fields(value, 'since entries cards') && (value.since === null || validDay(value.since))
    && list(value.cards, 2, 'forUser', card => fields(card, 'forUser message photos')
      && limited(card.forUser, 40) && limited(card.message, 160) && photosOk(card.photos))
    && list(value.entries, MAX_ENTRIES, 'id', e => fields(e, 'id kind title day items photos')
      && limited(e.id, 40) && /^memory_[0-9a-f]{20}$/.test(e.id)
      && (e.kind === 'trip' || e.kind === 'milestone') && limited(e.title, 60) && validDay(e.day)
      && photosOk(e.photos) && list(e.items, e.kind === 'trip' ? MAX_ITEMS : 0, 'id', i => fields(i, 'id label packedBy')
        && limited(i.id, 40) && /^pack_[0-9a-f]{20}$/.test(i.id)
        && limited(i.label, 60) && (i.packedBy === null || limited(i.packedBy, 40))));
}

function state(ctx: TogetherContext) {
  return ctx.load<State>({ since: null, entries: [], cards: [] });
}

const photoAccess = (ctx: TogetherContext) => !ctx.wall || ctx.config.wallPhotos === true;

export function read(ctx: TogetherContext) {
  const { since, entries, cards } = state(ctx);
  const today = dayOf(ctx.now);
  const days = since && since <= today ? daysLeft(since, today) : null;
  const mount = ctx.wall ? '/api/panel/m/map/together/memories' : '/api/m/map/together/memories';
  const album = (photos: Photo[]) => photoAccess(ctx) ? photos.map(({ id, live }) =>
    ({ id, src: `${mount}/photo/${id}`, motion: live ? `${mount}/motion/${id}` : null })) : [];
  const timeline = entries.map(e => ({
    ...e, days: daysLeft(today, e.day), photos: album(e.photos),
    total: e.items.length, packed: e.items.filter(item => item.packedBy).length, items: ctx.wall ? [] : e.items,
  })).sort((a, b) => {
    // Upcoming dates first, then a reverse chronology of past events.
    if ((a.days < 0) !== (b.days < 0)) return a.days < 0 ? 1 : -1;
    return Math.abs(a.days) - Math.abs(b.days);
  });
  const next = timeline.find(e => e.kind === 'trip' && e.days >= 0);
  const trip = next ? { title: next.title, days: next.days, photo: next.photos[0]?.src ?? null } : null;
  const celebrations: { kind: 'birthday' | 'anniversary' | 'milestone'; title: string; message: string; photo: string | null }[] = [];
  const birthdayPhotos: ReturnType<typeof album> = [];
  for (const person of ctx.people) {
    if (!validDay(person.birthday) || nextYearly(today, person.birthday.slice(5)) !== today) continue;
    const card = cards.find(c => c.forUser === person.username);
    const photos = album(card?.photos ?? []);
    birthdayPhotos.push(...photos);
    celebrations.push({
      kind: 'birthday', title: `Happy birthday, ${person.name}!`,
      message: card?.message ?? 'Today is yours.', photo: photos[0]?.src ?? null,
    });
  }
  const anniversary = since ? nextYearly(today, since.slice(5)) : null;
  const onThisDay = timeline.filter(e => e.kind === 'milestone' && e.day <= today && nextYearly(today, e.day.slice(5)) === today);
  const photo = onThisDay.find(e => e.photos.length)?.photos[0]?.src ?? timeline.find(e => e.days <= 0 && e.photos.length)?.photos[0]?.src ?? null;
  if (days && anniversary === today) {
    celebrations.push({ kind: 'anniversary', title: 'Happy anniversary!', message: `${days.toLocaleString('en-US')} days together`, photo });
  } else if (days && days % 100 === 0) {
    celebrations.push({ kind: 'milestone', title: `${days.toLocaleString('en-US')} days together`, message: 'Another hundred days of us.', photo });
  }
  for (const e of onThisDay) {
    celebrations.push({ kind: 'milestone', title: e.title, message: e.days === 0 ? 'Today' : `On this day in ${e.day.slice(0, 4)}`, photo: e.photos[0]?.src ?? null });
  }
  const partner = ctx.me && ctx.people.find(p => p.username !== ctx.me!.username);
  const draft = cards.find(c => c.forUser === partner?.username);
  return {
    today, since, days, anniversary, trip, entries: timeline, celebration: celebrations.at(0) ?? null, celebrations, birthdayPhotos,
    connected: !!immichConfig(), photosEnabled: photoAccess(ctx),
    birthday: !ctx.wall && partner && validDay(partner.birthday) ? {
      name: partner.name, next: nextYearly(today, partner.birthday.slice(5)),
      message: draft?.message ?? '', photos: album(draft?.photos ?? []),
    } : null,
  };
}

function label(input: unknown, max = 60): string {
  const value = typeof input === 'string' ? input.trim().replace(/\s+/gu, ' ') : '';
  if (!limited(value, max)) throw badRequest(`Use 1 to ${max} characters.`);
  return value;
}

/** Only Immich can identify the moving half of the selected, visible image. */
async function lookup(id: string, signal?: AbortSignal) {
  const cfg = immichConfig();
  if (!cfg) return null;
  const asset = await assetInfo(cfg, id, signal).catch(() => null) as { id?: unknown; type?: string; livePhotoVideoId?: unknown } | null;
  if (!asset || uuid(asset.id) !== id || asset.type !== 'IMAGE' || !visible(asset)) return null;
  return { cfg, clip: uuid(asset.livePhotoVideoId) };
}

export async function act(ctx: TogetherContext, action: string, body: Record<string, unknown>) {
  if (ctx.wall || !ctx.me) throw forbidden();
  const partner = ctx.people.find(p => p.username !== ctx.me!.username);
  const id = uuid(body.photo);
  const selection = action === 'pin' && id ? await lookup(id) : null;
  // A second phone may have updated the album while Immich was answering.
  const value = state(ctx);
  const entry = value.entries.find(e => e.id === body.id);
  const card = value.cards.find(c => c.forUser === partner?.username);
  switch (action) {
    case 'since':
      if (body.day !== null && (!validDay(body.day) || body.day > dayOf(ctx.now))) throw badRequest('Pick a date up to today.');
      value.since = body.day;
      break;
    case 'entry': {
      if (!validDay(body.day) || (body.kind !== 'trip' && body.kind !== 'milestone')) throw badRequest('Choose a date and type.');
      const details = { title: label(body.title), day: body.day, kind: body.kind as Entry['kind'] };
      if (body.id !== undefined) {
        if (!entry || entry.kind !== body.kind) throw notFound();
        Object.assign(entry, details);
      } else {
        if (value.entries.length >= MAX_ENTRIES) throw badRequest('Your scrapbook holds up to 100 events.');
        value.entries.push({ ...details, id: rid('memory'), photos: [], items: [] });
      }
      break;
    }
    case 'remove':
      if (!entry) throw notFound();
      value.entries = value.entries.filter(e => e !== entry);
      break;
    case 'birthday': {
      if (!partner || !validDay(partner.birthday)) throw badRequest('Set a birthday in the family profile first.');
      value.cards = value.cards.filter(c => c.forUser === ctx.me!.username);
      if (body.message !== null) value.cards.push({ forUser: partner.username, message: label(body.message, 160), photos: card?.photos ?? [] });
      break;
    }
    case 'pin':
    case 'unpin': {
      const target = body.id === 'birthday' ? card : entry;
      if (!target || !id) throw badRequest('Choose a photo and a saved card.');
      if (action === 'unpin') {
        target.photos = target.photos.filter(p => p.id !== id);
      } else {
        if (!selection) throw badRequest('Check the Immich connection and select a visible photo.');
        if (target.photos.some(p => p.id === id)) return;
        if (target.photos.length >= MAX_PHOTOS) throw badRequest('Each album can hold 24 photos.');
        target.photos.push({ id, live: !!selection.clip });
      }
      break;
    }
    case 'item':
    case 'pack':
    case 'drop': {
      if (!entry || entry.kind !== 'trip') throw notFound('Choose a trip.');
      if (action === 'item') {
        if (entry.items.length >= MAX_ITEMS) throw badRequest('Packing lists can hold 80 items.');
        entry.items.push({ id: rid('pack'), label: label(body.label), packedBy: null });
      } else {
        const item = entry.items.find(i => i.id === body.item);
        if (!item) throw notFound('Choose a packing item.');
        if (action === 'drop') entry.items = entry.items.filter(i => i !== item);
        else {
          if (typeof body.packed !== 'boolean') throw badRequest('Choose packed or unpacked.');
          item.packedBy = body.packed ? (item.packedBy ?? ctx.me.username) : null;
        }
      }
      break;
    }
    default: throw badRequest('Unknown scrapbook action.');
  }
  ctx.save(value);
}

/** Restrict both preview and video to photos actually visible to this viewer right now. */
export async function media(ctx: TogetherContext, kind: string, rawId: string, req: Request): Promise<Response> {
  const id = uuid(rawId);
  if (!id || !photoAccess(ctx) || req.method !== 'GET' || (kind !== 'photo' && kind !== 'motion')) throw notFound();
  const view = read(ctx);
  const pinned = view.entries.some(e => e.photos.some(p => p.id === id))
    || view.birthday?.photos.some(p => p.id === id)
    || view.birthdayPhotos.some(p => p.id === id);
  if (!pinned) throw notFound();
  if (kind === 'photo') {
    const response = await assetImageResponse(ctx.db, id, 'preview', req.signal, { wall: true });
    response.headers.set('cache-control', 'private, no-store');
    return response;
  }
  const selection = await lookup(id, req.signal);
  if (!selection?.clip) throw notFound();
  const range = req.headers.get('range');
  const validRange = range && /^bytes=(\d+-\d*|-\d+)$/.test(range) ? range : null;
  let video: Response;
  try { video = await videoPlayback(selection.cfg, selection.clip, validRange, req.signal); } catch { throw notFound(); }
  const type = video.headers.get('content-type') ?? '';
  if (![200, 206].includes(video.status) || !/^video\/[a-z0-9.+-]+$/i.test(type)) {
    await video.body?.cancel().catch(() => {});
    throw notFound();
  }
  const headers = new Headers({ 'content-type': type, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  for (const name of ['content-length', 'content-range', 'accept-ranges']) {
    const value = video.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(video.body, { status: video.status, headers });
}
