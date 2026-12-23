/**
 * THE HOUSE IN THE OUTSIDE PICTURE (docs/LIVE-HOUSE.md): which lamp in the
 * picture is which light, what the labels beside it say, and the household's
 * own pictures.
 *
 * What is what comes from a small JSON file, never from the wall or the code:
 *
 *   data/house.local.json  (or the path in BURROW_HOUSE_CONFIG)
 *   { "lights": { "porch": "light.front_porch", "living": "light.living_room" },
 *     "labels": [
 *       { "place": "garage", "name": "Garage door", "entity": "cover.garage_door" },
 *       { "place": "car", "name": "Car", "entity": "binary_sensor.car_charging", "also": "sensor.car_battery" },
 *       { "place": "porch", "light": "porch" } ] }
 *
 * The names on the left ("porch", "garage") are the picture's own: the made-up
 * house lists them in client/public/house/sample/house.json, and a household's
 * own picture lists them in its house.json, in data/house/ (or the folder in
 * BURROW_HOUSE_DIR). With no folder the made-up house is shown.
 *
 * A label only says what one named entity says, in a few plain words. Nothing
 * here commands anything: a lamp is switched by the Map's own route, which
 * checks the device, and a door, a lock or a car is only read.
 */
import { closeSync, constants, fstatSync, openSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { HAState } from '../../ha.ts';
import { rasterInfo } from './artwork.ts';

// ---------------------------------------------------------------- what is what

export type HouseLabelConfig = { place: string; name: string | null; light: string } | { place: string; name: string; entity: string; also: string | null };
export type HouseConfig = { lights: Readonly<Record<string, string>>; labels: readonly HouseLabelConfig[] };

const NAME = /^[a-z][a-z0-9-]{0,23}$/;
const LIGHT = /^(light|switch)\.[a-z0-9_]+$/;
/** Only things that say something about the house itself; never a camera, a person or a script. */
const TELLS = /^(binary_sensor|climate|cover|device_tracker|light|lock|sensor|switch|valve)\.[a-z0-9_]+$/;
const MOST_LIGHTS = 14;
const MOST_LABELS = 8;
const EMPTY: HouseConfig = { lights: {}, labels: [] };

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const shortText = (value: unknown, most: number): string | null => (typeof value === 'string' && value.trim() ? value.trim().slice(0, most) : null);
const matching = (value: unknown, shape: RegExp): string | null => (typeof value === 'string' && value.length <= 120 && shape.test(value) ? value : null);

/** Read and check the file's content; a broken entry is left out rather than taking the page down. */
export function parseHouseConfig(raw: unknown): HouseConfig {
  if (!isObject(raw)) return EMPTY;
  const lights: Record<string, string> = {};
  for (const [id, entity] of Object.entries(isObject(raw.lights) ? raw.lights : {}).slice(0, MOST_LIGHTS)) {
    const device = matching(entity, LIGHT);
    if (NAME.test(id) && device) lights[id] = device;
  }
  const labels: HouseLabelConfig[] = [];
  for (const entry of Array.isArray(raw.labels) ? raw.labels : []) {
    if (labels.length === MOST_LABELS) break;
    if (!isObject(entry)) continue;
    const place = matching(entry.place, NAME);
    if (!place || labels.some((label) => label.place === place)) continue;
    const name = shortText(entry.name, 24);
    const light = matching(entry.light, NAME);
    const entity = matching(entry.entity, TELLS);
    if (light && lights[light]) labels.push({ place, name, light });
    else if (name && entity) labels.push({ place, name, entity, also: matching(entry.also, TELLS) });
  }
  return { lights, labels };
}

export function houseConfigPath(env: Record<string, string | undefined> = process.env): string {
  return env.BURROW_HOUSE_CONFIG?.trim() || join(import.meta.dir, '..', '..', '..', 'data', 'house.local.json');
}

let configHeld: { path: string; mtime: number; config: HouseConfig } | null = null;
/** The file as it stands, read again only when it was changed. */
export function readHouseConfig(): HouseConfig {
  const path = houseConfigPath();
  try {
    const mtime = statSync(path).mtimeMs;
    if (configHeld?.path !== path || configHeld.mtime !== mtime) configHeld = { path, mtime, config: parseHouseConfig(JSON.parse(readFileSync(path, 'utf8'))) };
    return configHeld.config;
  } catch {
    return EMPTY;
  }
}

// ---------------------------------------------------------------- what a label says

/** `on` and `off` are a lamp's; `flow` is power coming in; `look` is worth a look; `unknown` is no answer. */
export type HouseTone = 'on' | 'off' | 'plain' | 'flow' | 'look' | 'unknown';
export type HouseWords = { value: string; unit: string | null; tone: HouseTone };

const CANNOT_TELL: HouseWords = { value: 'Can’t tell', unit: null, tone: 'unknown' };
const says = (value: string, tone: HouseTone = 'plain', unit: string | null = null): HouseWords => ({ value, unit, tone });
const COVERS_LEFT_OPEN = new Set(['door', 'garage', 'gate']);
const OPENINGS = new Set(['door', 'garage_door', 'opening', 'window']);
const ALARMS = new Set(['carbon_monoxide', 'gas', 'moisture', 'problem', 'safety', 'smoke', 'tamper']);
const MOVING: Readonly<Record<string, string>> = { closing: 'Closing', opening: 'Opening', locking: 'Locking', unlocking: 'Unlocking' };

function number(value: number, unit: string, deviceClass: unknown): HouseWords {
  if (deviceClass === 'power' || unit === 'W' || unit === 'kW') {
    const watts = unit === 'kW' ? value * 1_000 : value;
    const tone = watts > 0 ? 'flow' : 'plain';
    return Math.abs(watts) < 100 ? says(String(Math.round(watts)), tone, 'W') : says((watts / 1_000).toFixed(2), tone, 'kW');
  }
  if (unit.startsWith('°')) return says(`${Math.round(value)}°`);
  if (unit === '%') return says(`${Math.round(value)}%`);
  return says(String(Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 10) / 10), 'plain', unit.slice(0, 8) || null);
}

