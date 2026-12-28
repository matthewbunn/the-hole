import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type DB } from '../server/db.ts';
import { rid } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import {
  calendarDataBlocks,
  durationMs,
  normalColor,
  parseCalendars,
  parseIcsEvents,
  reportBody,
  resetCalDavFetch,
  setCalDavFetch,
} from '../server/modules/calendar/caldav.ts';
import { feedConfig, feedRow, liveFeeds, seedFeeds } from '../server/modules/calendar/feeds.ts';
import { tick } from '../server/modules/calendar/sync.ts';
import { eventsBetween } from '../server/modules/calendar/view.ts';
import { isStandaloneCalendar } from '../server/modules/calendar/write/add.ts';
import { seedUsers } from '../server/seed.ts';

const NOW = Date.parse('2026-08-29T19:00:00Z'); // Saturday, 2:00 PM CDT
const HOME = 'https://cloud.example.com/remote.php/dav/calendars/matt/';
const URL_ = `${HOME}personal/`;

const ENV = [
  'BURROW_CAL_CLIENT_ID',
  'BURROW_CAL_CLIENT_SECRET',
  'BURROW_CAL_FAMILY_REFRESH_TOKEN',
  'BURROW_CAL_FAMILY_CALENDAR_ID',
  'BURROW_CAL_WORK_REFRESH_TOKEN',
  'BURROW_CAL_WORK_CALENDAR_ID',
  'BURROW_CAL_FAMILY_CALDAV_URL',
  'BURROW_CAL_FAMILY_CALDAV_USERNAME',
  'BURROW_CAL_FAMILY_CALDAV_PASSWORD',
  'BURROW_CAL_WORK_CALDAV_URL',
  'BURROW_CAL_WORK_CALDAV_USERNAME',
  'BURROW_CAL_WORK_CALDAV_PASSWORD',
  'BURROW_CAL_FAMILY_CALDAV_CALENDARS',
  'BURROW_CAL_FAMILY_CALDAV_EXCLUDE',
] as const;

function clearEnv(): void {
  for (const name of ENV) delete process.env[name];
}

function configureCalDav(): void {
  process.env.BURROW_CAL_FAMILY_CALDAV_URL = URL_;
  process.env.BURROW_CAL_FAMILY_CALDAV_USERNAME = 'matt';
  process.env.BURROW_CAL_FAMILY_CALDAV_PASSWORD = 'app-password';
}

/** What Nextcloud (sabre/dav) sends for a calendar-query with <c:expand>. */
const ICS_SOCCER = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Sabre//Sabre VObject 4.5//EN',
  'BEGIN:VEVENT',
  'UID:soccer-1@nextcloud',
  'DTSTAMP:20260820T120000Z',
  'LAST-MODIFIED:20260820T120000Z',
  'DTSTART:20260829T180000Z',
  'DTEND:20260829T193000Z',
  'SUMMARY:Soccer practice\\, U10',
  'LOCATION:Field 3',
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  'TRIGGER:-PT15M',
  'SUMMARY:not the event title',
  'END:VALARM',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

const ICS_CAMP = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT',
  'UID:camp@nextcloud',
  'DTSTART;VALUE=DATE:20260829',
  'DTEND;VALUE=DATE:20260901',
  'SUMMARY:Lake weekend',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

/** Two expanded occurrences of one weekly event, plus one cancelled occurrence. */
const ICS_PIANO = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT',
  'UID:piano@nextcloud',
  'RECURRENCE-ID:20260901T210000Z',
  'DTSTART:20260901T210000Z',
  'DURATION:PT45M',
  'SUMMARY:Piano lesson',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:piano@nextcloud',
  'RECURRENCE-ID:20260908T210000Z',
  'DTSTART:20260908T210000Z',
  'DURATION:PT45M',
  'SUMMARY:Piano lesson',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:piano@nextcloud',
  'RECURRENCE-ID:20260915T210000Z',
  'DTSTART:20260915T210000Z',
  'DURATION:PT45M',
  'STATUS:CANCELLED',
  'SUMMARY:Piano lesson',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');

function multistatus(...ics: string[]): string {
  const responses = ics
    .map(
      (body, i) => `<d:response><d:href>/remote.php/dav/calendars/matt/personal/${i}.ics</d:href>
<d:propstat><d:prop><d:getetag>"${i}"</d:getetag>
<cal:calendar-data>${escapeXml(body)}</cal:calendar-data></d:prop>
<d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`,
    )
    .join('\n');
  return `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">${responses}</d:multistatus>`;
}

/** A Nextcloud calendar home: two event calendars, a task list, and the home itself. */
const HOME_PROPFIND = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav" xmlns:x1="http://apple.com/ns/ical/">
<d:response><d:href>/remote.php/dav/calendars/matt/</d:href><d:propstat><d:prop>
  <d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
