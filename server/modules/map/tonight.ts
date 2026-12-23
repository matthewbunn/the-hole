/**
 * "New tonight" on the wall: what Sonarr and Radarr have for the house today.
 *
 *   BURROW_SONARR_URL=http://sonarr.lan:8989   BURROW_SONARR_KEY=...
 *   BURROW_RADARR_URL=http://radarr.lan:7878   BURROW_RADARR_KEY=...
 *
 * Either one alone is fine. With neither set, the lane says nothing and the
 * house card shows its other half. Read-only: only GET /api/v3/calendar is ever
 * asked, with the key in the X-Api-Key header (never in the URL).
 *
 * Episodes that aired in the last 20 hours or air in the next 12 show their
 * air time, or "ready" once the file is in. Movies whose digital or physical
 * release fell in the last three days show once their file is in. The answer
 * is kept for ten minutes; a failed read keeps the last good list.
 */

/** The lane switch (server/lib/lane-seams.ts). */
export const READY: boolean = true;

export type TonightItem = {
  kind: 'episode' | 'movie';
  title: string;
  /** "S2 E4" for an episode; null for a movie. */
  sub: string | null;
  /** Air time (episodes); null for movies. */
  at: string | null;
  ready: boolean;
};
export type TonightBlock = { items: TonightItem[] };

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
type Arr = { url: string; key: string };
const PROVIDERS = ['SONARR', 'RADARR'] as const;
type Provider = (typeof PROVIDERS)[number];
type CachedCalendar = { url: string; at: number; items: TonightItem[]; inflight: Promise<void> | null };

const REFRESH_MS = 10 * 60_000;
const TIMEOUT_MS = 8_000;
const MAX_ITEMS = 5;

let fetcher: Fetch = (url, init) => fetch(url, init);
const cache = new Map<Provider, CachedCalendar>();

/** Addresses saved from the wall's settings menu win over .env (the keys always come from .env). */
let urlOverride: { sonarr_url?: string; radarr_url?: string } = {};

function arr(prefix: Provider): Arr | null {
  const saved = prefix === 'SONARR' ? urlOverride.sonarr_url : urlOverride.radarr_url;
  const url = (saved ?? process.env[`BURROW_${prefix}_URL`])?.trim().replace(/\/+$/, '');
  const key = process.env[`BURROW_${prefix}_KEY`]?.trim();
  return url && key && /^https?:\/\//i.test(url) ? { url, key } : null;
}

export function tonightConfigured(): boolean {
  return arr('SONARR') !== null || arr('RADARR') !== null;
}

async function calendar(a: Arr, start: Date, end: Date, series: boolean): Promise<unknown[]> {
  const q = new URLSearchParams({ start: start.toISOString(), end: end.toISOString() });
  if (series) q.set('includeSeries', 'true');
  const res = await fetcher(`${a.url}/api/v3/calendar?${q}`, {
    method: 'GET',
    headers: { 'X-Api-Key': a.key, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`calendar answered ${res.status}`);
  const body: unknown = await res.json();
  if (!Array.isArray(body)) throw new Error('calendar did not return a list');
  return body;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Sonarr calendar rows to items. */
export function episodes(rows: unknown[]): TonightItem[] {
  const out: TonightItem[] = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const row = r as Record<string, unknown>;
    const series = row.series && typeof row.series === 'object' ? (row.series as Record<string, unknown>) : {};
    const title = str(series.title) ?? str(row.title);
    if (!title) continue;
    const s = num(row.seasonNumber), e = num(row.episodeNumber);
    const at = str(row.airDateUtc);
    out.push({
      kind: 'episode',
      title,
      sub: s !== null && e !== null ? `S${s} E${e}` : null,
      at: at && Number.isFinite(Date.parse(at)) ? at : null,
      ready: row.hasFile === true,
    });
  }
  return out;
}

/** Radarr calendar rows to items: only movies whose file is in. */
export function movies(rows: unknown[]): TonightItem[] {
  const out: TonightItem[] = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const row = r as Record<string, unknown>;
    const title = str(row.title);
    if (!title || row.hasFile !== true) continue;
    out.push({ kind: 'movie', title, sub: null, at: null, ready: true });
  }
  return out;
}

/** Ready first, then by air time; at most five. */
export function order(items: TonightItem[]): TonightItem[] {
  return [...items]
    .sort((a, b) => Number(b.ready) - Number(a.ready) || (a.at ?? '').localeCompare(b.at ?? ''))
    .slice(0, MAX_ITEMS);
}

/** Each address owns its pending request, so a late reply can only update its old entry. */
function readCalendar(provider: Provider, today: Date, force = false): CachedCalendar | undefined {
  const source = arr(provider);
  if (!source) {
    cache.delete(provider);
    return undefined;
  }
  const previous = cache.get(provider);
  const entry: CachedCalendar = previous?.url === source.url
    ? previous
    : { url: source.url, at: 0, items: [], inflight: null };
  cache.set(provider, entry);
  if (entry.inflight || (!force && Date.now() - entry.at <= REFRESH_MS)) return entry;

  const series = provider === 'SONARR';
  const start = new Date(today.getTime() - (series ? 20 : 72) * 3_600_000);
  const end = new Date(today.getTime() + 12 * 3_600_000);
  entry.inflight = calendar(source, start, end, series)
    .then((rows) => { entry.items = order(series ? episodes(rows) : movies(rows)); })
    .catch(() => { /* Keep this provider's last good list. */ })
    .finally(() => { entry.at = Date.now(); entry.inflight = null; });
  return entry;
}

/** Ask both now, joining any reads already in flight. */
export async function refreshTonight(today: Date = new Date()): Promise<void> {
  await Promise.all(PROVIDERS.map((provider) => readCalendar(provider, today, true)?.inflight));
}

/** The block the wall draws; starts a refresh in the background when the list is stale. */
export function panelTonight(today: Date = new Date(), saved: { sonarr_url?: string; radarr_url?: string } = {}): TonightBlock | undefined {
  urlOverride = { sonarr_url: saved.sonarr_url, radarr_url: saved.radarr_url };
  const lists = PROVIDERS.map((provider) => readCalendar(provider, today));
  if (!lists.some(Boolean)) return undefined;
  return { items: order(lists.flatMap((entry) => entry?.items ?? [])) };
}

/** Tests. */
export function setTonightFetch(f: Fetch | null): void {
  fetcher = f ?? ((url, init) => fetch(url, init));
  cache.clear();
  urlOverride = {};
}