/** One entity's state in a word or a number a person would say. */
export function houseWords(state: HAState | undefined): HouseWords {
  if (!state || state.state === 'unavailable' || state.state === 'unknown') return CANNOT_TELL;
  const domain = state.entity_id.split('.')[0];
  const kind = state.attributes.device_class;
  const on = state.state === 'on';
  switch (domain) {
    case 'light':
    case 'switch':
      return on ? says('On', 'on') : state.state === 'off' ? says('Off', 'off') : CANNOT_TELL;
    case 'lock':
      if (state.state === 'locked') return says('Locked');
      if (state.state === 'unlocked' || state.state === 'open') return says('Unlocked', 'look');
      return state.state === 'jammed' ? says('Jammed', 'look') : MOVING[state.state] ? says(MOVING[state.state]!) : CANNOT_TELL;
    case 'cover':
    case 'valve':
      if (state.state === 'closed') return says('Closed');
      if (state.state === 'open') return says('Open', domain === 'valve' || COVERS_LEFT_OPEN.has(String(kind)) ? 'look' : 'plain');
      return MOVING[state.state] ? says(MOVING[state.state]!) : CANNOT_TELL;
    case 'device_tracker':
      return state.state === 'home' ? says('Home') : says('Away');
    case 'climate': {
      const temperature = state.attributes.current_temperature;
      return typeof temperature === 'number' && Number.isFinite(temperature) ? says(`${Math.round(temperature)}°`) : CANNOT_TELL;
    }
    case 'binary_sensor':
      if (!on && state.state !== 'off') return CANNOT_TELL;
      if (OPENINGS.has(String(kind))) return on ? says('Open', 'look') : says('Closed');
      if (kind === 'moisture') return on ? says('Wet', 'look') : says('Dry');
      if (ALARMS.has(String(kind))) return on ? says('Check it', 'look') : says('Fine');
      if (kind === 'battery_charging') return on ? says('Charging', 'flow') : says('Not charging');
      if (kind === 'plug') return on ? says('Plugged in') : says('Unplugged');
      return on ? says('On', 'on') : says('Off', 'off');
    default: {
      const value = state.state.trim() === '' ? NaN : Number(state.state);
      if (Number.isFinite(value)) return number(value, String(state.attributes.unit_of_measurement ?? ''), kind);
      const words = state.state.replaceAll('_', ' ').trim().slice(0, 20);
      return words ? says(words[0]!.toUpperCase() + words.slice(1)) : CANNOT_TELL;
    }
  }
}

