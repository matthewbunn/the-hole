/**
 * Hearth shown under a path of another server's, as inside the Home Assistant app: the server puts the page under it,
 * and the client adds it to every address it hands the browser and takes it off every one it reads back
 * (shared/shown-under.ts, client/src/base.ts, client/src/jsx/).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import * as react from 'react/jsx-runtime';
import { inApp, pathNow, placed } from '../client/src/base.ts';
import { placedProps, placing } from '../client/src/jsx/placed.ts';
import { interceptedHref } from '../client/src/navigation.ts';
import { createApp, placeDocument, staticFile } from '../server/app.ts';
import { SHOWN_UNDER_HEADER, shownUnder } from '../shared/shown-under.ts';

const BASE = '/api/hearth/ui';

describe('the path itself', () => {
  test('is taken only as plain path segments, because it lands inside served markup', () => {
    for (const path of [BASE, '/hearth', '/a_b/c-d/1']) expect(shownUnder(path)).toBe(path);
    for (const other of [
      '', '/', 'hearth', '/hearth/', '//elsewhere', '/a//b', '/..', '/a.b', '/a b', '/a"><script>', "/a'", '/a%22', '/a?b', '/a#b', 'https://elsewhere', '/a\n', `/${'a'.repeat(100)}`,
      null, undefined,
    ]) expect(shownUnder(other), String(other)).toBe('');
  });
});

describe('the served page', () => {
  const PAGE = `<!doctype html>
<html lang="en" data-theme="base">
  <head>
    <link rel="icon" href="//elsewhere/icon.png"><link rel="help" href="https://elsewhere/">
    <script type="module" crossorigin src="/assets/index-1.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-1.css">
  </head>
  <body><div id="root"></div></body>
</html>`;
  let root: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'shown-under-'));
    mkdirSync(join(root, 'assets'));
    writeFileSync(join(root, 'index.html'), PAGE);
    writeFileSync(join(root, 'assets', 'index-1.js'), 'const page = `<a href="/tasks">`;');
  });
  afterAll(() => { rmSync(root, { recursive: true, force: true }); });

  test('finds its own files under the path and tells the client; other sites’ addresses stay as they are', async () => {
    const html = await staticFile('/tasks', root, () => 'evergreen', BASE).text();
    expect(html).toMatch(/<html data-base="\/api\/hearth\/ui" lang="en" data-theme="evergreen" data-tz="[^"]+">/);
    expect(html).toContain(`src="${BASE}/assets/index-1.js"`);
    expect(html).toContain(`href="${BASE}/assets/index-1.css"`);
    expect(html).toContain('href="//elsewhere/icon.png"');
    expect(html).toContain('href="https://elsewhere/"');
  });

  test('is as the build wrote it at Hearth’s own address, and no cache may mix the two up', async () => {
    const answer = staticFile('/tasks', root);
    const html = await answer.text();
    expect(html).not.toContain('data-base');
    expect(html).toContain('src="/assets/index-1.js"');
    expect(placeDocument(PAGE, '')).toBe(PAGE);
    expect(answer.headers.get('vary')!.toLowerCase().split(/, */).sort()).toEqual(['cookie', SHOWN_UNDER_HEADER]);
  });

  test('only the page is changed, never a script or a picture', async () => {
    const answer = staticFile('/assets/index-1.js', root, undefined, BASE);
    expect(await answer.text()).toBe('const page = `<a href="/tasks">`;');
    expect(answer.headers.get('vary')).toBeNull();
  });

  test('the running server goes by the header, and by nothing in it that is not a path', async () => {
    const { db, fetch } = createApp(':memory:');
    try {
      const page = async (path: string | null) => {
        const answer = await fetch(new Request('http://hearth.test/tasks', { headers: path === null ? {} : { [SHOWN_UNDER_HEADER]: path } }));
        // Without a built client there is no page to place; the rest of this file proves the placing.
        return answer.status === 503 ? null : await answer.text();
      };
      if (await page(null) === null) return;
      expect(await page(BASE)).toContain(`data-base="${BASE}"`);
      for (const path of [null, '/a"><script>alert(1)</script>', '//elsewhere']) {
        const html = await page(path);
        expect(html).not.toContain('data-base');
        expect(html).not.toContain('alert(1)');
      }
    } finally { db.close(); }
  });
});

