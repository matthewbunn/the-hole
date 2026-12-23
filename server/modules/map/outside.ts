/**
 * OUTSIDE, server side (docs/LIVE-HOUSE.md): what the living picture of the
 * house needs that the wall is not already told. It travels as `outside`, next
 * to `weather`, in the Map's wall block, and by a route of its own to the page
 * while it is open, on the wall and on a signed-in phone or computer.
 *
 * - Nothing is on until someone turns it on (`outside_page`, `outside_board`,
 *   `outside_rest` in the wall's settings, or BURROW_OUTSIDE). While all three
 *   are off there is no key on the panel and no read of the house.
 * - The hours ahead come through the same single forecast door as the days
 *   (`HomeAssistantClient.weatherHours`), kept apart from them: a source that
 *   has no hours costs the wall its curve, never its days. The rules for age
 *   are the days' own (`weather.ts`).
 * - The sun's own times come from the house (`sun.sun`), and the place the sun
 *   and moon are drawn for is whole degrees (`roughPlace`). Without either,
 *   nothing is guessed: no times, and a sun that keeps plain clock hours.
 * - Snow lies for a day after the last of it, unless it has turned mild since.
 *   That is remembered here, in memory, and forgotten by a restart.
 * - What the labels say, and the household's own pictures, are told only to a
 *   viewer on the wall's own network or signed in (`outside-house.ts`).
 */
import type { HAForecastHour, HAState, HomeAssistantClient } from '../../ha.ts';
import { demoHouse, isMapDemo } from '../../demo/index.ts';
import { json, notFound } from '../../lib/http.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import { outsideDefaults } from '../../lib/wall-options.ts';
import type { PanelApiCtx } from '../../module.ts';
import { housePicture, houseVersion, labelWords, ownHouse, readHouseConfig, type HouseWords } from './outside-house.ts';
import type { HouseSettings } from './settings.ts';
import { chancesAhead, FORECAST_EVERY_MS, FORECAST_RETRY_MS, readingNow, WEATHER_MAX_AGE_MS, weatherEntity, type WeatherView } from './weather.ts';

/** The lane switch (server/lib/lane-seams.ts). */
export const READY: boolean = true;

/** One hour ahead; the wall draws its curve from these. An unknown sky is ''. */
export type OutsideHourView = { at: string; condition: string; temperature: number } & Pick<HAForecastHour, 'chance' | 'wind' | 'bearing' | 'humidity'>;

/** One label beside the house: a light says On or Off from its own device, anything else in the words made here. */
export type OutsideLabelView = { place: string; name: string | null; light: string } | ({ place: string; name: string } & HouseWords);

/** Shaped like `MapOutside` in `client/src/api.ts`. */
export type OutsideView = {
  /** Where the picture shows: its own page, the sky behind the home board, the resting screen. */
  page: boolean;
  board: boolean;
  rest: boolean;
  motion: boolean;
  quality: 'auto' | 'low' | 'medium';
  /** The house and its weather are made up (demo mode), and every screen says so. */
  sample: boolean;
  /** The house answers now. While it does not, no light and no label is known. */
  connected: boolean;
  place: { lat: number; lon: number } | null;
  sun: { up: boolean; rising: string | null; setting: string | null } | null;
  hours: OutsideHourView[];
  /** When the house gave the hours, or null with none; the wall withholds hours held over two hours, as it does the days. */
  hours_at: string | null;
  /** The chance of rain or snow on each day of `weather.forecast` that has one, by day. */
  chances: Record<string, number>;
  /** The rest of the reading now, as far as the weather entity gives it; null with no reading or an old one. */
  air: {
    feels: number | null;
    humidity: number | null;
    wind: number | null;
    wind_unit: string | null;
    bearing: number | null;
    pressure: number | null;
    pressure_unit: string | null;
    uv: number | null;
    cloud: number | null;
  } | null;
  /** Snow is lying. */
  snow: boolean;
  /** The household's own pictures, by a version that changes when they do; null shows the made-up house. */
  house: string | null;
  /** Which map device each of the picture's lamps is, and whether it is on; null when that cannot be told. */
  lights: Record<string, { entity: string; on: boolean | null }>;
  labels: OutsideLabelView[];
};