/** A label with a second thing beside the first, such as "Charging 82%". */
export function labelWords(state: HAState | undefined, also: HAState | undefined): HouseWords {
  const words = houseWords(state);
  if (!also || words.tone === 'unknown' || words.unit) return words;
  const more = houseWords(also);
  return more.tone === 'unknown' ? words : { ...words, unit: more.unit ? `${more.value} ${more.unit}` : more.value };
}

// ---------------------------------------------------------------- the household's own pictures

type Box = [number, number, number, number];
type Pictures = { looks: Record<string, string>; glows: Record<string, { src: string; box: Box }> };
/** One house's pictures and where things stand in them, all in the picture's own px. The sample's house.json has the same shape. */
export type HouseManifest = {
  width: number;
  height: number;
  /** Where the land ends, in px from the top. */
  horizon: number;
  bare: Pictures;
  snow?: Pictures;
  far?: string;
  /** The picture's lamps: what each is called, and the part of the picture that switches it. */
  lights: Record<string, { name: string; spot: Box }>;
  /** Where a label can stand: the thing itself, the label's own corner, and for power the way it comes in, as an SVG path. */
  places: Record<string, { at: [number, number]; tag: [number, number]; path?: string }>;
};

const LOOKS = ['clear', 'overcast', 'dusk', 'night'];
const FILE = /^[a-z0-9][a-z0-9_-]{0,48}\.(webp|jpg|jpeg|png)$/;
const MOST_BYTES = 8 * 1_024 * 1_024;

const inside = (value: unknown, most: number): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= -most && value <= 2 * most ? value : null);
const numbers = (value: unknown, count: number): number[] | null => (Array.isArray(value) && value.length === count && value.every((n) => inside(n, 4_096) !== null) ? (value as number[]) : null);