describe('addresses in the client', () => {
  test('get the path on their way to the browser, and lose it on their way back', () => {
    for (const address of ['/', '/tasks', '/api/session', '/map?view=outside#x']) {
      expect(placed(address, BASE)).toBe(BASE + address);
      expect(placed(address, '')).toBe(address);
    }
    for (const other of ['', '#floor', 'https://elsewhere/a', '//elsewhere/a', 'blob:made-up', 'data:,x', 'tasks']) expect(placed(other, BASE)).toBe(other);

    expect(inApp(BASE, BASE)).toBe('/');
    expect(inApp(`${BASE}/`, BASE)).toBe('/');
    expect(inApp(`${BASE}/tasks/family`, BASE)).toBe('/tasks/family');
    for (const other of ['/', '/lovelace', '/api/hearth', `${BASE}-more/tasks`]) expect(inApp(other, BASE)).toBeNull();
    expect(inApp('/tasks', '')).toBe('/tasks');
  });

  test('a page with no path of its own reads its address as it is', () => {
    const held = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { pathname: '/tasks' } } });
    try { expect(pathNow()).toBe('/tasks'); } finally {
      if (held) Object.defineProperty(globalThis, 'window', held); else delete (globalThis as { window?: unknown }).window;
    }
  });

  test('a plain element’s addresses are placed; a component’s props, other words and the caller’s object are not', () => {
    const props = { src: '/api/media/one', href: '/tasks', poster: '/p.webp', alt: '/tasks', className: 'x' };
    expect(placedProps('img', props, BASE)).toEqual({ src: `${BASE}/api/media/one`, href: `${BASE}/tasks`, poster: `${BASE}/p.webp`, alt: '/tasks', className: 'x' });
    expect(props.src).toBe('/api/media/one');
    const Screen = () => null;
    expect(placedProps(Screen, props, BASE)).toBe(props);
    const plain = { src: 'blob:made-up', href: '#x' };
    expect(placedProps('a', plain, BASE)).toBe(plain);
    expect(placedProps('a', { href: undefined }, BASE)).toEqual({ href: undefined });
  });

  test('JSX is React’s own at Hearth’s address, and places addresses under a path', () => {
    expect(placing(react.jsx, '')).toBe(react.jsx);
    const made = placing(react.jsx, BASE)('a', { href: '/tasks', children: 'Tasks' }, 'key');
    expect([made.type, made.key, made.props]).toEqual(['a', 'key', { href: `${BASE}/tasks`, children: 'Tasks' }]);
  });

  test('a link inside the app stays in the app, and one to a page around it is left to the browser', () => {
    const here = { origin: 'https://home.test', pathname: `${BASE}/map`, search: '' };
    const tap = (href: string) => interceptedHref({ button: 0, defaultPrevented: false, modified: false, href: `https://home.test${href}`, target: '', download: false }, here, BASE);
    expect(tap(`${BASE}/tasks?user=a#b`)).toBe('/tasks?user=a#b');
    for (const other of ['/lovelace', '/hearth/tasks', `${BASE}/api/media/one`, `${BASE}/map#floor`]) expect(tap(other), other).toBeNull();
  });
});

describe('every address the client hands the browser is placed', () => {
  const SRC = join(import.meta.dir, '..', 'client', 'src');
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name))
    .map((name) => [relative(SRC, join(SRC, name)), readFileSync(join(SRC, name), 'utf8').replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/[^\n]*/g, '')] as const);
  const found = (pattern: RegExp) => files.flatMap(([name, code]) => [...code.matchAll(pattern)].map((match) => `${name}: ${match[0].replace(/\s+/g, ' ')}`));

  test('reads and writes', () => {
    expect(files.length).toBeGreaterThan(100);
    // The wall asks its own address which build it serves; the wall is never shown under a path.
    expect(found(/(?<![\w.])fetch\((?!\s*placed\()\s*[^\s)][^\n]{0,30}/g)).toEqual([expect.stringMatching(/^wall\/WallPage\.tsx: fetch\('\/panel', /)]);
    expect(found(/\btransport\((?!\s*placed\()[^\n]{0,30}/g)).toEqual([]);
  });

  test('moves, and what is read from the address bar', () => {
    expect(found(/\b(?:h|history)\.(?:push|replace)State\((?=\S)[^;]*?''\s*,(?!\s*placed\()[^\n]{0,30}/g)).toEqual([]);
    expect(found(/location\.(?:assign|replace)\((?!\s*placed\()[^\n]{0,30}/g)).toEqual(['main.tsx: location.assign(target.href);']);
    // Only base.ts reads the path; main.tsx compares two whole addresses.
    expect(new Set(found(/window\.location\.pathname/g))).toEqual(new Set(['base.ts: window.location.pathname', 'main.tsx: window.location.pathname']));
  });

  test('no address is set on an element or a player as it is', () => {
    // A file the browser holds itself (blob:) has no path to be under.
    expect(found(/\.(?:src|href)\s*=(?!=)(?!\s*(?:placed|URL\.createObjectURL)\()[^\n]{0,30}|setAttribute\(\s*'(?:src|href)'/g)).toEqual([]);
    // Pat's own socket, on the wall.
    expect(found(/new (?:EventSource|WebSocket|Worker)\([^\n]{0,30}|sendBeacon\(/g)).toEqual(['wall/pat/Pat.tsx: new WebSocket(url);']);
  });
});