const HOUR = 60 * 60 * 1_000;
/** From this hour to the same one tomorrow. */
export const OUTSIDE_HOURS = 25;
/** A house does not move; its place is asked again once a day in case the setting was filled in. */
const PLACE_EVERY_MS = 24 * HOUR;
const SNOW_LIES_MS = 24 * HOUR;
/** Home Assistant's flag for a weather entity that gives hours (WeatherEntityFeature.FORECAST_HOURLY). */
const GIVES_HOURS = 2;

// ---------------------------------------------------------------- read now and then, kept in memory

type Kept<T> = { value: T; readAt: number | null; triedAt: number | null; ok: boolean; reading?: Promise<void> };
type Held = { entity: string | null; hours: Kept<readonly HAForecastHour[]>; place: Kept<OutsideView['place']>; snowedAt: number | null };
const houses = new WeakMap<HomeAssistantClient, Held>();
const never = <T>(value: T): Kept<T> => ({ value, readAt: null, triedAt: null, ok: false });

function heldFor(client: HomeAssistantClient, entity: string | null): Held {
  let held = houses.get(client);
  if (!held || held.entity !== entity) {
    held = { entity, hours: never([]), place: held?.place ?? never(null), snowedAt: null };
    houses.set(client, held);
  }
  return held;
}

/** Read again when it is due, one read at a time and without waiting for it. A failure keeps what was held and is tried again sooner. */
function keep<T>(kept: Kept<T>, at: number, every: number, read: () => Promise<T>): void {
  if (kept.reading || (kept.triedAt !== null && at - kept.triedAt < (kept.ok ? every : FORECAST_RETRY_MS))) return;
  kept.triedAt = at;
  kept.reading = read()
    .then((value) => { kept.value = value; kept.readAt = at; kept.ok = true; })
    .catch(() => { kept.ok = false; })
    .finally(() => { kept.reading = undefined; });
}

/** The reads in flight for this client, or a settled promise; for tests. */
export async function outsideSettled(client: HomeAssistantClient): Promise<void> {
  const held = houses.get(client);
  await Promise.all([held?.hours.reading, held?.place.reading]);
}

// ---------------------------------------------------------------- the view, pure

const finite = (value: unknown, low: number, high: number): number | null => (typeof value === 'number' && value >= low && value <= high ? value : null);
const word = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 && value.length <= 8 ? value : null);
const iso = (value: unknown): string | null => (typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null);

/** The hours from this one on, each with a temperature; none from a forecast read over two hours ago. */
export function hoursAhead(hours: readonly HAForecastHour[], readAt: number | null, at: number): OutsideHourView[] {
  if (readAt === null || at - readAt > WEATHER_MAX_AGE_MS || readAt - at > 60_000) return [];
  return hours
    .flatMap((hour) => (hour.temperature === null || Date.parse(hour.datetime) <= at - HOUR
      ? []
      : [{ at: hour.datetime, condition: hour.condition ?? '', temperature: hour.temperature, chance: hour.chance, wind: hour.wind, bearing: hour.bearing, humidity: hour.humidity }]))
    .sort((a, b) => a.at.localeCompare(b.at))
    .filter((hour, i, all) => hour.at !== all[i - 1]?.at)
    .slice(0, OUTSIDE_HOURS);
}

/** Whether the sun is up and when it next rises and sets, only as the house says it. */
export function sunNow(state: HAState | undefined): OutsideView['sun'] {
  if (state?.state !== 'above_horizon' && state?.state !== 'below_horizon') return null;
  return { up: state.state === 'above_horizon', rising: iso(state.attributes.next_rising), setting: iso(state.attributes.next_setting) };
}

/** The rest of the reading, each number only if the weather entity gives it. */
export function airNow({ attributes: air }: HAState): NonNullable<OutsideView['air']> {
  return {
    feels: finite(air.apparent_temperature, -200, 200),
    humidity: finite(air.humidity, 0, 100),
    wind: finite(air.wind_speed, 0, 400),
    wind_unit: word(air.wind_speed_unit),
    bearing: finite(air.wind_bearing, 0, 360),
    pressure: finite(air.pressure, 0, 2_000),
    pressure_unit: word(air.pressure_unit),
    uv: finite(air.uv_index, 0, 20),
    cloud: finite(air.cloud_coverage, 0, 100),
  };
}

/** Whether snow lies after this reading: it is snowing, or it did within a day and it has not turned mild since. */
export function snowedAt(before: number | null, now: WeatherView['now'], at: number): number | null {
  if (!now || now.stale) return before;
  if (now.condition === 'snowy' || now.condition === 'snowy-rainy') return at;
  const mild = now.unit === '°C' ? 3 : 37;
  return now.temperature !== null && now.temperature > mild ? null : before;
}

