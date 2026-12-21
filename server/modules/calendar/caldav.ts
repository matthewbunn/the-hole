/**
 * THE ONLY FILE IN THIS MODULE THAT READS A CALDAV SERVER — and it can only read.
 *
 * A feed can be backed by a CalDAV calendar (Nextcloud, Radicale, Baïkal,
 * iCloud, Fastmail…) instead of Google. Everything here is a READ:
 *
 *   1. the only requests are `PROPFIND` (which calendars exist, their names
 *      and colours) and `REPORT calendar-query` (the window's events). Both
 *      are reads that change nothing on the server;
 *   2. the server is asked to EXPAND recurrences itself (`<c:expand>`), so a
 *      weekly event comes back as one VEVENT per occurrence, exactly as Google's
 *      `singleEvents=true` does — and the rows go through the same `toRow` as a
 *      Google event, because each VEVENT is turned into a `GoogleEvent` shape;
 *   3. credentials are HTTP Basic (for Nextcloud: an APP PASSWORD, never the
 *      account password) and live in the environment only.
 *
 * `test/calendar-caldav.test.ts` holds the parser and the transport to this.
 */

import { GoogleError, type GoogleEvent } from './google.ts';
import { instantOf, tz } from './time.ts';

/** How long ONE call to the CalDAV server may take, headers and body together. */
export const CALDAV_TIMEOUT_MS = 20_000;

export type CalDavConfig = {
  /** One calendar, or the account's calendar home to read every calendar under it. */
  url: string;
  username: string;
  password: string;
  /** Calendar names (case-insensitive) to read; empty = all. */
  include?: string[];
  /** Calendar names (case-insensitive) to skip. */
  exclude?: string[];
};

/** One calendar under the account, as Nextcloud names and colours it. */
export type CalDavCalendar = { url: string; slug: string; name: string; color: string | null };

/** One event and the calendar it came from. */
export type CalDavItem = { event: GoogleEvent; calendar: CalDavCalendar };

export type CalDavFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const defaultCalDavFetch: CalDavFetch = globalThis.fetch.bind(globalThis);
let caldavFetch: CalDavFetch = defaultCalDavFetch;

/** Tests hand in fixtures here; nothing in the suite ever reaches the network. */
export function setCalDavFetch(next: CalDavFetch): void {
  caldavFetch = next;
}

export function resetCalDavFetch(): void {
  caldavFetch = defaultCalDavFetch;
}

/**
 * The same three failure kinds the sync loop already knows, so a CalDAV feed
 * backs off, disconnects and reports exactly like a Google one.
 */
export class CalDavError extends GoogleError {
  constructor(kind: 'auth' | 'retry' | 'other', message: string, status?: number) {
    super(kind, message, status);
    this.name = 'CalDavError';
  }
}

/** `2026-12-08T05:00:00.000Z` → `20261208T050000Z`, the form CalDAV time-ranges take. */
function icsUtc(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function reportBody(window: { timeMin: string; timeMax: string }): string {
  const start = icsUtc(window.timeMin);
  const end = icsUtc(window.timeMax);
  return `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data>
      <c:expand start="${start}" end="${end}"/>
    </c:calendar-data>
  </d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      <c:comp-filter name="VEVENT">
        <c:time-range start="${start}" end="${end}"/>
      </c:comp-filter>
    </c:comp-filter>
  </c:filter>
</c:calendar-query>`;
}

/** Who this feed is, for the Keeper's desk: `user@host`, never the password. */
export function caldavAccount(config: CalDavConfig): string | null {
  try {
    return `${config.username}@${new URL(config.url).host}`;
  } catch {
    return null;
  }
}

type Reply = { status: number; text: string };

async function send(config: CalDavConfig, url: string, kind: 'discover' | 'report', body: string, depth: '0' | '1'): Promise<Reply> {
  const auth = Buffer.from(`${config.username}:${config.password}`).toString('base64');
  const headers = {
    authorization: `Basic ${auth}`,
    depth,
    'content-type': 'application/xml; charset=utf-8',
  };
  const signal = AbortSignal.timeout(CALDAV_TIMEOUT_MS);
  let status: number;
  let text: string;
  try {
    const response = kind === 'discover'
      ? await caldavFetch(url, { method: 'PROPFIND', headers, body, signal })
      : await caldavFetch(url, { method: 'REPORT', headers, body, signal });
    status = response.status;
    text = await response.text();
  } catch (error) {
    throw new CalDavError(
      'retry',
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
        ? 'the CalDAV server did not answer in time'
        : 'could not reach the CalDAV server',
    );
  }
  if (status === 401 || status === 403) {
    throw new CalDavError('auth', `the CalDAV server refused these credentials (${status})`, status);
  }
  if (status === 404) throw new CalDavError('auth', 'nothing at that CalDAV URL', 404);
  if (status === 429 || status >= 500) {
    throw new CalDavError('retry', `the CalDAV server is busy (${status})`, status);
  }
  if (status !== 207 && status !== 200) {
    throw new CalDavError('other', `the CalDAV server answered ${status}`, status);
  }
  // A proxy login page can be HTTP 200. Only a complete multistatus
  // envelope, including a self-closing one, can mean an empty calendar.
  if (!/^\s*(?:<\?xml\b[^>]*>\s*)?<((?:[\w-]+:)?multistatus)(?=[\s/>])[^>]*(?:\/>|>[\s\S]*<\/\1\s*>)\s*$/i.test(text)) {
    throw new CalDavError('retry', 'the CalDAV server did not return a complete multistatus response', status);
  }
  return { status, text };
}

export const PROPFIND_BODY = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/">
  <d:prop>
    <d:resourcetype/>
    <d:displayname/>
    <a:calendar-color/>
    <c:supported-calendar-component-set/>
  </d:prop>
</d:propfind>`;

/** `#RRGGBB` or `#RRGGBBAA` (Nextcloud) → lowercase `#rrggbb`; anything else is no colour. */
export function normalColor(raw: string | null): string | null {
  const match = raw ? /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(raw.trim()) : null;
  return match ? `#${match[1]!.toLowerCase()}` : null;
}

function tagText(xml: string, tag: string): string | null {
  const match = new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, 'i').exec(xml);
  return match ? decodeXml(match[1]!).trim() : null;
}