<d:response><d:href>/remote.php/dav/calendars/matt/personal/</d:href><d:propstat><d:prop>
  <d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <d:displayname>family</d:displayname><x1:calendar-color>#2E7D32FF</x1:calendar-color>
  <cal:supported-calendar-component-set><cal:comp name="VEVENT"/></cal:supported-calendar-component-set>
</d:prop></d:propstat></d:response>
<d:response><d:href>/remote.php/dav/calendars/matt/work/</d:href><d:propstat><d:prop>
  <d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <d:displayname>work</d:displayname><x1:calendar-color>#F4511E</x1:calendar-color>
  <cal:supported-calendar-component-set><cal:comp name="VEVENT"/><cal:comp name="VTODO"/></cal:supported-calendar-component-set>
</d:prop></d:propstat></d:response>
<d:response><d:href>/remote.php/dav/calendars/matt/tasks/</d:href><d:propstat><d:prop>
  <d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <d:displayname>Tasks</d:displayname>
  <cal:supported-calendar-component-set><cal:comp name="VTODO"/></cal:supported-calendar-component-set>
</d:prop></d:propstat></d:response>
</d:multistatus>`;

const ICS_STANDUP = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT',
  'UID:standup@nextcloud',
  'DTSTART:20260831T140000Z',
  'DTEND:20260831T143000Z',
  'SUMMARY:Standup',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

type Call = { method: string; url: string; auth: string | null; depth: string | null };

/** The fake server: PROPFIND on the home lists calendars; REPORT on each answers its events. */
function fakeNextcloud(calls: Call[]): void {
  setCalDavFetch(async (input, init) => {
    const headers = new Headers(init?.headers);
    const method = init?.method ?? 'GET';
    const url = String(input);
    calls.push({ method, url, auth: headers.get('authorization'), depth: headers.get('depth') });
    if (method === 'PROPFIND') return new Response(HOME_PROPFIND, { status: 207 });
    if (url === URL_) return new Response(multistatus(ICS_SOCCER, ICS_CAMP, ICS_PIANO), { status: 207 });
    if (url === `${HOME}work/`) return new Response(multistatus(ICS_STANDUP), { status: 207 });
    return new Response('', { status: 404 });
  });
}

let tmp: string;
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'hearth-caldav-'));
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
beforeEach(() => {
  clearEnv();
  process.env.BURROW_TZ = 'America/Chicago';
});
afterEach(() => {
  clearEnv();
  resetCalDavFetch();
});

function freshDb(label: string): DB {
  const db = openDb(join(tmp, `${rid(label)}.sqlite`), allMigrations());
  seedUsers(db);
  return db;
}

describe('iCalendar parsing', () => {
  test('a timed event: escapes undone, alarm ignored, UTC kept', () => {
    const [event] = parseIcsEvents(ICS_SOCCER);
    expect(event).toEqual({
      id: 'soccer-1@nextcloud',
      status: 'confirmed',
      summary: 'Soccer practice, U10',
      location: 'Field 3',
      updated: '2026-08-20T12:00:00.000Z',
      start: { dateTime: '2026-08-29T18:00:00.000Z' },
      end: { dateTime: '2026-08-29T19:30:00.000Z' },
    });
  });

  test('an all-day event keeps its exclusive end date', () => {
    const [event] = parseIcsEvents(ICS_CAMP);
    expect(event!.start).toEqual({ date: '2026-08-29' });
    expect(event!.end).toEqual({ date: '2026-09-01' });
  });

  test('expanded occurrences get one id each; DURATION gives the end; CANCELLED is marked', () => {
    const events = parseIcsEvents(ICS_PIANO);
    expect(events.map((e) => e.id)).toEqual([
      'piano@nextcloud_20260901T210000Z',
      'piano@nextcloud_20260908T210000Z',
      'piano@nextcloud_20260915T210000Z',
    ]);
    expect(events[0]!.end).toEqual({ dateTime: '2026-09-01T21:45:00.000Z' });
    expect(events[2]!.status).toBe('cancelled');
  });

  test('a TZID time is read in that zone, a floating time in the house zone', () => {
    const ics = [
      'BEGIN:VEVENT',
      'UID:a',
      'DTSTART;TZID=America/New_York:20260829T090000',
      'DTEND;TZID="America/New_York":20260829T100000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:b',
      'DTSTART:20260829T090000',
      'END:VEVENT',
    ].join('\n');
    const [a, b] = parseIcsEvents(ics);
    expect(a!.start).toEqual({ dateTime: '2026-08-29T13:00:00.000Z' });
    expect(a!.end).toEqual({ dateTime: '2026-08-29T14:00:00.000Z' });
    expect(b!.start).toEqual({ dateTime: '2026-08-29T14:00:00.000Z' }); // 9 AM CDT
  });

  test('folded lines are unfolded', () => {
    const ics = 'BEGIN:VEVENT\r\nUID:x\r\nDTSTART:20260829T090000Z\r\nSUMMARY:Very long\r\n  title\r\nEND:VEVENT';
    expect(parseIcsEvents(ics)[0]!.summary).toBe('Very long title');
  });

  test('durations', () => {
    expect(durationMs('PT1H30M')).toBe(90 * 60_000);
    expect(durationMs('P1D')).toBe(86_400_000);
    expect(durationMs('P1W')).toBe(7 * 86_400_000);
    expect(durationMs('nonsense')).toBe(0);
  });

  test('calendar-data is found under any prefix and decoded', () => {
    const blocks = calendarDataBlocks(multistatus(ICS_SOCCER, ICS_CAMP));
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toContain('SUMMARY:Soccer practice');
    expect(calendarDataBlocks('<C:calendar-data><![CDATA[BEGIN:VCALENDAR]]></C:calendar-data>')).toEqual([
      'BEGIN:VCALENDAR',
    ]);
  });

  test('calendar discovery keeps event calendars, with names and colours', () => {
    expect(parseCalendars(HOME_PROPFIND, HOME)).toEqual([
      { url: URL_, slug: 'personal', name: 'family', color: '#2e7d32' },
      { url: `${HOME}work/`, slug: 'work', name: 'work', color: '#f4511e' },
    ]);
    expect(normalColor('#ABCDEF')).toBe('#abcdef');
    expect(normalColor('red')).toBeNull();
  });

  test('the REPORT asks the server to expand the window', () => {
    const body = reportBody({ timeMin: '2026-07-30T05:00:00.000Z', timeMax: '2026-10-28T05:00:00.000Z' });
    expect(body).toContain('<c:expand start="20260730T050000Z" end="20261028T050000Z"/>');
    expect(body).toContain('<c:time-range start="20260730T050000Z" end="20261028T050000Z"/>');
  });
});

describe('a feed backed by CalDAV', () => {
  test('a configured CalDAV feed stays read-only even before its first successful sync', async () => {
    const originalMode = process.env.BURROW_DEMO_MODE;
    const db = freshDb('caldav-boot');
    try {
      process.env.BURROW_DEMO_MODE = 'off';
      expect(isStandaloneCalendar(db)).toBe(true);
      configureCalDav();
      seedFeeds(db, NOW);
      expect(isStandaloneCalendar(db)).toBe(false);
      fakeNextcloud([]);
      expect((await tick(db, NOW))[0]?.result).toBe('synced');
      expect(isStandaloneCalendar(db)).toBe(false);
    } finally {
      db.close();
      if (originalMode === undefined) delete process.env.BURROW_DEMO_MODE;
      else process.env.BURROW_DEMO_MODE = originalMode;
    }
  });

  test('the CALDAV_URL switches the feed; all three settings make it live', () => {
    process.env.BURROW_CAL_FAMILY_CALDAV_URL = URL_;
    expect(feedConfig('family').source).toBe('caldav');
    expect(feedConfig('family').configured).toBe(false);
    configureCalDav();
    expect(feedConfig('family').configured).toBe(true);
    expect(liveFeeds().map((f) => f.id)).toEqual(['family']);
    expect(feedConfig('work').source).toBe('google');
  });

  test('one calendar URL: that calendar only, its colour on every event, cancelled dropped', async () => {
    configureCalDav();
    const calls: Call[] = [];
    fakeNextcloud(calls);
    const db = freshDb('caldav-tick');
    seedFeeds(db, NOW);
    const outcomes = await tick(db, NOW);
    expect(outcomes.find((o) => o.feed === 'family')).toEqual({ feed: 'family', result: 'synced', events: 4 });
    const auth = `Basic ${btoa('matt:app-password')}`;
    expect(calls).toEqual([
      { method: 'PROPFIND', url: URL_, auth, depth: '1' },
      { method: 'REPORT', url: URL_, auth, depth: '1' },
    ]);

    const row = feedRow(db, 'family')!;
    expect(row.state).toBe('connected');
    expect(row.account_email).toBe('matt@cloud.example.com');

    const events = eventsBetween(db, '2026-08-29', '2026-09-30');
    expect(events.map((e) => e.title).sort()).toEqual([
      'Lake weekend',
      'Piano lesson',
      'Piano lesson',
      'Soccer practice, U10',
    ]);
    const soccer = events.find((e) => e.title.startsWith('Soccer'))!;
    expect(soccer.days).toEqual(['2026-08-29']);
    expect(soccer.start_label).toBe('1:00 PM');
    expect(soccer.calendar).toEqual({ name: 'family', color: '#2e7d32' });
    const camp = events.find((e) => e.title === 'Lake weekend')!;
    expect(camp.days).toEqual(['2026-08-29', '2026-08-30', '2026-08-31']);
    db.close();
  });

  test('the calendar home: every event calendar, each in its own colour; tasks skipped', async () => {
    configureCalDav();
    process.env.BURROW_CAL_FAMILY_CALDAV_URL = HOME;
    const calls: Call[] = [];
    fakeNextcloud(calls);
    const db = freshDb('caldav-home');
    seedFeeds(db, NOW);
    expect((await tick(db, NOW))[0]).toEqual({ feed: 'family', result: 'synced', events: 5 });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `PROPFIND ${HOME}`,
      `REPORT ${URL_}`,
      `REPORT ${HOME}work/`,
    ]);
    const events = eventsBetween(db, '2026-08-29', '2026-09-30');
    expect(events.find((e) => e.title === 'Standup')!.calendar).toEqual({ name: 'work', color: '#f4511e' });
    db.close();
  });

  test('EXCLUDE and CALENDARS pick which calendars a feed reads', async () => {
    configureCalDav();
    process.env.BURROW_CAL_FAMILY_CALDAV_URL = HOME;
    process.env.BURROW_CAL_FAMILY_CALDAV_EXCLUDE = 'Work';
    const calls: Call[] = [];
    fakeNextcloud(calls);
    const db = freshDb('caldav-exclude');
    seedFeeds(db, NOW);
    await tick(db, NOW);
    expect(calls.map((c) => c.url)).toEqual([HOME, URL_]);

    delete process.env.BURROW_CAL_FAMILY_CALDAV_EXCLUDE;
    process.env.BURROW_CAL_FAMILY_CALDAV_CALENDARS = 'work';
    calls.length = 0;
    await tick(db, NOW + 10 * 60 * 1000);
    expect(calls.map((c) => c.url)).toEqual([HOME, `${HOME}work/`]);
    db.close();
  });

  test('an invalid REPORT preserves the mirror until a valid empty multistatus arrives', async () => {
    configureCalDav();
    const db = freshDb('caldav-invalid-report');
    seedFeeds(db, NOW);
    fakeNextcloud([]);
    expect((await tick(db, NOW))[0]!.events).toBe(4);
    const syncedAt = feedRow(db, 'family')!.last_synced_at;

    let report = '<html>Please sign in</html>';
    setCalDavFetch(async (_, init) => init?.method === 'PROPFIND'
      ? new Response(HOME_PROPFIND, { status: 207 })
      : new Response(report, { status: 200 }));
    let at = NOW;
    for (const invalid of [report, multistatus(ICS_CAMP).split('</d:multistatus>')[0]!]) {
      report = invalid;
      at += 60 * 60 * 1000;
      expect((await tick(db, at))[0]!.result).toBe('retrying');
      expect(feedRow(db, 'family')!.last_synced_at).toBe(syncedAt);
      expect(eventsBetween(db, '2026-08-29', '2026-09-30')).toHaveLength(4);
    }
    for (const empty of [multistatus(), '<multistatus xmlns="DAV:"/>']) {
      report = empty;
      at += 60 * 60 * 1000;
      expect((await tick(db, at))[0]).toEqual({ feed: 'family', result: 'synced', events: 0 });
      expect(eventsBetween(db, '2026-08-29', '2026-09-30')).toHaveLength(0);
    }
    db.close();
  });

  test('a 401 disconnects the feed; a 503 backs off and retries', async () => {
    configureCalDav();
    const db = freshDb('caldav-errors');
    seedFeeds(db, NOW);

    setCalDavFetch(async () => new Response('busy', { status: 503 }));
    expect((await tick(db, NOW))[0]!.result).toBe('retrying');
    expect(feedRow(db, 'family')!.attempts).toBe(1);

    setCalDavFetch(async () => new Response('nope', { status: 401 }));
    const later = NOW + 60 * 60 * 1000;
    expect((await tick(db, later))[0]!.result).toBe('disconnected');
    expect(feedRow(db, 'family')!.state).toBe('disconnected');
    expect(feedRow(db, 'family')!.last_error).toContain('refused these credentials');
    db.close();
  });

  test('an unreachable server is a retry, not a crash', async () => {
    configureCalDav();
    const db = freshDb('caldav-down');
    seedFeeds(db, NOW);
    setCalDavFetch(async () => {
      throw new TypeError('connect ECONNREFUSED');
    });
    const [outcome] = await tick(db, NOW);
    expect(outcome!.result).toBe('retrying');
    expect(outcome!.error).toBe('could not reach the CalDAV server');
    db.close();
  });
});
