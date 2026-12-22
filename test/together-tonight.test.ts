import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { configureHomeAssistant, HomeAssistantClient } from '../server/ha.ts';
import { refreshTonight, setTonightFetch } from '../server/modules/map/tonight.ts';
import type { TogetherContext } from '../server/modules/map/together/core.ts';
import { act, poster, read, validate } from '../server/modules/map/together/tonight.ts';

const keys = ['BURROW_JELLYFIN_URL', 'BURROW_JELLYFIN_USER', 'BURROW_JELLYFIN_KEY',
  'BURROW_SONARR_URL', 'BURROW_SONARR_KEY', 'BURROW_RADARR_URL', 'BURROW_RADARR_KEY'];
const saved = new Map<string, string | undefined>();
const people = ['a', 'b'].map(username => ({ username, id: username, name: username, glyph: '', birthday: null }));
let db: Database;
let state: unknown;
const ctx = (who = 0, config: Record<string, unknown> = {}): TogetherContext => ({
  db, people, me: people[who] ?? null, now: Date.now(), config, wall: who === 2,
  load: <T>(fallback: T) => structuredClone((state ?? fallback) as T),
  save: data => { expect(validate(data)).toBe(true); state = structuredClone(data); },
});

beforeEach(() => {
  for (const key of keys) { saved.set(key, process.env[key]); delete process.env[key]; }
  db = new Database(':memory:');
  state = undefined;
});
afterEach(() => {
  configureHomeAssistant(null);
  setTonightFetch(null);
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  db.close();
});

test('manual suggestions work offline, hide one-sided votes and allow withdrawing a match', async () => {
  const a = ctx(), b = ctx(1), wall = ctx(2);
  await act(a, 'add', { title: '  A night at the fair  ' });
  const { id } = read(b).picks[0];
  expect(read(b).picks[0].title).toBe('A night at the fair');
  expect(read(wall).picks).toEqual([]);
  const before = read(b);
  await act(a, 'vote', { id, choice: 'yes', by: 'b' });
  expect(read(a).picks[0].mine).toBe('yes');
  expect(read(b)).toEqual(before);
  await act(b, 'vote', { id, choice: 'pass' });
  expect(read(a).matches).toEqual([]);
  await act(b, 'vote', { id, choice: 'yes' });
  expect(read(a).matches.map(item => item.id)).toEqual([id]);
  expect(read(wall).matches[0].mine).toBeUndefined();
  await act(a, 'vote', { id, choice: 'undo' });
  expect(read(b).matches).toEqual([]);
  await act(a, 'remove', { id });
  expect(state).toEqual({ suggestions: [], votes: [] });
});

test('a wall, a broken backup, invalid votes and untrusted playback commands are refused', async () => {
  await expect(act(ctx(2), 'add', { title: 'x' })).rejects.toThrow();
  await expect(act(ctx(), 'play', { id: '../', deviceId: 'phone' })).rejects.toThrow();
  await expect(act(ctx(), 'add', { title: '\n' })).rejects.toThrow();
  await expect(act(ctx(), 'vote', { id: 'missing', choice: 'yes' })).rejects.toThrow();
  expect(state).toBeUndefined();
  expect(validate({ suggestions: [{ id: 'local-x', title: 'x' }], votes: [] })).toBe(false);
  expect(validate({ suggestions: [], votes: [], url: 'extra' })).toBe(false);
  const vote = { id: 'f'.repeat(32), title: 'x', by: 'a', choice: 'yes' };
  expect(validate({ suggestions: [], votes: [vote, vote] })).toBe(false);
  expect(validate({ suggestions: [], votes: [{ ...vote, choice: 'invalid' }] })).toBe(false);
});

test('the existing Sonarr / Radarr cache supplies ready movies and episode details', async () => {
  process.env.BURROW_SONARR_URL = 'http://series.lan';
  process.env.BURROW_RADARR_URL = 'http://movies.lan';
  process.env.BURROW_SONARR_KEY = process.env.BURROW_RADARR_KEY = 'local';
  setTonightFetch(async url => Response.json(url.includes('series.lan')
    ? [{ series: { title: 'Adventure' }, seasonNumber: 2, episodeNumber: 7, hasFile: false }]
    : [{ title: 'Spring', hasFile: true }]));
  await refreshTonight();
  expect(read(ctx()).latest.map(item => [item.title, item.sub])).toEqual([['Spring', null], ['Adventure', 'S2 E7']]);
  expect(state).toBeUndefined();
});