/**
 * The calendars at `url`: the URL itself when it IS a calendar, else every
 * event calendar one level under it (a Nextcloud calendar home). Task lists
 * (VTODO only) and the trash bin are left out because they hold no VEVENT.
 */
export function parseCalendars(xml: string, base: string): CalDavCalendar[] {
  const out: CalDavCalendar[] = [];
  const responses = xml.match(/<(?:[\w-]+:)?response\b[\s\S]*?<\/(?:[\w-]+:)?response>/gi) ?? [];
  for (const response of responses) {
    const type = /<(?:[\w-]+:)?resourcetype\b[\s\S]*?<\/(?:[\w-]+:)?resourcetype>/i.exec(response)?.[0] ?? '';
    if (!/<(?:[\w-]+:)?calendar\s*\/?>/i.test(type)) continue;
    const components = /<(?:[\w-]+:)?supported-calendar-component-set\b[\s\S]*?<\/(?:[\w-]+:)?supported-calendar-component-set>/i.exec(response)?.[0];
    if (components && !/name=["']VEVENT["']/i.test(components)) continue;
    const href = tagText(response, 'href');
    if (!href) continue;
    const url = new URL(href, base).toString();
    const slug = decodeURIComponent(url.replace(/\/+$/, '').split('/').pop() ?? '') || 'calendar';
    out.push({ url, slug, name: tagText(response, 'displayname') || slug, color: normalColor(tagText(response, 'calendar-color')) });
  }
  return out;
}

/** The calendars this feed reads, after its include and exclude lists. */
export async function discoverCalendars(config: CalDavConfig): Promise<CalDavCalendar[]> {
  const { text } = await send(config, config.url, 'discover', PROPFIND_BODY, '1');
  const found = parseCalendars(text, config.url);
  const self = found.find((cal) => cal.url.replace(/\/+$/, '') === config.url.replace(/\/+$/, ''));
  const calendars = self ? [self] : found;
  const wanted = (config.include ?? []).map((name) => name.toLowerCase());
  const skipped = (config.exclude ?? []).map((name) => name.toLowerCase());
  const picks = (cal: CalDavCalendar) => [cal.name.toLowerCase(), cal.slug.toLowerCase()];
  return calendars.filter((cal) =>
    (wanted.length === 0 || picks(cal).some((key) => wanted.includes(key))) &&
    !picks(cal).some((key) => skipped.includes(key)));
}

/** Every VEVENT in the window across this feed's calendars, recurrences expanded by the server. */
export async function listCalDavEvents(
  config: CalDavConfig,
  window: { timeMin: string; timeMax: string },
): Promise<CalDavItem[]> {
  const calendars = await discoverCalendars(config);
  if (calendars.length === 0) throw new CalDavError('auth', 'no event calendars found at that CalDAV URL');
  const out: CalDavItem[] = [];
  for (const calendar of calendars) {
    const { text } = await send(config, calendar.url, 'report', reportBody(window), '1');
    for (const ics of calendarDataBlocks(text)) {
      for (const event of parseIcsEvents(ics)) out.push({ event, calendar });
    }
  }
  return out;
}

// ── The multistatus reply ────────────────────────────────────────────────────

function decodeXml(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** The text of every `calendar-data` element, whatever prefix the server chose. */
export function calendarDataBlocks(xml: string): string[] {
  const out: string[] = [];
  const pattern = /<(?:[\w-]+:)?calendar-data\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?calendar-data>/gi;
  for (const [, inner] of xml.matchAll(pattern)) {
    const ics = decodeXml(inner!).trim();
    if (ics) out.push(ics);
  }
  return out;
}

// ── iCalendar ────────────────────────────────────────────────────────────────

type Prop = { name: string; params: Record<string, string>; value: string };

/** RFC 5545 §3.1: a line that starts with a space or a tab continues the one before. */
function unfold(ics: string): string[] {
  return ics.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

function parseLine(line: string): Prop | null {
  // The value starts at the first colon that is not inside a quoted parameter.
  let quoted = false;
  let split = -1;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') quoted = !quoted;
    else if (ch === ':' && !quoted) {
      split = i;
      break;
    }
  }
  if (split < 0) return null;
  const [rawName, ...rawParams] = line.slice(0, split).split(';');
  const params: Record<string, string> = {};
  for (const param of rawParams) {
    const eq = param.indexOf('=');
    if (eq > 0) params[param.slice(0, eq).toUpperCase()] = param.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: rawName!.toUpperCase(), params, value: line.slice(split + 1) };
}

function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_, ch: string) => (ch === 'n' || ch === 'N' ? '\n' : ch));
}

