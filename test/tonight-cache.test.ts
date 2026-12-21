import { afterEach, beforeEach, expect, test } from 'bun:test';
import { episodes, panelTonight, refreshTonight, setTonightFetch } from '../server/modules/map/tonight.ts';
import { tonightWhen } from '../client/src/wall/home/HouseCard.tsx';

const env = {
  BURROW_SONARR_URL: 'http://series.lan',
  BURROW_SONARR_KEY: 'series-key',
  BURROW_RADARR_URL: 'http://movies.lan',
  BURROW_RADARR_KEY: 'movies-key',
};
const original = new Map<string, string | undefined>();
beforeEach(() => {
  for (const [key, value] of Object.entries(env)) {
    original.set(key, process.env[key]);
    process.env[key] = value;
  }
});
afterEach(() => {
  setTonightFetch(null);
  for (const [key, value] of original) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test('New tonight keeps each unavailable provider’s list and honours successful empty results', async () => {
  let series = Response.json([{ title: 'Episode' }]);
  let movies = Response.json([{ title: 'Film', hasFile: true }]);
  setTonightFetch(async (url) => url.startsWith(env.BURROW_SONARR_URL) ? series : movies);
  const titles = () => panelTonight()!.items.map((i) => i.title);
  await refreshTonight();
  expect(titles()).toEqual(['Film', 'Episode']);

  series = new Response(null, { status: 503 });
  movies = Response.json([{ title: 'Sequel', hasFile: true }]);
  await refreshTonight();
  expect(titles()).toEqual(['Sequel', 'Episode']);

  series = Response.json([]);
  movies = Response.json({ error: 'temporarily unavailable' });
  await refreshTonight();
  expect(titles()).toEqual(['Sequel']);
});

test('switching addresses starts a fresh read and ignores a late reply from the old address', async () => {
  delete process.env.BURROW_RADARR_URL;
  const old = Promise.withResolvers<Response>();
  const saved = { sonarr_url: 'http://replacement.lan' };
  const hosts: string[] = [];
  setTonightFetch(async (url) => {
    hosts.push(new URL(url).hostname);
    return url.startsWith(env.BURROW_SONARR_URL) ? old.promise : Response.json([{ title: 'New' }]);
  });

  panelTonight();
  panelTonight(undefined, saved);
  await new Promise<void>((resolve) => setImmediate(resolve));
  old.resolve(Response.json([{ title: 'Old' }]));
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(hosts).toEqual(['series.lan', 'replacement.lan']);
  expect(panelTonight(undefined, saved)!.items.map((i) => i.title)).toEqual(['New']);
});

test('unparseable air times use the wall’s fallback label', () => {
  const [item] = episodes([{ title: 'Episode', airDateUtc: 'unknown' }]);
  expect(item.at).toBeNull();
  expect(tonightWhen(item)).toBe('today');
});
