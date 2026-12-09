import { afterEach, describe, expect, test } from 'bun:test';
import { configureHealthChecks, downServers, parseHealthChecks, resetHealthChecks, runHealthChecks } from '../server/health.ts';
import { healthLine } from '../client/src/wall/health/HealthPill.tsx';

afterEach(() => resetHealthChecks());

const up = async () => new Response('ok', { status: 401 });
const gone = async () => { throw new Error('ECONNREFUSED'); };

describe('server health pill', () => {
  test('parses Name=URL pairs and skips junk', () => {
    expect(parseHealthChecks('TrueNAS=https://truenas.lan, Portainer=http://10.0.0.5:9000,bad,=http://x,Nope=ftp://x,TrueNAS=https://dup')).toEqual([
      { name: 'TrueNAS', url: 'https://truenas.lan' },
      { name: 'Portainer', url: 'http://10.0.0.5:9000' },
    ]);
    expect(parseHealthChecks(undefined)).toEqual([]);
  });

  test('any HTTP answer counts as up, and nothing is down with no checks', async () => {
    configureHealthChecks('', up);
    await runHealthChecks();
    expect(downServers()).toEqual([]);
    configureHealthChecks('TrueNAS=https://truenas.lan', up);
    await runHealthChecks();
    await runHealthChecks();
    expect(downServers()).toEqual([]);
  });

  test('a server is down only after two misses in a row, and clears on the next answer', async () => {
    let alive = false;
    configureHealthChecks('TrueNAS=https://truenas.lan,Portainer=https://p.lan', async (url) => {
      if (url.includes('p.lan') && !alive) throw new Error('timeout');
      return new Response(null, { status: 200 });
    });
    await runHealthChecks();
    expect(downServers()).toEqual([]);
    await runHealthChecks();
    expect(downServers()).toEqual(['Portainer']);
    alive = true;
    await runHealthChecks();
    expect(downServers()).toEqual([]);
  });

  test('probes send no credentials and accept self-signed certificates', async () => {
    const seen: RequestInit[] = [];
    configureHealthChecks('NAS=https://nas.lan', async (_url, init) => { seen.push(init); return new Response(null); });
    await runHealthChecks();
    expect(seen[0]?.headers).toBeUndefined();
    expect((seen[0] as { tls?: { rejectUnauthorized: boolean } }).tls?.rejectUnauthorized).toBe(false);
  });

  test('the pill line names one server, or counts several', () => {
    expect(healthLine([])).toBeNull();
    expect(healthLine(undefined)).toBeNull();
    expect(healthLine(['Portainer'])).toBe('Portainer server not answering');
    expect(healthLine(['TrueNAS', 'Portainer'])).toBe('2 servers not answering: TrueNAS, Portainer');
  });

  test('a refused connection counts as a miss', async () => {
    configureHealthChecks('NAS=https://nas.lan', gone);
    await runHealthChecks();
    await runHealthChecks();
    expect(downServers()).toEqual(['NAS']);
  });
});
