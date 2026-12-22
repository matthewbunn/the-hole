import type { DB } from '../../../db.ts';
import { isCalendarDemo } from '../../../demo/index.ts';
import { currentHomeAssistant, type HomeAssistantClient } from '../../../ha.ts';
import { badRequest, forbidden, tooMany } from '../../../lib/http.ts';
import { viewFeeds } from '../../calendar/feeds.ts';
import { dayOf, clockLabel, shiftDay, tz } from '../../calendar/time.ts';
import { eventsBetween } from '../../calendar/view.ts';
import { panelCare } from '../care.ts';
import type { TogetherContext } from './core.ts';

const groups = ['doors', 'windows', 'lights', 'alarms'] as const;
type Group = typeof groups[number];
type Check = {
  group: Group | 'care';
  label: string;
  value: string;
  status: 'ok' | 'attention' | 'unknown';
};
type Sensor = { group: Group; label: string; entity: unknown };

function sensors(ctx: TogetherContext, ha?: HomeAssistantClient): Sensor[] {
  const mapped = ctx.db.query<{ entity_id: string; display_name: string; kind: string }, []>(
    `SELECT entity_id, display_name, kind FROM map_entities
      WHERE kind IN ('door','light') AND hidden = 0
        AND room IS NOT NULL AND floor IS NOT NULL AND x IS NOT NULL AND y IS NOT NULL
      ORDER BY display_name, entity_id`
  ).all().map(row => {
    const group: Group = row.kind === 'light' ? 'lights'
      : ha?.getState(row.entity_id)?.attributes.device_class === 'window' ? 'windows' : 'doors';
    return { group, label: row.display_name, entity: row.entity_id };
  });
  return groups.flatMap((group): Sensor[] => {
    const cfg = ctx.config[group];
    if (cfg === undefined) return mapped.filter(s => s.group === group);
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return [];
    return Object.entries(cfg).map(([label, entity]) => ({ group, label, entity }));
  });
}

function check(ha: HomeAssistantClient | undefined, sensor: Sensor, now: number): Check {
  const { group, entity } = sensor;
  const base = { group, label: sensor.label.trim().slice(0, 64) || 'Unnamed' };
  const unknown: Check = { ...base, status: 'unknown', value: 'No reading' };
  if (!ha || typeof entity !== 'string' || !/^[a-z0-9_]+\.[a-z0-9_]+$/.test(entity)) return unknown;
  const state = ha.getState(entity)?.state;
  if (!state || ['unknown', 'unavailable'].includes(state)) return unknown;
  const domain = entity.split('.')[0];
  const reading = (ok: boolean, value: string): Check => ({ ...base, status: ok ? 'ok' : 'attention', value });

  if (group === 'alarms') {
    if (domain === 'alarm_control_panel') {
      return reading(/^armed_(home|night|away|vacation|custom_bypass)$/.test(state), state.replaceAll('_', ' ').slice(0, 40));
    }
    if (domain === 'sensor' && /^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:?\d\d)$/.test(state)) {
      const at = Date.parse(state);
      if (!Number.isFinite(at)) return unknown;
      const day = dayOf(at);
      const date = day === dayOf(now) ? 'Today' : day === shiftDay(dayOf(now), 1) ? 'Tomorrow' : day;
      return reading(at > now, date + ' ' + clockLabel(at));
    }
    if (['binary_sensor', 'input_boolean', 'switch'].includes(domain) && ['on', 'off'].includes(state)) {
      return reading(state === 'on', state === 'on' ? 'Set' : 'Off');
    }
  } else if (group === 'lights') {
    if (['light', 'switch'].includes(domain) && ['on', 'off'].includes(state)) {
      return reading(state === 'off', state === 'off' ? 'Off' : 'On');
    }
  } else {
    if (domain === 'lock') return reading(state === 'locked', state === 'locked' ? 'Locked' : 'Check lock');
    if (domain === 'cover') return reading(state === 'closed', state === 'closed' ? 'Closed' : 'Check opening');
    if (domain === 'binary_sensor' && ['on', 'off'].includes(state)) {
      return reading(state === 'off', state === 'off' ? 'Closed' : 'Open');
    }
  }
  return unknown;
}