/** Check a house.json; null when it is not one, with every broken part left out. */
export function parseHouseManifest(raw: unknown): HouseManifest | null {
  if (!isObject(raw)) return null;
  const { width, height } = raw;
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isInteger(width) || !Number.isInteger(height) || width < 320 || height < 180 || width > 4_096 || height > 4_096) return null;
  const pictures = (value: unknown): Pictures | null => {
    if (!isObject(value) || !isObject(value.looks)) return null;
    const { looks: named } = value;
    const looks = Object.fromEntries(LOOKS.flatMap((look) => { const src = matching(named[look], FILE); return src ? [[look, src]] : []; }));
    if (!Object.keys(looks).length) return null;
    const glows: Pictures['glows'] = {};
    for (const [id, glow] of Object.entries(isObject(value.glows) ? value.glows : {}).slice(0, MOST_LIGHTS)) {
      const src = isObject(glow) ? matching(glow.src, FILE) : null;
      const box = isObject(glow) ? numbers(glow.box, 4) : null;
      if (NAME.test(id) && src && box) glows[id] = { src, box: box as Box };
    }
    return { looks, glows };
  };
  const bare = pictures(raw.bare);
  if (!bare) return null;
  const snow = pictures(raw.snow);
  const far = matching(raw.far, FILE);
  const lights: HouseManifest['lights'] = {};
  for (const [id, light] of Object.entries(isObject(raw.lights) ? raw.lights : {}).slice(0, MOST_LIGHTS)) {
    const name = isObject(light) ? shortText(light.name, 24) : null;
    const spot = isObject(light) ? numbers(light.spot, 4) : null;
    if (NAME.test(id) && name && spot) lights[id] = { name, spot: spot as Box };
  }
  const places: HouseManifest['places'] = {};
  for (const [id, place] of Object.entries(isObject(raw.places) ? raw.places : {}).slice(0, 24)) {
    const at = isObject(place) ? numbers(place.at, 2) : null;
    const tag = isObject(place) ? numbers(place.tag, 2) : null;
    if (!NAME.test(id) || !at || !tag) continue;
    const path = isObject(place) ? matching(place.path, /^M[0-9MCLQSVHZ ,.-]+$/) : null;
    places[id] = { at: at as [number, number], tag: tag as [number, number], ...(path ? { path } : {}) };
  }
  const horizon = inside(raw.horizon, height);
  return { width, height, horizon: horizon === null ? Math.round(height / 3) : Math.min(height, Math.max(0, horizon)), bare, ...(snow ? { snow } : {}), ...(far ? { far } : {}), lights, places };
}

export function houseFolder(env: Record<string, string | undefined> = process.env): string {
  return env.BURROW_HOUSE_DIR?.trim() || join(import.meta.dir, '..', '..', '..', 'data', 'house');
}

let manifestHeld: { path: string; mtime: number; manifest: HouseManifest | null } | null = null;
/** The household's own house, or null: then the made-up one is shown. */
export function ownHouse(): HouseManifest | null {
  const path = join(houseFolder(), 'house.json');
  try {
    const mtime = statSync(path).mtimeMs;
    if (manifestHeld?.path !== path || manifestHeld.mtime !== mtime) manifestHeld = { path, mtime, manifest: parseHouseManifest(JSON.parse(readFileSync(path, 'utf8'))) };
    return manifestHeld.manifest;
  } catch {
    return null;
  }
}

/** Every picture a house names; nothing else in the folder is ever handed out. */
export function houseFiles(house: HouseManifest): Set<string> {
  const files = new Set<string>(house.far ? [house.far] : []);
  for (const set of [house.bare, house.snow]) {
    if (!set) continue;
    for (const src of Object.values(set.looks)) files.add(src);
    for (const glow of Object.values(set.glows)) files.add(glow.src);
  }
  return files;
}

/** One of the household's own pictures, checked by its own first bytes; null for anything else. */
export function housePicture(name: string): { bytes: Uint8Array<ArrayBuffer>; mime: string } | null {
  const house = ownHouse();
  if (!house || !houseFiles(house).has(name)) return null;
  let file: number | null = null;
  try {
    // A link in the folder is not followed: only a real file of this folder is read.
    file = openSync(join(houseFolder(), name), constants.O_RDONLY | constants.O_NOFOLLOW);
    const { size } = fstatSync(file);
    if (!fstatSync(file).isFile() || size === 0 || size > MOST_BYTES) return null;
    const bytes = readFileSync(file);
    const info = rasterInfo(bytes);
    return info ? { bytes, mime: info.mime } : null;
  } catch {
    return null;
  } finally {
    if (file !== null) closeSync(file);
  }
}

/** Changes whenever a picture or the file that lists them does, so a browser may keep each picture for good. */
export function houseVersion(): string {
  const house = ownHouse();
  if (!house) return '0';
  let newest = manifestHeld?.mtime ?? 0;
  for (const name of houseFiles(house)) {
    try { newest = Math.max(newest, statSync(join(houseFolder(), name)).mtimeMs); } catch { /* a missing picture is only left out */ }
  }
  return Math.round(newest).toString(36);
}
