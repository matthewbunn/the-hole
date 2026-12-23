import { afterEach, describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { startOfDay } from '../server/modules/calendar/time.ts';
import type { TogetherContext } from '../server/modules/map/together/core.ts';
import { act, media, read, validate } from '../server/modules/map/together/memories.ts';
import { fakeImmich, library, VIDEO, WEBP } from './fixtures/pensieve-immich.ts';

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const done of cleanup.splice(0).reverse()) done();
});

function environment(values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) {
    const old = process.env[key];
    process.env[key] = value;
    cleanup.push(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
  }
}

function scrapbook(today = '2026-02-27') {
  environment({ BURROW_TZ: 'America/Chicago', BURROW_IMMICH_URL: '', BURROW_IMMICH_KEY: '' });
  const db = new Database(':memory:');
  cleanup.push(() => db.close());
  const people = [
    { id: 'one', username: 'alex', name: 'Alex', glyph: 'A', birthday: '1991-08-20' },
    { id: 'two', username: 'sam', name: 'Sam', glyph: 'S', birthday: '1992-02-29' },
  ];
  let saved: unknown;
  const ctx: TogetherContext = {
    db, people, me: people[0], wall: false, config: {}, now: startOfDay(today),
    load: <T>(fallback: T) => structuredClone((saved as T) ?? fallback),
    save: value => { expect(validate(value)).toBe(true); saved = structuredClone(value); },
  };
  return { ctx, saved: () => saved, wall: () => ({ ...ctx, me: null, wall: true }) };
}