function petChecks(ctx: TogetherContext, tomorrow: string): Check[] {
  const care = panelCare(ctx.db, new Date(ctx.now));
  return care?.pets.flatMap(pet => pet.items.map((item): Check => {
    const due = item.due_at ? Date.parse(item.due_at) : null;
    const base = { group: 'care' as const, label: pet.name + ' · ' + item.label };
    if (!due || due <= ctx.now) return { ...base, status: 'attention', value: 'Due' };
    if (dayOf(due) < tomorrow) return { ...base, status: 'attention', value: 'Due ' + clockLabel(due) };
    return { ...base, status: 'ok', value: 'Done' };
  })) ?? [];
}

function agenda(ctx: TogetherContext, tomorrow: string) {
  if (!ctx.db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'calendar_events'").get()) {
    return { calendar: 'off', events: [] };
  }
  const feeds = viewFeeds(ctx.db, ctx.now).filter(feed => feed.state !== 'not_connected');
  const calendar = isCalendarDemo(ctx.db) ? 'demo' : !feeds.length ? 'local'
    : feeds.some(feed => feed.stale) ? 'stale' : 'connected';
  const events = eventsBetween(ctx.db, tomorrow, tomorrow, tz(), ctx.me?.id ?? '').map(event => ({
    title: ctx.wall ? 'Calendar event' : event.title.slice(0, 140),
    time: event.all_day ? 'All day' : event.days[0] < tomorrow ? 'Continues' : event.start_label,
  }));
  return { calendar, events };
}

const recent = new WeakMap<DB, number>();
const pending = new WeakSet<DB>();
function script(ctx: TogetherContext, ha?: HomeAssistantClient) {
  const id = ctx.config.script;
  return typeof id === 'string' && /^script\.[a-z0-9_]+$/.test(id)
    && ha?.getState(id)?.state === 'off' ? id : null;
}

export function read(ctx: TogetherContext) {
  const tomorrow = shiftDay(dayOf(ctx.now), 1);
  const current = currentHomeAssistant();
  const ha = current?.getSync().fresh ? current : undefined;
  const checks = sensors(ctx, current).map(s => check(ha, s, ctx.now)).concat(petChecks(ctx, tomorrow));
  const unmonitored = [...groups, 'care' as const].filter(group => !checks.some(c => c.group === group));
  const justSent = (recent.get(ctx.db) ?? -Infinity) > ctx.now - 30_000;
  return {
    connected: !!ha, tomorrow, ...agenda(ctx, tomorrow),
    checks, unmonitored,
    attention: checks.filter(c => c.status === 'attention').length,
    unknown: checks.filter(c => c.status === 'unknown').length + unmonitored.length,
    configured: !ctx.wall && !!ctx.config.script,
    canRun: !ctx.wall && !!ctx.me && !!script(ctx, ha) && !justSent && !pending.has(ctx.db),
    justSent,
  };
}

export async function act(ctx: TogetherContext, action: string, body: Record<string, unknown>) {
  if (ctx.wall || !ctx.me) throw forbidden();
  if (action !== 'run' || Object.keys(body).length) throw badRequest('Choose the goodnight routine.');
  const ha = currentHomeAssistant();
  const id = script(ctx, ha);
  if (!id || !ha?.getSync().fresh) throw badRequest('The goodnight routine is unavailable.');
  if (pending.has(ctx.db) || (recent.get(ctx.db) ?? -Infinity) > ctx.now - 30_000) {
    throw tooMany('The routine was just requested.');
  }
  // Reserve before yielding so two people cannot run the routine together.
  pending.add(ctx.db);
  try {
    const result = await ha.callService('user:' + ctx.me.id, id, 'script', 'turn_on', { momentary: true })
      .catch(() => null);
    if (!result?.ok) throw badRequest('Home Assistant did not confirm the request. Check the house before retrying.');
    recent.set(ctx.db, ctx.now);
  } finally {
    pending.delete(ctx.db);
  }
}