function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * A DTSTART/DTEND as Google would have sent it: `{ date }` for a whole day,
 * `{ dateTime }` (an ISO instant) for a time. A TZID the runtime does not know
 * (some Windows-style names) and a floating time are read in the house zone.
 */
export function icsTime(prop: Prop | undefined): { date?: string; dateTime?: string } | null {
  if (!prop) return null;
  const value = prop.value.trim();
  const date = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (date || prop.params.VALUE === 'DATE') {
    if (!date) return null;
    return { date: `${date[1]}-${date[2]}-${date[3]}` };
  }
  const time = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(value);
  if (!time) return null;
  const [, y, mo, d, h, mi, s, utc] = time;
  const day = `${y}-${mo}-${d}`;
  const clock = `${h}:${mi}:${s}`;
  if (utc) return { dateTime: new Date(`${day}T${clock}Z`).toISOString() };
  const zone = prop.params.TZID && isZone(prop.params.TZID) ? prop.params.TZID : tz();
  return { dateTime: new Date(instantOf(day, clock, zone)).toISOString() };
}

/** `P1D`, `PT1H30M`, `P2W`, `-PT15M` → ms. Unknown shapes are 0. */
export function durationMs(value: string): number {
  const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  if (!match) return 0;
  const [, sign, w, d, h, m, s] = match;
  const ms =
    (Number(w ?? 0) * 7 * 86_400 + Number(d ?? 0) * 86_400 + Number(h ?? 0) * 3600 +
      Number(m ?? 0) * 60 + Number(s ?? 0)) * 1000;
  return sign === '-' ? -ms : ms;
}

function addDays(day: string, days: number): string {
  const at = Date.parse(`${day}T00:00:00Z`) + days * 86_400_000;
  return new Date(at).toISOString().slice(0, 10);
}

/** One `.ics` document → the VEVENTs in it, each shaped like a Google instance. */
export function parseIcsEvents(ics: string): GoogleEvent[] {
  const out: GoogleEvent[] = [];
  let depth = 0; // nesting inside a VEVENT (a VALARM is one level deeper)
  let props: Prop[] = [];

  for (const line of unfold(ics)) {
    const upper = line.toUpperCase();
    if (upper.startsWith('BEGIN:')) {
      if (depth > 0) depth += 1;
      else if (upper === 'BEGIN:VEVENT') {
        depth = 1;
        props = [];
      }
      continue;
    }
    if (upper.startsWith('END:')) {
      if (depth > 1) depth -= 1;
      else if (depth === 1 && upper === 'END:VEVENT') {
        depth = 0;
        const event = toGoogleShape(props);
        if (event) out.push(event);
      }
      continue;
    }
    if (depth !== 1) continue;
    const prop = parseLine(line);
    if (prop) props.push(prop);
  }
  return out;
}

function toGoogleShape(props: Prop[]): GoogleEvent | null {
  const get = (name: string) => props.find((prop) => prop.name === name);
  const uid = get('UID')?.value.trim();
  const start = icsTime(get('DTSTART'));
  if (!uid || !start) return null;

  // One id per occurrence: an expanded recurrence repeats the UID and differs
  // only in RECURRENCE-ID.
  const recurrence = get('RECURRENCE-ID')?.value.trim();
  const id = recurrence ? `${uid}_${recurrence}` : uid;

  let end = icsTime(get('DTEND'));
  const duration = get('DURATION');
  if (!end && duration) {
    const ms = durationMs(duration.value);
    if (start.date) end = { date: addDays(start.date, Math.max(1, Math.round(ms / 86_400_000))) };
    else if (start.dateTime) end = { dateTime: new Date(Date.parse(start.dateTime) + ms).toISOString() };
  }

  const modified = icsTime(get('LAST-MODIFIED')) ?? icsTime(get('DTSTAMP'));
  const summary = get('SUMMARY');
  const location = get('LOCATION');
  return {
    id,
    status: get('STATUS')?.value.trim().toUpperCase() === 'CANCELLED' ? 'cancelled' : 'confirmed',
    summary: summary ? unescapeText(summary.value) : undefined,
    location: location ? unescapeText(location.value) : undefined,
    updated: modified?.dateTime,
    start,
    end: end ?? undefined,
  };
}
