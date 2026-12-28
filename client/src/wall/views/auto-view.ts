/**
 * The wall goes back to its board by itself (ISC-31). Pure timing, no React and
 * no DOM, so the rule is proven with a fake clock; `useWallAutoView` is the thin
 * hook around it.
 *
 * A door left untouched for WALL_IDLE_MS goes home. Pat being active holds the
 * count; when she finishes the count starts again from zero. A view still in use
 * (`stay`: the note board while a finger is down or within 90 s of its last line,
 * ISC-116) is left only once that use is over.
 */
import type { WallView } from '../contract.ts';

/** A door untouched this long goes home (ISC-31). */
export const WALL_IDLE_MS = 90_000;

export type WallAutoViewDeps = {
  schedule: (run: () => void, ms: number) => number;
  cancel: (timer: number) => void;
  go: (view: WallView) => void;
  /**
   * How much longer, in ms, the view on screen must stay before the idle
   * return may leave it; 0 (or absent) when it may go now. The note board
   * while it is written on (note/use.ts, run ISA wall-kit ISC-116).
   */
  stay?: (view: WallView) => number;
};

export type WallAutoViewState = { view: WallView; patActive: boolean };

export type WallAutoView = {
  /** The shell's current view and Pat's activity, on every render. */
  update: (state: WallAutoViewState) => void;
  /** A finger (or a key) on the wall: the untouched count starts again. */
  touch: () => void;
  stop: () => void;
};

export function createWallAutoView(deps: WallAutoViewDeps): WallAutoView {
  let state: WallAutoViewState = { view: 'home', patActive: false };
  let idleTimer: number | null = null;
  let stopped = false;

  const clearIdle = () => {
    if (idleTimer !== null) deps.cancel(idleTimer);
    idleTimer = null;
  };
  const resting = () => stopped || state.view === 'home' || state.patActive;
  /**
   * The idle count runs only on a door, with Pat quiet. When it runs out on a
   * view still in use (`stay`), it waits out what is left of that use and asks
   * again, so the wall goes home the moment the view is free.
   */
  const armIdle = () => {
    clearIdle();
    if (resting()) return;
    const due = () => {
      idleTimer = null;
      if (resting()) return;
      const stay = deps.stay?.(state.view) ?? 0;
      if (stay > 0) {
        idleTimer = deps.schedule(due, stay);
        return;
      }
      deps.go('home');
    };
    idleTimer = deps.schedule(due, WALL_IDLE_MS);
  };

  return {
    update(next) {
      const changed = next.view !== state.view || next.patActive !== state.patActive;
      state = next;
      if (changed) armIdle();
    },
    touch() {
      if (idleTimer !== null) armIdle();
    },
    stop() {
      stopped = true;
      clearIdle();
    },
  };
}
