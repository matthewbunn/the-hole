import { afterEach, expect, test } from 'bun:test';
import { configureHomeAssistant, type HomeAssistantClient } from '../server/ha.ts';
import type { TogetherContext } from '../server/modules/map/together/core.ts';
import { act, read } from '../server/modules/map/together/utility.ts';

afterEach(() => configureHomeAssistant(null));
const now = Date.parse('2026-03-01T08:00:00Z');

function fixture(fresh = true) {
  const readings = [
    ['pool', 'ONLINE'], ['containers', 'exited'], ['used', '85', '%'], ['backup', '2026-02-28T01:00:00Z'],
    ['internet', 'on'], ['host', 'unavailable'], ['desk', '100', 'W'], ['lamp', '0.025', 'kW'],
    ['fan', '12', 'W'], ['bad', '1234', 'kWh'], ['invalid', '-1', 'W'],
  ].map(([id, state, unit_of_measurement]) => ({
    entity_id: 'sensor.' + id, state, attributes: { unit_of_measurement, secret: 'private' },
  }));
  configureHomeAssistant({
    getState: (entity: string) => readings.find(r => r.entity_id === entity),
    getSync: () => ({ fresh }),
  } as HomeAssistantClient);
  return { now, config: {
    room: 'study', rate: 0.20, currency: 'CAD',
    monitors: [
      { kind: 'nas', entity: 'sensor.pool' }, { kind: 'storage', entity: 'sensor.used' },
      { kind: 'docker', entity: 'sensor.containers' }, { kind: 'backup', entity: 'sensor.backup' },
      { kind: 'network', entity: 'sensor.internet' }, { kind: 'device', entity: 'sensor.host' },
    ],
    power: [
      { room: 'study', label: 'Desk', entity: 'sensor.desk', standby: 10 },
      { room: 'study', label: 'Lamp', entity: 'sensor.lamp' },
      { room: 'living', label: 'Fan', entity: 'sensor.fan', standby: 20 },
    ],
  } } as unknown as TogetherContext;
}

test('utility room reports distinct appliance health, backup age and actual measured loads by room', () => {
  const v = read(fixture());
  expect(v.connected).toBe(true);
  expect(v.location?.label).toBe('Study');
  expect(v.monitors.map(m => m.health)).toEqual(['ok', 'attention', 'attention', 'attention', 'ok', 'unknown']);
  expect(v.monitors[1].percent).toBe(85);
  expect(v.monitors[3].value).toBe('31h ago');
  expect(v.attention).toBe(3);
  expect(v.unknown).toBe(1);
  expect(v.rooms.map(r => [r.label, r.watts])).toEqual([['Study', 125], ['Living Room', 12]]);
  expect(v.ghosts).toBe(1);
  expect(v.watts).toBe(137);
  expect(v.currency).toBe('CAD');
  expect(v.dailyCost).toBeCloseTo(0.6576);
  expect(JSON.stringify(v)).not.toMatch(/private|sensor\./);
});

test('missing, duplicate, negative and energy readings never inflate watts or imply zero', () => {
  const ctx = fixture();
  ctx.config.power = ['desk', 'desk', 'bad', 'invalid', 'missing'].map(id => ({ entity: 'sensor.' + id, room: 'study' }));
  const v = read(ctx);
  expect(v.watts).toBe(100);
  expect(v.missingMeters).toBe(4);
  const stale = read(fixture(false));
  expect(stale.unknown).toBe(9);
  expect(stale.watts).toBeNull();
  expect(stale.dailyCost).toBeNull();
  expect(stale.connected).toBeFalse();
});

test('a new or misconfigured utility room never shows synthetic values or accepts commands', () => {
  const ctx = fixture();
  ctx.config = { monitors: [null, 'bad'], power: [{}], room: 'unknown' };
  expect(read(ctx)).toMatchObject({ attention: 0, unknown: 3, watts: null, location: null });
  ctx.config = {};
  expect(read(ctx)).toMatchObject({ monitors: [], rooms: [], dailyCost: null });
  expect(() => act(ctx, 'command', {})).toThrow(/read only/);
});
