/**
 * The house as an open Outside page knows it (docs/LIVE-HOUSE.md): read every
 * four seconds while someone can see the page, and every light the page
 * switches. The wall's page, the phone and the computer run on it.
 *
 * - A light shows the state that was asked for only while its command is out.
 *   Then it shows what the house says: the command's own answer, and a fresh
 *   read. A refusal puts it back and gives the house's reason for a while.
 * - Every answer takes its place in one order (answer-order.ts), so a read that
 *   was already out when a light was pressed never puts the old state back.
 * - With no answer for `UNHEARD_MS` the page no longer knows the lights and the
 *   labels, and says so (`unheard`), rather than showing what was.
 *
 * Pure, with its clock and its two calls handed in, so a test can drive it.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { createAnswerOrder } from '../../answer-order.ts';
import { api, type MapCommandResult, type MapOutside, type MapOutsideRead } from '../../api.ts';
import { startPanelMapPolling } from '../../screens/PanelMap.tsx';
import type { OutsideDoor } from './house-read.ts';
import { unheard, type OutsideLamp } from './outside.ts';

export type OutsideSays = {
  /** What to draw; null until the first answer, where nothing was known before it. */
  told: MapOutsideRead | null;
  /** Nothing has answered yet, and the first read failed. */
  failed: boolean;
  /** The page was switched off in the settings. */
  off: boolean;
  /** Why the house did not switch a light, in its own words, for `REASON_MS`. */
  reason: string | null;
};

export type OutsideLiveDeps = {
  read: (signal: AbortSignal) => Promise<MapOutsideRead>;
  power: (entity: string, state: 'on' | 'off') => Promise<MapCommandResult>;
  now: () => number;
  schedule: (run: () => void, ms: number) => number;
  cancel: (timer: number) => void;
  visibility: () => DocumentVisibilityState;
  /** Told when the page is hidden or shown again; returns the way out. */
  onVisibility: (listener: () => void) => () => void;
};

export type OutsideLive = {
  says: () => OutsideSays;
  subscribe: (listener: () => void) => () => void;
  /** Read now and keep reading; returns the stop. */
  start: () => () => void;
  /** Switch a light to the other state than the one on the screen. */
  power: (lamp: OutsideLamp) => Promise<void>;
};

const READ_MS = 10_000;
export const UNHEARD_MS = 20_000;
export const REASON_MS = 6_000;

/** `first`: what a screen already holds, and when it was asked on the page's count of answers. */
export function createOutsideLive(deps: OutsideLiveDeps, first: { told: MapOutsideRead; asked: number } | null = null): OutsideLive {
  const order = createAnswerOrder();
  if (first) order.show(first.asked);
  const listeners = new Set<() => void>();
  /** What each light with a command out was asked for. */
  const wanted = new Map<string, boolean>();
  let read = first?.told ?? null;
  let heardAt = deps.now();
  let lost = false;
  let failed = false;
  let off = false;
  let reason: string | null = null;
  let reasonTimer: number | null = null;

  const compose = (): OutsideSays => ({
    told: read && { ...read, outside: lost ? unheard(read.outside) : withLights(read.outside, wanted) }, failed: failed && !read, off, reason,
  });
  let says = compose();
  const tell = () => {
    says = compose();
    for (const listener of [...listeners]) listener();
  };

  const take = (next: MapOutsideRead) => {
    heardAt = deps.now();
    // Most reads bring nothing new, and then nothing is drawn again.
    const same = !lost && !failed && !off && JSON.stringify(next) === JSON.stringify(read);
    [lost, failed, off] = [false, false, false];
    if (same) return;
    read = next;
    tell();
  };
  const miss = (error: unknown) => {
    const before = [lost, failed, off];
    off = (error as { status?: number } | null)?.status === 404;
    failed = true;
    lost = deps.now() - heardAt >= UNHEARD_MS;
    if (String(before) !== String([lost, failed, off])) tell();
  };
  const load = () => deps.read(AbortSignal.timeout(READ_MS));
  const refresh = async () => {
    const asked = order.ask();
    try {
      const next = await load();
      if (order.show(asked)) take(next);
    } catch (error) {
      if (order.show(asked)) miss(error);
    }
  };

  const explain = (words: string) => {
    if (reasonTimer !== null) deps.cancel(reasonTimer);
    reason = words;
    reasonTimer = deps.schedule(() => { reasonTimer = null; reason = null; tell(); }, REASON_MS);
  };

  return {
    says: () => says,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    start() {
      void refresh();
      return startPanelMapPolling<MapOutsideRead>({
        visibility: deps.visibility, schedule: deps.schedule, cancel: deps.cancel, subscribe: deps.onVisibility,
        order, load, apply: take, onSuccess: () => {}, onFailure: miss,
      });
    },
    async power({ entity, state }) {
      if (state === 'unknown' || wanted.has(entity)) return;
      const on = state === 'off';
      wanted.set(entity, on);
      tell();
      let told = true;
      try {
        const answer = await deps.power(entity, on ? 'on' : 'off');
        if (!answer.ok) explain(answer.message);
        else if (!answer.entity) told = false;
        else if (read) read = { ...read, outside: withLights(read.outside, new Map([[entity, lightOf(answer.entity.state)]])) };
      } catch (error) {
        explain(error instanceof Error && error.message ? error.message : 'That light would not answer.');
      }
      // A read that is already out may hold the light as it was before.
      order.mark();
      const fresh = refresh();
      // Switched, but not said how the light now stands: what was asked for stays up until the house is read again.
      if (!told) await fresh;
      wanted.delete(entity);
      tell();
      await fresh;
    },
  };
}

const lightOf = (state: string): boolean | null => (state === 'on' ? true : state === 'off' ? false : null);

/** The same house with these lights as given. */
function withLights(outside: MapOutside, lights: ReadonlyMap<string, boolean | null>): MapOutside {
  if (!lights.size) return outside;
  return {
    ...outside,
    lights: Object.fromEntries(Object.entries(outside.lights).map(([id, light]) => [id, lights.has(light.entity) ? { ...light, on: lights.get(light.entity)! } : light])),
  };
}

const CALLS: Readonly<Record<OutsideDoor, Pick<OutsideLiveDeps, 'read' | 'power'>>> = {
  wall: { read: api.panelMapOutside, power: api.panelMapPower },
  portal: { read: api.mapOutside, power: api.mapPower },
};

/** The house for a page that is open now, and the way to switch its lights. */
export function useOutsideLive(door: OutsideDoor, first: { told: MapOutsideRead; asked: number } | null = null): OutsideSays & { power: (lamp: OutsideLamp) => void } {
  const [live] = useState(() => createOutsideLive({
    ...CALLS[door],
    now: Date.now,
    schedule: (run, ms) => window.setTimeout(run, ms),
    cancel: (timer) => window.clearTimeout(timer),
    visibility: () => document.visibilityState,
    onVisibility: (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
  }, first));
  useEffect(() => live.start(), [live]);
  const says = useSyncExternalStore(live.subscribe, live.says, live.says);
  const power = useCallback((lamp: OutsideLamp) => { void live.power(lamp); }, [live]);
  return { ...says, power };
}