const user = 'a'.repeat(32), movie = 'b'.repeat(32), resumed = 'c'.repeat(32);
const token = 'only-in-headers';
function provider() {
  const requests: Request[] = [];
  const settings = { up: true, wrongUser: false, validImage: true };
  const server = Bun.serve({
    port: 0, hostname: '127.0.0.1',
    fetch(req) {
      requests.push(req.clone());
      const path = new URL(req.url).pathname;
      if (!settings.up) return new Response(null, { status: 503 });
      if (path === '/media/Items') return Response.json({ Items: [
        { Id: movie, Type: 'Movie', Name: 'Lighthouse', ProductionYear: 2025, ImageTags: { Primary: 'abc' } },
        { Id: 'bad', Type: 'Movie', Name: 'Bad ID' },
        { Id: 'd'.repeat(32), Type: 'Episode', Name: 'Wrong type' },
      ] });
      if (path === '/media/UserItems/Resume') return Response.json({ Items: [{
        Id: resumed, Type: 'Movie', Name: 'Caravan', RunTimeTicks: 60_000_000_000,
        UserData: { PlaybackPositionTicks: 30_000_000_000 },
      }] });
      if (path === '/media/Items/' + movie + '/Images/Primary') return new Response(
        settings.validImage ? Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a5kAAAAASUVORK5CYII=', 'base64') : '<svg/>',
        { headers: { 'content-type': 'image/png' } });
      if (path === '/media/Sessions') return Response.json([
        { Id: 'other', DeviceId: 'phone', UserId: user, SupportsRemoteControl: true },
        { Id: 'right', DeviceId: 'tv', UserId: settings.wrongUser ? 'another' : user, SupportsRemoteControl: true },
      ]);
      if (path === '/media/Sessions/right/Playing') return new Response(null, { status: 204 });
      return new Response(null, { status: 404 });
    },
  });
  process.env.BURROW_JELLYFIN_URL = server.url.origin + '/media/';
  process.env.BURROW_JELLYFIN_USER = user;
  process.env.BURROW_JELLYFIN_KEY = token;
  return { server, requests, settings };
}
async function waitFor(ctx: TogetherContext, status: ReturnType<typeof read>['jellyfin']) {
  for (let tries = 0; tries < 100 && read(ctx).jellyfin !== status; tries++) await Bun.sleep(5);
  expect(read(ctx).jellyfin).toBe(status);
}

test('Jellyfin reads share one refresh, with filtered posters, resume progress and stale data fallback', async () => {
  const { server, requests, settings } = provider();
  try {
    const a = ctx(0, { webUrl: 'https://tv.example.org' });
    expect(read(a).jellyfin).toBe('loading');
    await waitFor(a, 'online');
    const view = read(a);
    expect(view.picks.map(c => c.title)).toEqual(['Lighthouse', 'Caravan']);
    expect(view.resume[0].progress).toBe(50);
    expect(view.resume[0].minutes).toBe(100);
    expect(view.resume[0].link).toBe('https://tv.example.org/web/index.html#!/details?id=' + resumed);
    expect(JSON.stringify(view)).not.toContain(token);
    expect(state).toBeUndefined();
    expect(requests).toHaveLength(2);
    await expect(poster(ctx(2), movie)).rejects.toThrow();
    await expect(poster(a, '../../')).rejects.toThrow();
    expect((await poster(a, movie)).headers.get('content-type')).toBe('image/png');
    settings.validImage = false;
    await expect(poster(a, movie)).rejects.toThrow();
    expect(requests.every(req => !req.url.includes(token) && req.headers.get('authorization')?.includes(token))).toBe(true);
    settings.up = false;
    a.now += 121_000;
    await waitFor(a, 'stale');
    expect(read(a).resume[0].progress).toBe(50);
    process.env.BURROW_JELLYFIN_USER = 'e'.repeat(32);
    await waitFor(a, 'offline');
    expect(read(a).resume).toEqual([]);
  } finally { server.stop(true); }
});

test('only a new match triggers opted-in playback, followed by the HA lighting cue', async () => {
  const { server, requests, settings } = provider();
  try {
    const events: string[] = [];
    configureHomeAssistant(new HomeAssistantClient('http://example.test', 'private', {
      fetch: (async (url: string) => { events.push(String(url)); return Response.json({}); }) as typeof fetch,
    }));
    const config = { deviceId: 'tv', autoPlayOnMatch: true, movieEvent: true };
    const a = ctx(0, config), b = ctx(1, config);
    await waitFor(a, 'online');
    const posts = () => requests.filter(req => req.method === 'POST');
    await act(a, 'vote', { id: movie, choice: 'yes' });
    expect(posts()).toHaveLength(0);
    await act(b, 'vote', { id: movie, choice: 'yes' });
    expect(posts()).toHaveLength(1);
    expect(posts()[0].url).toContain('/Sessions/right/Playing?playCommand=PlayNow&itemIds=' + movie);
    expect(events).toEqual(['http://example.test/api/events/burrow_movie_started']);
    b.now += 16_000;
    await act(b, 'vote', { id: movie, choice: 'yes' });
    expect(posts()).toHaveLength(1);
    await act(b, 'play', { id: resumed, deviceId: 'phone', ticks: 0 });
    expect(posts()[1].url).toContain('startPositionTicks=30000000000');
    settings.wrongUser = true;
    b.now += 16_000;
    await act(b, 'play', { id: movie });
    expect(read(b).launch).toContain('shared profile');
    expect(posts()).toHaveLength(2);
    expect(events).toHaveLength(2);
  } finally { server.stop(true); }
});
