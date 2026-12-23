import { boundedHABytes, sharedHomeAssistant } from '../../../ha.ts';
import { badRequest, forbidden, notFound } from '../../../lib/http.ts';
import { exactKeys } from '../../../lib/restore.ts';
import { rasterInfo } from '../artwork.ts';
import { readSettings } from '../settings.ts';
import { panelTonight } from '../tonight.ts';
import type { TogetherContext } from './core.ts';

type Title = { id: string; title: string };
type Vote = Title & { by: string; choice: 'yes' | 'pass' };
type List = { suggestions: Title[]; votes: Vote[] };
type Film = Title & {
  year?: number;
  minutes?: number;
  summary?: string;
  progress?: number;
  hasPoster?: boolean;
  ticks?: number;
};
type Source = { url: string; key: string; user: string };
type Launch = { at: number; message: string };
type Library = {
  source: Source;
  next: number;
  pending: boolean;
  status: 'loading' | 'online' | 'offline' | 'stale';
  films: Film[];
  resume: Film[];
  launch?: Launch;
};

// The database owns explicit suggestions and personal votes. No sync writes,
// poster bytes, service URLs, playback history or tokens go into the export.
const libraries = new WeakMap<TogetherContext['db'], Library>();
const MAX_TITLES = 100;
const MAX_VOTES = 2_000;
const GUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const clean = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max
    && value.trim() === value && value.isWellFormed() && !/[\x00-\x1f\x7f]/.test(value);

export function validate(value: unknown): boolean {
  if (!record(value) || !exactKeys(value, ['suggestions', 'votes'])
    || !Array.isArray(value.suggestions) || value.suggestions.length > MAX_TITLES
    || !Array.isArray(value.votes) || value.votes.length > MAX_VOTES) return false;
  const titles = new Map<string, string>();
  const votes = new Set<string>();
  for (const item of value.suggestions) {
    if (!record(item) || !exactKeys(item, ['id', 'title']) || typeof item.id !== 'string'
      || !/^local-[a-f0-9]{32}$/.test(item.id) || titles.has(item.id) || !clean(item.title, 180)) return false;
    titles.set(item.id, item.title);
  }
  for (const item of value.votes) {
    if (!record(item) || !exactKeys(item, ['id', 'title', 'by', 'choice'])
      || !clean(item.by, 40) || !clean(item.title, 180) || typeof item.id !== 'string'
      || (!GUID.test(item.id) && titles.get(item.id) !== item.title)
      || (item.choice !== 'yes' && item.choice !== 'pass')) return false;
    const key = item.by + ':' + item.id;
    if (votes.has(key)) return false;
    votes.add(key);
  }
  return true;
}

function baseUrl(value: unknown) {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password && !url.search && !url.hash) {
      return url.href.replace(/\/+$/, '');
    }
  } catch { /* Incomplete local setup. */ }
}

function source(): Source | null {
  const url = baseUrl(process.env.BURROW_JELLYFIN_URL);
  const key = process.env.BURROW_JELLYFIN_KEY?.trim();
  const user = process.env.BURROW_JELLYFIN_USER?.trim();
  return url && key && /^[\w.-]{1,200}$/.test(key) && user && GUID.test(user) ? { url, key, user } : null;
}

async function jellyfin(src: Source, path: string, method = 'GET') {
  const response = await fetch(src.url + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(4_000),
    headers: {
      Authorization: 'MediaBrowser Client="Hearth", Device="Hearth", DeviceId="hearth-together", Version="1", Token="' + src.key + '"',
    },
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Jellyfin unavailable');
  }
  return response;
}

