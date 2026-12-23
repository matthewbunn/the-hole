/**
 * A page of Together that keeps itself fresh: it reads while somebody can see it, holds the last good answer when the
 * house stops answering, and never lets an older answer replace a newer one.
 *
 * The rules, each in one place:
 *   - It asks at once, then every `every` ms, and only while the page is visible. Coming back to the page asks at once.
 *   - An answer that says the page is not this person's any more (401, 403, 404, 410) empties it. Any other failure keeps
 *     what is on screen and says so: `trouble` is 'lost' and `at` is when the answer on screen arrived.
 *   - A change answers with the page as the house now holds it (`take`), and every read already out is older than it.
 *
 * What a person is typing, drawing or recording never lives here, so no read can throw it away.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createAnswerOrder } from '../../answer-order.ts';
import { saysGone } from '../../read-failure.ts';

export type LiveState<T> = {
  readonly data: T | null;
  /** When the answer on screen arrived, on this device's clock. */
  readonly at: number | null;
  /** 'lost': the house did not answer the last read. 'gone': this page is not here for this account. */
  readonly trouble: 'lost' | 'gone' | null;
};

export type Live<T> = LiveState<T> & {
  readonly refresh: () => Promise<void>;
  readonly take: (next: T) => void;
};

export type LiveEnv = {
  readonly visible: () => boolean;
  readonly onReturn: (listener: () => void) => () => void;
  readonly schedule: (run: () => void, ms: number) => number;
  readonly cancel: (timer: number) => void;
  readonly now: () => number;
};

const BROWSER: LiveEnv = {
  visible: () => document.visibilityState !== 'hidden',
  onReturn: (listener) => {
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  },
  schedule: (run, ms) => window.setTimeout(run, ms),
  cancel: (timer) => window.clearTimeout(timer),
  now: Date.now,
};

export type LiveReader<T> = { readonly refresh: () => Promise<void>; readonly take: (next: T) => void; readonly stop: () => void };

/** The reading loop without React, so its rules are tested with a hand-turned clock. */
export function startLive<T>(options: {
  readonly read: (signal: AbortSignal) => Promise<T>;
  readonly every: number;
  readonly show: (update: (was: LiveState<T>) => LiveState<T>) => void;
  readonly env?: LiveEnv;
}): LiveReader<T> {
  const env = options.env ?? BROWSER;
  const order = createAnswerOrder();
  const closed = new AbortController();
  let timer: number | null = null;

  const quiet = () => {
    if (timer !== null) env.cancel(timer);
    timer = null;
  };
  const refresh = async () => {
    const asked = order.ask();
    try {
      const data = await options.read(closed.signal);
      if (closed.signal.aborted || !order.show(asked)) return;
      options.show(() => ({ data, at: env.now(), trouble: null }));
    } catch (error) {
      // A failure takes its place in the order like an answer: an older read landing after it is not shown.
      if (closed.signal.aborted || !order.show(asked)) return;
      if (saysGone(error)) options.show(() => ({ data: null, at: null, trouble: 'gone' }));
      else options.show((was) => ({ ...was, trouble: 'lost' }));
    }
  };
  const loop = () => {
    quiet();
    if (closed.signal.aborted || !env.visible()) return;
    void refresh().finally(() => {
      if (closed.signal.aborted || timer !== null || !env.visible()) return;
      timer = env.schedule(() => { timer = null; loop(); }, options.every);
    });
  };
  const unsubscribe = env.onReturn(loop);
  loop();

  return {
    refresh,
    take(data) {
      order.mark();
      options.show(() => ({ data, at: env.now(), trouble: null }));
    },
    stop() {
      closed.abort();
      quiet();
      unsubscribe();
    },
  };
}

const NOTHING: LiveState<never> = { data: null, at: null, trouble: null };

/** `key` names the page being read; a new key starts again from nothing. */
export function useLive<T>(key: string, read: (signal: AbortSignal) => Promise<T>, every: number): Live<T> {
  const [state, setState] = useState<{ key: string; live: LiveState<T> }>({ key, live: NOTHING });
  const reading = useRef(read);
  reading.current = read;
  const reader = useRef<LiveReader<T> | null>(null);
  useEffect(() => {
    const started = startLive<T>({
      read: (signal) => reading.current(signal),
      every,
      show: (update) => setState((was) => ({ key, live: update(was.key === key ? was.live : NOTHING) })),
    });
    reader.current = started;
    return () => {
      started.stop();
      if (reader.current === started) reader.current = null;
    };
  }, [key, every]);
  const refresh = useCallback(async () => { await reader.current?.refresh(); }, []);
  const take = useCallback((next: T) => { reader.current?.take(next); }, []);
  return { ...(state.key === key ? state.live : NOTHING), refresh, take };
}
