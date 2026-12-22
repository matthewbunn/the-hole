import { currentHomeAssistant } from '../../../ha.ts';
import { badRequest, forbidden } from '../../../lib/http.ts';
import { rid } from '../../../lib/ids.ts';
import { exactKeys, validDay } from '../../../lib/restore.ts';
import { dayOf, instantOf } from '../../calendar/time.ts';
import { markCare, panelCare, undoCare } from '../care.ts';
import { object, type TogetherContext } from './core.ts';

type Visit = { id: string; pet: string; label: string; date: string; time: string; doneBy: string | null };
type State = { visits: Visit[]; acknowledged: number | null };
type Mark = { id: string; pet: string; item: string; at: string; via: string; by_user: string | null };
const empty = (): State => ({ visits: [], acknowledged: null });
const line = (s: unknown, length: number): s is string =>
  typeof s === 'string' && s.trim().length > 0 && s.length <= length && !/[\u0000-\u001f]/.test(s);
const time = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

export function validate(state: unknown): boolean {
  return object(state) && exactKeys(state, ['visits', 'acknowledged']) &&
    (state.acknowledged === null || Number.isSafeInteger(state.acknowledged)) &&
    Array.isArray(state.visits) && state.visits.length <= 100 &&
    state.visits.every(v => object(v) && exactKeys(v, ['id', 'pet', 'label', 'date', 'time', 'doneBy']) &&
      line(v.id, 50) && line(v.pet, 40) && line(v.label, 64) && validDay(v.date) && time(v.time) &&
      (v.doneBy === null || line(v.doneBy, 64))) &&
    new Set(state.visits.map(v => v.id)).size === state.visits.length;
}

// A momentary button or a binary contact. Never treat the initial "off" as a request.
// The HA automation for phone notifications listens to the same press independently.
function press(ctx: TogetherContext) {
  const entity = ctx.config.outsideButton;
  if (typeof entity !== 'string' || !/^(binary_sensor|button|input_button|event)\.[a-z0-9_]+$/.test(entity)) return null;
  const ha = currentHomeAssistant();
  if (!ha?.getSync().fresh) return null;
  const s = ha.getState(entity);
  if (!s) return null;
  const at = Date.parse(s.state === 'on' ? s.last_changed ?? '' : s.state);
  return at <= ctx.now && at > ctx.now - 900_000 ? at : null;
}

export function read(ctx: TogetherContext) {
  const state = ctx.load(empty());
  const by = (id: string | null) => ctx.people.find(p => p.id === id)?.name ?? 'Household';
  const marks = ctx.db.query<Mark, [string,string]>(
    'SELECT * FROM map_pet_care WHERE pet=? AND item=? ORDER BY at DESC, id DESC LIMIT 1');
  const pets = (panelCare(ctx.db, new Date(ctx.now))?.pets ?? []).map(pet => ({
    ...pet,
    items: pet.items.map(item => {
      const row = marks.get(pet.id, item.id);
      return {
        ...item, due: !item.due_at || Date.parse(item.due_at) <= ctx.now,
        by: row ? row.via === 'wall' ? 'Kitchen wall' : by(row.by_user) : null,
        undo_id: row && row.by_user === ctx.me?.id ? item.undo_id : null,
      };
    }),
  }));
  const visits = state.visits.filter(v => pets.some(pet => pet.id === v.pet))
    .map(v => ({ ...v, when: instantOf(v.date, v.time + ':00'),
      doneBy: v.doneBy ? ctx.people.find(p => p.username === v.doneBy)?.name ?? 'Household' : null }))
    .sort((a,b) => Number(!!a.doneBy) - Number(!!b.doneBy) || a.when - b.when);
  const at = press(ctx);
  return { pets, today: dayOf(ctx.now), visits: ctx.wall ? visits.filter(v => !v.doneBy).slice(0,3) : visits,
    request: at && at !== state.acknowledged ? at : null };
}

export function act(ctx: TogetherContext, action: string, body: Record<string, unknown>) {
  const me = ctx.me;
  if (ctx.wall || !me) throw forbidden();
  const state = ctx.load(empty());
  const view = read(ctx);
  const pet = view.pets.find(p => p.id === body.pet);
  const item = pet?.items.find(i => i.id === body.item);
  const visit = state.visits.find(v => v.id === body.id);
  switch (action) {
    case 'mark':
      // Two people looking at the same "due" row must not record a second dose.
      if (!pet || !item || body.last !== item.last_at || !item.due) throw badRequest('Check the latest care time before recording this again.');
      markCare(ctx.db, pet.id, item.id, 'portal', me.id);
      return;
    case 'undo':
      if (!item?.undo_id || item.undo_id !== body.id) throw badRequest('Only your most recent tap can be undone.');
      undoCare(ctx.db, item.undo_id);
      return;
    case 'visit':
      if (!pet || !line(body.label, 64) || !validDay(body.date) || !time(body.time)
          || state.visits.length >= 100) throw badRequest('Check the appointment and choose a pet, date and time.');
      state.visits.push({ id: rid('visit'), label: body.label.trim(), date: body.date, time: body.time, pet: pet.id, doneBy: null });
      break;
    case 'done':
      if (!visit || visit.doneBy) throw badRequest('This visit is no longer pending.');
      visit.doneBy = me.username;
      break;
    case 'remove':
      if (!visit) throw badRequest('Visit not found.');
      state.visits = state.visits.filter(v => v !== visit);
      break;
    case 'ack':
      if (!view.request || body.at !== view.request) throw badRequest('That request has expired.');
      state.acknowledged = view.request;
      break;
    default: throw badRequest('Unknown care action.');
  }
  ctx.save(state);
}