describe('Our memories', () => {
  test('the relationship counter honors local midnight and remains stable through DST', async () => {
    const { ctx, saved } = scrapbook('2026-03-09');
    expect(read(ctx).days).toBeNull();
    expect(saved()).toBeUndefined();
    await act(ctx, 'since', { day: '2026-03-07' });
    expect(read(ctx).days).toBe(2);
    ctx.now--;
    expect(read(ctx).days).toBe(1);
    await expect(act(ctx, 'since', { day: '2026-03-09' })).rejects.toThrow();
    await act(ctx, 'since', { day: null });
    expect(read(ctx).days).toBeNull();
  });

  test('birthdays reveal the partner card only on the house day, alongside other anniversaries', async () => {
    const { ctx, wall } = scrapbook();
    await act(ctx, 'birthday', { message: 'A surprise for you' });
    await act(ctx, 'since', { day: '2024-02-29' });
    await act(ctx, 'entry', { title: 'Our first hike', kind: 'milestone', day: '2024-02-29' });
    expect(read(ctx).birthday?.next).toBe('2026-02-28');
    expect(JSON.stringify(read(wall()))).not.toContain('surprise');
    ctx.me = ctx.people[1];
    expect(JSON.stringify(read(ctx))).not.toContain('surprise');
    ctx.now = startOfDay('2026-02-28');
    expect(read(wall()).celebrations.map(c => c.kind)).toEqual(['birthday', 'anniversary', 'milestone']);
    expect(read(ctx).celebration?.message).toBe('A surprise for you');
    expect(read(wall()).birthday).toBeNull();
    ctx.now = startOfDay('2026-03-01');
    expect(read(ctx).celebration).toBeNull();
    ctx.me = ctx.people[0];
    await act(ctx, 'birthday', { message: null });
    expect(read(ctx).birthday?.message).toBe('');
  });

  test('vacations graduate to past trips and both people can pack without overwriting credit', async () => {
    const { ctx, wall } = scrapbook();
    for (const [day, title] of [['2026-08-01', 'Mountains'], ['2026-02-28', 'Coast'], ['2025-01-01', 'Lake']]) {
      await act(ctx, 'entry', { title, kind: 'trip', day });
    }
    expect(read(ctx).trip).toMatchObject({ title: 'Coast', days: 1 });
    const { id } = read(ctx).entries[0]!;
    await act(ctx, 'item', { id, label: 'Sunglasses' });
    const item = read(ctx).entries[0]!.items[0]!.id;
    await act(ctx, 'pack', { id, item, packed: true });
    ctx.me = ctx.people[1];
    await act(ctx, 'pack', { id, item, packed: true });
    expect(read(ctx).entries[0]!.items[0]!.packedBy).toBe('alex');
    expect(read(wall()).entries[0]).toMatchObject({ total: 1, packed: 1, items: [] });
    await act(ctx, 'pack', { id, item, packed: false });
    await act(ctx, 'pack', { id, item, packed: true });
    expect(read(ctx).entries[0]!.items[0]!.packedBy).toBe('sam');
    await act(ctx, 'drop', { id, item });
    ctx.now = startOfDay('2026-03-01');
    expect(read(ctx).trip?.title).toBe('Mountains');
    await act(ctx, 'entry', { id, kind: 'trip', day: '2026-04-01', title: 'New plans' });
    expect(read(ctx).trip?.title).toBe('New plans');
    await act(ctx, 'remove', { id });
    expect(read(ctx).entries.length).toBe(2);
  });

  test('rejects malformed data, bad dates and anonymous changes', async () => {
    const { ctx, wall, saved } = scrapbook();
    await expect(act(wall(), 'since', { day: '2025-01-10' })).rejects.toThrow();
    await expect(act(ctx, 'entry', { kind: 'trip', day: '2026-02-29', title: 'Trip' })).rejects.toThrow();
    await expect(act(ctx, 'birthday', { message: ' '.repeat(24) })).rejects.toThrow();
    await act(ctx, 'entry', { kind: 'trip', day: '2026-03-10', title: 'Trip' });
    const raw = saved();
    if (!validate(raw)) throw Error('expected valid state');
    expect(validate({ ...raw, entries: [...raw.entries, ...raw.entries] })).toBe(false);
    expect(validate({ ...raw, unexpected: true })).toBe(false);
    raw.entries[0]!.photos.push({ id: '../unsupported', live: true });
    expect(validate(raw)).toBe(false);
  });

  test('pinned previews and Live Photo ranges use Immich permissions and a separate wall opt-in', async () => {
    const { ctx, wall } = scrapbook();
    const lib = library('2026-02-27');
    const image = lib.y24[0]!;
    Object.assign(image, { livePhotoVideoId: lib.video16.id });
    const server = fakeImmich({ key: 'test-only', assets: lib.assets });
    cleanup.push(server.stop);
    environment({ BURROW_IMMICH_URL: server.url, BURROW_IMMICH_KEY: 'test-only', BURROW_PENSIEVE_CACHE_MB: '0.000001' });
    ctx.db.exec('CREATE TABLE pensieve_cache(key TEXT PRIMARY KEY,bytes INTEGER,type TEXT,used_at INTEGER)');
    const request = new Request('http://local.test/', { headers: { range: 'bytes=5-10' } });
    await act(ctx, 'entry', { kind: 'trip', day: '2026-03-10', title: 'Trip' });
    const id = read(ctx).entries[0]!.id;
    await expect(media(ctx, 'photo', image.id, request)).rejects.toThrow();
    expect(server.seen).toHaveLength(0);
    for (const invalid of [lib.archived, lib.locked, lib.video16]) {
      await expect(act(ctx, 'pin', { id, photo: invalid.id })).rejects.toThrow();
    }
    await act(ctx, 'pin', { id, photo: image.id });
    expect(read(ctx).entries[0]?.photos[0]?.motion).toEndWith('/motion/' + image.id);
    expect(read(wall()).entries[0]?.photos).toEqual([]);
    await expect(media(wall(), 'photo', image.id, request)).rejects.toThrow();
    ctx.config.wallPhotos = true;
    expect(read(wall()).trip?.photo).toStartWith('/api/panel/m/map/together/memories/photo/');
    const preview = await media(wall(), 'photo', image.id, request);
    expect(new Uint8Array(await preview.arrayBuffer())).toEqual(WEBP);
    const clip = await media(wall(), 'motion', image.id, request);
    expect(clip.status).toBe(206);
    expect(new Uint8Array(await clip.arrayBuffer())).toEqual(VIDEO.slice(5, 11));
    image.isArchived = true;
    await expect(media(ctx, 'motion', image.id, request)).rejects.toThrow();
    await act(ctx, 'unpin', { id, photo: image.id });
    await expect(media(wall(), 'photo', image.id, request)).rejects.toThrow();
  });
});