/** Whether the Outside page is on, for the tab a signed-in screen shows. */
export const pageIsOn = (settings: HouseSettings): boolean => settings.outside_page ?? outsideDefaults().outside_page;

/** What the wall or a signed-in screen is told, or undefined while every place it could show is off. */
export function outsideView(
  settings: HouseSettings,
  client: HomeAssistantClient | undefined,
  devices: readonly { entity_id: string; kind: string }[],
  viewer: { known: boolean },
  moment: Date,
): OutsideView | undefined {
  const { outside_page: page, outside_board: board, outside_rest: rest, outside_motion: motion, outside_quality: quality } = { ...outsideDefaults(), ...settings };
  if (!page && !board && !rest) return undefined;
  const at = moment.getTime();
  const connected = client?.getSync().fresh ?? false;
  const seen = (entity: string | null | undefined): HAState | undefined => (entity && connected ? client!.getState(entity) : undefined);

  const entity = weatherEntity();
  const held = client ? heldFor(client, entity) : null;
  const weather = client && entity ? client.getState(entity) : undefined;
  const now = readingNow(weather, connected, moment);
  if (client && held) {
    keep(held.place, at, PLACE_EVERY_MS, () => client.roughPlace());
    if (entity && (page || rest) && (Number(weather?.attributes.supported_features) & GIVES_HOURS)) {
      keep(held.hours, at, FORECAST_EVERY_MS, () => client.weatherHours(entity));
    }
    held.snowedAt = snowedAt(held.snowedAt, now, at);
  }
  const hours = held ? hoursAhead(held.hours.value, held.hours.readAt, at) : [];

  const demo = isMapDemo();
  const what = demo ? demoHouse() : readHouseConfig();
  const own = viewer.known && !demo && ownHouse() !== null;
  // Only what the Map itself shows and switches can be a lamp in the picture.
  const switches = new Set(devices.flatMap((device) => (device.kind === 'light' || device.kind === 'switch' ? [device.entity_id] : [])));
  const lights = Object.fromEntries(Object.entries(what.lights).flatMap(([lamp, device]) => {
    if (!switches.has(device)) return [];
    const state = seen(device)?.state;
    return [[lamp, { entity: device, on: state === 'on' ? true : state === 'off' ? false : null }]];
  }));
  return {
    page, board, rest, motion, quality, connected, sample: demo,
    place: held?.place.value ?? null,
    sun: sunNow(seen('sun.sun')),
    hours,
    hours_at: hours.length ? new Date(held!.hours.readAt!).toISOString() : null,
    chances: client && entity && (page || rest) ? chancesAhead(client, entity, moment) : {},
    air: weather && now && !now.stale ? airNow(weather) : null,
    snow: held !== null && held.snowedAt !== null && at - held.snowedAt < SNOW_LIES_MS,
    house: own ? houseVersion() : null,
    lights,
    labels: !viewer.known ? [] : what.labels.flatMap((label): OutsideLabelView[] => {
      if ('light' in label) return lights[label.light] ? [{ place: label.place, name: label.name, light: label.light }] : [];
      return [{ place: label.place, name: label.name, ...labelWords(seen(label.entity), seen(label.also)) }];
    }),
  };
}

// ---------------------------------------------------------------- the household's own pictures

/** Whether an address is on the wall's own network: only there is a login-free screen told about the real house. */
export const onTheWallsNetwork = (ip: string | undefined): boolean => inNets(ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1');

/**
 * `house.json`, checked and with nothing else in it, or one of the pictures it
 * names. The address of a picture carries the version, so a browser may keep it.
 */
export function houseAnswer(name: string): Response {
  if (name === 'house.json') {
    const house = ownHouse();
    if (!house) throw notFound('no pictures of this house');
    return json(house);
  }
  const picture = housePicture(name);
  if (!picture) throw notFound('no such picture');
  return new Response(picture.bytes, {
    headers: {
      'content-type': picture.mime,
      'cache-control': 'private, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'",
    },
  });
}

/** GET /house/<file>, for the wall's own network only. */
export function outsideApi(ctx: PanelApiCtx): Response | null {
  if (ctx.method !== 'GET' || !ctx.subPath.startsWith('/house/')) return null;
  if (!onTheWallsNetwork(ctx.ip)) throw notFound();
  return houseAnswer(ctx.subPath.slice('/house/'.length));
}
