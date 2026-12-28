/** Only the sensors named in the local configuration can leave the HA cache. */
import { currentHomeAssistant, type HomeAssistantClient } from '../../../ha.ts';
import { badRequest } from '../../../lib/http.ts';
import { currentHouse } from '../house.ts';
import type { TogetherContext } from './core.ts';

type Health = 'ok' | 'attention' | 'unknown';
type Monitor = { label: string; kind: string; health: Health; value: string; percent?: number };
type Device = { label: string; watts: number | null; overStandby: boolean };
type Spot = { label: string; floor: number; x: number; y: number };
type Room = Spot & { devices: Device[]; watts: number | null };
type Fields = Record<string, unknown>;

const names = new Map([
  ['nas', 'TrueNAS'], ['storage', 'Storage'], ['docker', 'Docker'],
  ['backup', 'Backup'], ['network', 'Internet'], ['device', 'Device'],
]);

function entries(value: unknown): Fields[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 100).map(entry =>
    entry && typeof entry === 'object' && !Array.isArray(entry) ? entry as Fields : {});
}

function sensor(ha: HomeAssistantClient | undefined, entity: unknown) {
  if (typeof entity !== 'string' || !/^(binary_sensor|sensor|switch)\.[a-z0-9_]+$/.test(entity)) return;
  const s = ha?.getState(entity);
  if (s && s.state.trim() && !['unknown', 'unavailable'].includes(s.state)) return s;
}

const short = (v: unknown, fallback: string) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, 42) : fallback;
const limit = (v: unknown, max: number) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null;
const health = (ok: boolean): Health => ok ? 'ok' : 'attention';

function monitor(ha: HomeAssistantClient | undefined, config: Fields, now: number): Monitor {
  const kind = typeof config.kind === 'string' ? names.get(config.kind) : undefined;
  const base = { label: short(config.label, kind ?? 'Check settings'), kind: kind ?? 'Monitor' };
  const missing: Monitor = { ...base, health: 'unknown', value: 'No reading' };
  const source = sensor(ha, config.entity);
  if (!kind || !source) return missing;
  const { state } = source;

  if (config.kind === 'storage') {
    const percent = limit(Number(state), 100);
    if (percent === null || source.attributes.unit_of_measurement !== '%') return missing;
    const threshold = limit(config.warnAt, 100) ?? 85;
    return { ...base, health: health(percent < threshold), percent, value: percent + '% used' };
  }
  if (config.kind === 'backup') {
    // Age since the actual last success, independent of HA poll timestamps.
    if (!/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:?\d\d)$/.test(state)) return missing;
    const hours = (now - Date.parse(state)) / 3_600_000;
    if (!Number.isFinite(hours) || hours < 0) return missing;
    const threshold = limit(config.maxHours, 8760) ?? 30;
    const age = hours < 1 ? Math.floor(hours * 60) + 'm' : Math.floor(hours) + 'h';
    return { ...base, health: health(hours <= threshold), value: age + ' ago' };
  }
  const good = typeof config.healthy === 'string' ? [config.healthy.toLowerCase()]
    : ['on', 'ok', 'healthy', 'online', 'running', 'connected', 'up'];
  return { ...base, health: health(good.includes(state.toLowerCase())), value: short(state, 'No reading') };
}

function spot(id: unknown): Spot | null {
  const room = typeof id === 'string' ? currentHouse().roomById.get(id) : undefined;
  return room ? { label: room.label, floor: room.floor, x: room.cx, y: room.cy } : null;
}

function sum(watts: Array<number | null>) {
  const valid = watts.filter(w => w !== null);
  return valid.length ? Math.round(valid.reduce((s, w) => s + w, 0) * 100) / 100 : null;
}

function powerRooms(ha: HomeAssistantClient | undefined, power: unknown): Room[] {
  const seen = new Set<string>();
  const rooms = new Map<string, Room>();
  for (const meter of entries(power)) {
    const location = spot(meter.room);
    const key = location ? String(meter.room) : '';
    const room: Room = rooms.get(key) ?? {
      ...(location ?? { label: 'Check room settings', floor: 0, x: 0, y: 0 }), devices: [], watts: null,
    };
    const s = sensor(ha, meter.entity);
    const unit = s?.attributes.unit_of_measurement;
    const multiplier = unit === 'W' ? 1 : unit === 'kW' ? 1000 : null;
    const watts = s && !seen.has(s.entity_id) && multiplier && location
      ? limit(Number(s.state) * multiplier, 1_000_000) : null;
    if (watts !== null && s) seen.add(s.entity_id);
    const baseline = limit(meter.standby, 1_000_000);
    const overStandby = watts !== null && baseline !== null && watts > baseline;
    room.devices.push({ label: short(meter.label, 'Power meter'), watts, overStandby });
    rooms.set(key, room);
  }
  for (const room of rooms.values()) {
    room.devices.sort((a, b) => (b.watts ?? -1) - (a.watts ?? -1));
    room.watts = sum(room.devices.map(m => m.watts));
  }
  return [...rooms.values()].sort((a, b) => (b.watts ?? -1) - (a.watts ?? -1));
}

export function read(ctx: TogetherContext) {
  const { config } = ctx;
  const current = currentHomeAssistant();
  const ha = current?.getSync().fresh ? current : undefined;
  const monitors = entries(config.monitors).map(m => monitor(ha, m, ctx.now));
  const rooms = powerRooms(ha, config.power);
  const devices = rooms.flatMap(r => r.devices);
  const watts = sum(rooms.map(r => r.watts));
  const missingMeters = devices.filter(d => d.watts === null).length;
  const rate = limit(config.rate, 10_000);
  const plan = currentHouse().plan?.view;
  return {
    ...(plan ? { plan } : {}),
    connected: !!ha, location: spot(config.room), monitors, rooms, watts, missingMeters,
    attention: monitors.filter(m => m.health === 'attention').length,
    unknown: monitors.filter(m => m.health === 'unknown').length + missingMeters,
    ghosts: devices.filter(d => d.overStandby).length,
    currency: typeof config.currency === 'string' && /^[A-Z]{3}$/.test(config.currency) ? config.currency : 'USD',
    dailyCost: rate !== null && watts !== null ? watts * 24 * rate / 1000 : null,
  };
}

export function act(_ctx: TogetherContext, _action: string, _body: Fields): never {
  throw badRequest('The utility room is read only.');
}
