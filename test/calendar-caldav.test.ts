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
  parseIcsEvents,
  reportBody,
  resetCalDavFetch,
  setCalDavFetch,
} from '../server/modules/calendar/caldav.ts';
import { feedConfig, feedRow, liveFeeds, seedFeeds } from '../server/modules/calendar/feeds.ts';
import { tick } from '../server/modules/calendar/sync.ts';
import { eventsBetween } from '../server/modules/calendar/view.ts';
import { seedUsers } from '../server/seed.ts';

const NOW = Date.parse('2026-08-29T19:00:00Z'); // Saturday, 2:00 PM CDT
const URL_ = 'https://cloud.example.com/remote.php/dav/calendars/matt/personal/';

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
  'SUMMARY:Church camp',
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

let tmp: string;
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-caldav-'));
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

  test('the REPORT asks the server to expand the window', () => {
    const body = reportBody({ timeMin: '2026-07-30T05:00:00.000Z', timeMax: '2026-10-28T05:00:00.000Z' });
    expect(body).toContain('<c:expand start="20260730T050000Z" end="20261028T050000Z"/>');
    expect(body).toContain('<c:time-range start="20260730T050000Z" end="20261028T050000Z"/>');
  });
});

describe('a feed backed by CalDAV', () => {
  test('the CALDAV_URL switches the feed; all three settings make it live', () => {
    process.env.BURROW_CAL_FAMILY_CALDAV_URL = URL_;
    expect(feedConfig('family').source).toBe('caldav');
    expect(feedConfig('family').configured).toBe(false);
    configureCalDav();
    expect(feedConfig('family').configured).toBe(true);
    expect(liveFeeds().map((f) => f.id)).toEqual(['family']);
    expect(feedConfig('work').source).toBe('google');
  });

  test('one tick mirrors the window: timed, all-day and recurring; cancelled dropped', async () => {
    configureCalDav();
    const calls: { method: string; url: string; auth: string | null; depth: string | null }[] = [];
    setCalDavFetch(async (input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        method: init?.method ?? 'GET',
        url: String(input),
        auth: headers.get('authorization'),
        depth: headers.get('depth'),
      });
      return new Response(multistatus(ICS_SOCCER, ICS_CAMP, ICS_PIANO), { status: 207 });
    });
    const db = freshDb('caldav-tick');
    seedFeeds(db, NOW);
    const outcomes = await tick(db, NOW);
    expect(outcomes.find((o) => o.feed === 'family')).toEqual({ feed: 'family', result: 'synced', events: 4 });
    expect(calls).toEqual([
      { method: 'REPORT', url: URL_, auth: `Basic ${btoa('matt:app-password')}`, depth: '1' },
    ]);

    const row = feedRow(db, 'family')!;
    expect(row.state).toBe('connected');
    expect(row.account_email).toBe('matt@cloud.example.com');

    const events = eventsBetween(db, '2026-08-29', '2026-09-30');
    expect(events.map((e) => e.title).sort()).toEqual([
      'Church camp',
      'Piano lesson',
      'Piano lesson',
      'Soccer practice, U10',
    ]);
    const soccer = events.find((e) => e.title.startsWith('Soccer'))!;
    expect(soccer.days).toEqual(['2026-08-29']);
    expect(soccer.start_label).toBe('1:00 PM');
    const camp = events.find((e) => e.title === 'Church camp')!;
    expect(camp.days).toEqual(['2026-08-29', '2026-08-30', '2026-08-31']);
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