async function query(src: Source, path: string): Promise<unknown> {
  const bytes = await boundedHABytes(await jellyfin(src, path), 2 * 1024 * 1024);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function movies(src: Source, resume: boolean): Promise<Film[]> {
  const params = new URLSearchParams({
    userId: src.user, includeItemTypes: 'Movie', fields: 'Overview',
    enableUserData: 'true', limit: resume ? '8' : '80',
    ...(!resume && { recursive: 'true', isPlayed: 'false', sortBy: 'DateCreated', sortOrder: 'Descending' }),
  });
  const body = await query(src, (resume ? '/UserItems/Resume?' : '/Items?') + params);
  if (!record(body) || !Array.isArray(body.Items)) throw new Error('Missing Jellyfin items');
  const result: Film[] = [];
  for (const row of body.Items.slice(0, resume ? 8 : 80)) {
    if (!record(row) || row.Type !== 'Movie' || typeof row.Id !== 'string' || !GUID.test(row.Id)
      || !clean(row.Name, 180)) continue;
    const position = record(row.UserData) ? row.UserData.PlaybackPositionTicks : 0;
    const ticks = typeof position === 'number' && Number.isSafeInteger(position) && position > 0 ? position : 0;
    const time = typeof row.RunTimeTicks === 'number' && Number.isSafeInteger(row.RunTimeTicks)
      && row.RunTimeTicks > 0 ? row.RunTimeTicks : 0;
    result.push({
      id: row.Id, title: row.Name, ticks,
      year: typeof row.ProductionYear === 'number' && Number.isInteger(row.ProductionYear) ? row.ProductionYear : undefined,
      minutes: time ? Math.round(time / 600_000_000) : undefined,
      summary: typeof row.Overview === 'string' ? row.Overview.slice(0, 240).toWellFormed() : undefined,
      progress: time && ticks ? Math.min(99, Math.round(ticks * 100 / time)) : undefined,
      hasPoster: record(row.ImageTags) && !!row.ImageTags.Primary,
    });
  }
  return result;
}

// Reads return immediately and share the refresh between both phones. A
// change in account or token drops the previous profile's cache entirely.
function catalog(ctx: TogetherContext): Library | undefined {
  const src = source();
  if (!src) {
    libraries.delete(ctx.db);
    return;
  }
  const old = libraries.get(ctx.db);
  const entry: Library = old && old.source.url === src.url && old.source.key === src.key && old.source.user === src.user
    ? old : { source: src, films: [], resume: [], status: 'loading', pending: false, next: 0 };
  libraries.set(ctx.db, entry);
  if (!entry.pending && ctx.now >= entry.next) {
    entry.pending = true;
    void Promise.all([movies(src, false), movies(src, true)]).then(([films, resume]) => {
      entry.films = films;
      entry.resume = resume;
      entry.status = 'online';
      entry.next = ctx.now + 120_000;
    }).catch(() => {
      entry.status = entry.films.length || entry.resume.length ? 'stale' : 'offline';
      entry.next = ctx.now + 30_000;
    }).finally(() => { entry.pending = false; });
  }
  return entry;
}

function playable(library: Library | undefined, id: unknown) {
  return library?.resume.find(item => item.id === id) ?? library?.films.find(item => item.id === id);
}

export async function poster(ctx: TogetherContext, id: string): Promise<Response> {
  if (ctx.wall || !ctx.me) throw forbidden();
  const library = catalog(ctx);
  if (!library || !playable(library, id)?.hasPoster) throw notFound();
  try {
    const response = await jellyfin(library.source, '/Items/' + id + '/Images/Primary?maxWidth=320&quality=85&format=Jpg');
    const bytes = await boundedHABytes(response, 768 * 1024);
    const info = rasterInfo(bytes);
    if (!info || response.headers.get('content-type')?.split(';')[0].trim() !== info.mime) throw notFound();
    return new Response(Buffer.from(bytes), { headers: {
      'content-type': info.mime, 'cache-control': 'private, max-age=120',
      'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'",
    } });
  } catch { throw notFound(); }
}

function matched(ctx: TogetherContext, list: List, id: string) {
  return ctx.people.every(person => list.votes.some(v => v.id === id && v.by === person.username && v.choice === 'yes'));
}

export function read(ctx: TogetherContext) {
  const library = catalog(ctx);
  const list = ctx.load<List>({ suggestions: [], votes: [] });
  const web = !ctx.wall && baseUrl(ctx.config.webUrl);
  const canPlay = !ctx.wall && clean(ctx.config.deviceId, 512) && library?.status === 'online';
  const mine = new Map(list.votes.filter(v => v.by === ctx.me?.username).map(v => [v.id, v.choice]));
  const collections = ctx.people.map(person => new Set(list.votes.filter(v =>
    v.by === person.username && v.choice === 'yes').map(v => v.id)));
  const view = ({ id, title }: Title) => {
    const film = playable(library, id);
    return {
      id, title: film?.title ?? title, year: film?.year, minutes: film?.minutes,
      summary: film?.summary, progress: film?.progress, poster: !ctx.wall && !!film?.hasPoster,
      play: canPlay && !!film, link: web && film ? web + '/web/index.html#!/details?id=' + id : undefined,
      local: id.startsWith('local-'), mine: ctx.wall ? undefined : mine.get(id),
      match: collections.every(ids => ids.has(id)),
    };
  };
  const picks = new Map<string, Title>();
  for (const item of [...list.suggestions, ...library?.films ?? [], ...library?.resume ?? []]) picks.set(item.id, item);
  // An older yes can still be withdrawn after a movie leaves the recent shelf.
  // A one-sided vote must never add a title to the other person's list.
  for (const vote of list.votes) {
    if (!picks.has(vote.id) && vote.choice === 'yes'
      && (vote.by === ctx.me?.username || collections.every(ids => ids.has(vote.id)))) picks.set(vote.id, vote);
  }
  const cards = Array.from(picks.values(), view);
  const launch = library?.launch;
  return {
    jellyfin: library?.status ?? 'off' as const,
    latest: panelTonight(new Date(ctx.now), readSettings(ctx.db))?.items ?? [],
    resume: (library?.resume ?? []).map(view),
    picks: ctx.wall ? [] : cards.filter(item => !item.match),
    matches: cards.filter(item => item.match),
    autoPlay: canPlay && ctx.config.autoPlayOnMatch === true,
    launch: !ctx.wall && launch && ctx.now - launch.at < 60_000 ? launch.message : undefined,
  };
}

// Only the configured device running the shared profile can be targeted. No
// session IDs, destinations, service names or positions are taken from the UI.
async function play(ctx: TogetherContext, entry: Library, film: Film) {
  if (entry.launch && ctx.now - entry.launch.at < 15_000) return;
  const launch = entry.launch = { at: ctx.now, message: 'Finding your TV…' };
  try {
    const rows = await query(entry.source, '/Sessions?controllableByUserId=' + entry.source.user);
    const session = Array.isArray(rows) && rows.find(row => record(row)
      && row.DeviceId === ctx.config.deviceId && typeof row.UserId === 'string'
      && row.UserId.replaceAll('-', '').toLowerCase() === entry.source.user.replaceAll('-', '').toLowerCase()
      && row.SupportsRemoteControl === true && typeof row.Id === 'string' && /^[\w-]{1,128}$/.test(row.Id));
    if (!session) {
      launch.message = 'Open Jellyfin on the configured TV with your shared profile, then try again.';
      return;
    }
    const params = new URLSearchParams({
      playCommand: 'PlayNow', itemIds: film.id, startPositionTicks: String(film.ticks ?? 0),
    });
    const response = await jellyfin(entry.source, '/Sessions/' + session.Id + '/Playing?' + params, 'POST');
    await response.body?.cancel();
    launch.message = 'Sent to your TV.';
  } catch {
    launch.message = 'Jellyfin could not confirm playback. Check the TV before trying again.';
    return;
  }
  if (ctx.config.movieEvent === true) {
    const sent = await sharedHomeAssistant(AbortSignal.timeout(3_000)).then(client =>
      client?.fireEvent('burrow_movie_started', { item_id: film.id })).catch(() => false);
    if (!sent) launch.message = 'Sent to your TV. Home Assistant did not confirm the lighting cue.';
  }
}

export async function act(ctx: TogetherContext, action: string, body: Record<string, unknown>) {
  if (!ctx.me || ctx.wall) throw forbidden();
  const list = ctx.load<List>({ suggestions: [], votes: [] });
  const by = ctx.me.username;
  if (action === 'add') {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!clean(title, 180)) throw badRequest('Give the movie a title of up to 180 characters.');
    if (list.suggestions.length >= MAX_TITLES) throw badRequest('Remove a suggestion before adding another.');
    if (list.suggestions.some(item => item.title.toLowerCase() === title.toLowerCase())) throw badRequest('Already on the list.');
    list.suggestions.unshift({ id: 'local-' + crypto.randomUUID().replaceAll('-', ''), title });
    ctx.save(list);
    return;
  }
  const library = catalog(ctx);
  const film = playable(library, body.id);
  const local = list.suggestions.find(item => item.id === body.id);
  if (action === 'remove' && local) {
    list.suggestions = list.suggestions.filter(item => item.id !== local.id);
    list.votes = list.votes.filter(v => v.id !== local.id);
    ctx.save(list);
    return;
  }
  const ready = library?.status === 'online' && clean(ctx.config.deviceId, 512);
  if (action === 'play' && film && ready && library) return play(ctx, library, film);
  const item = film ?? local ?? list.votes.find(v => v.id === body.id && v.by === by);
  const choice = body.choice;
  if (action !== 'vote' || !item || (choice !== 'yes' && choice !== 'pass' && choice !== 'undo')) {
    throw badRequest('Choose a movie on your list.');
  }
  const wasMatch = matched(ctx, list, item.id);
  list.votes = list.votes.filter(v => v.id !== item.id || v.by !== by);
  if (choice !== 'undo') {
    if (list.votes.length >= MAX_VOTES) {
      const pass = list.votes.findIndex(v => v.choice === 'pass' && v.by === by);
      if (pass < 0) throw badRequest('Clear an old vote first.');
      list.votes.splice(pass, 1);
    }
    list.votes.push({ id: item.id, title: item.title, by, choice });
  }
  ctx.save(list);
  if (film && ready && library && ctx.config.autoPlayOnMatch === true && !wasMatch && matched(ctx, list, item.id)) {
    await play(ctx, library, film);
  }
}
