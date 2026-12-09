/**
 * The home-server health pill: is each of the house's own servers answering?
 *
 * `BURROW_HEALTH_CHECKS` names the servers, comma separated, each as
 * `Name=URL` (for example `TrueNAS=https://truenas.lan,Portainer=https://10.0.0.5:9443`).
 * A background loop asks each URL every minute. Any HTTP answer at all, even a
 * 401 or a 404, means the server is up: the check is "is it there", never "is
 * it happy", and it sends no credentials. A server is called down only after
 * two misses in a row, so one slow answer never flashes the pill.
 *
 * Self-signed certificates are normal on home servers, so certificate checks
 * are off for these probes; nothing secret is sent, and the answer's body is
 * never read.
 *
 * The wall reads only the names of the servers that are down
 * (`downServers()`), carried on the `/api/panel` answer. With no checks set
 * the list is always empty and the pill never shows.
 */

export type HealthCheck = { name: string; url: string };

type Fetch = (url: string, init: RequestInit & { tls?: { rejectUnauthorized: boolean } }) => Promise<Response>;

const INTERVAL_MS = 60_000;
const TIMEOUT_MS = 5_000;
/** Misses in a row before a server is called down. */
const MISSES_TO_DOWN = 2;

const misses = new Map<string, number>();
let checks: HealthCheck[] = [];
let timer: ReturnType<typeof setInterval> | null = null;
let fetcher: Fetch = (url, init) => fetch(url, init);

/** Parse `Name=URL,Name=URL`; entries without a name or an http(s) URL are skipped. */
export function parseHealthChecks(raw: string | undefined): HealthCheck[] {
  if (!raw) return [];
  const out: HealthCheck[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const eq = part.indexOf('=');
    if (eq < 1) continue;
    const name = part.slice(0, eq).trim().slice(0, 40);
    const url = part.slice(eq + 1).trim();
    if (!name || !/^https?:\/\//i.test(url) || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, url });
  }
  return out;
}

/** Ask one server once: true when it gave any HTTP answer in time. */
async function answers(check: HealthCheck): Promise<boolean> {
  try {
    const res = await fetcher(check.url, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      tls: { rejectUnauthorized: false },
    });
    await res.body?.cancel().catch(() => {});
    return true;
  } catch {
    return false;
  }
}

/** Run every check once and record the misses. */
export async function runHealthChecks(): Promise<void> {
  await Promise.all(
    checks.map(async (check) => {
      const ok = await answers(check);
      misses.set(check.name, ok ? 0 : (misses.get(check.name) ?? 0) + 1);
    }),
  );
}

/** The names of the servers that are down right now, in the order they were configured. */
export function downServers(): string[] {
  return checks.filter((c) => (misses.get(c.name) ?? 0) >= MISSES_TO_DOWN).map((c) => c.name);
}

/** Start the minute loop (server/index.ts only; tests drive `runHealthChecks` directly). */
export function startHealthChecks(raw = process.env.BURROW_HEALTH_CHECKS): void {
  configureHealthChecks(raw);
  if (!checks.length || timer) return;
  startLoop();
}

/** Point the checks somewhere new (the wall's settings menu) and keep the loop running while any remain. */
export function useHealthChecks(list: readonly HealthCheck[] | undefined, fallback = process.env.BURROW_HEALTH_CHECKS): void {
  const raw = list ? list.map((c) => `${c.name}=${c.url}`).join(',') : fallback;
  configureHealthChecks(raw);
  if (!checks.length) {
    if (timer) clearInterval(timer);
    timer = null;
    return;
  }
  if (!timer) startLoop();
  else void runHealthChecks();
}

function startLoop(): void {
  void runHealthChecks();
  timer = setInterval(() => void runHealthChecks(), INTERVAL_MS);
  timer.unref?.();
}

/** Set the checks without starting a loop, clearing any earlier misses. */
export function configureHealthChecks(raw: string | undefined, fetchImpl?: Fetch): void {
  checks = parseHealthChecks(raw);
  misses.clear();
  if (fetchImpl) fetcher = fetchImpl;
}

/** Stop the loop and forget everything (tests). */
export function resetHealthChecks(): void {
  if (timer) clearInterval(timer);
  timer = null;
  checks = [];
  misses.clear();
  fetcher = (url, init) => fetch(url, init);
}
