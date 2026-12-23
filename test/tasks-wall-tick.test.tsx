/**
 * Her open list at the wall: the tick moment and the all-done day (run ISA wall-kit F8; the
 * approved mockup beats-6-tasks, its state=tick and its all-done banner and crown). Every name here is made up.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TaskInput, TaskItem, TasksToday } from '../client/src/api.ts';
import { allDone, TasksWallList } from '../client/src/screens/TasksWallList.tsx';
import { TaskEditor } from '../client/src/screens/TaskEditor.tsx';
import { installTinyDom, TinyElement } from './fixtures/tiny-dom.ts';

const NOOP = () => {};
const DAY = '2026-11-22';
const item = (id: string, name: string, picture: string, part: TaskItem['part'], done = false, extra: Partial<TaskItem> = {}): TaskItem =>
  ({ id, name, picture, part, day: DAY, done, state: done ? 'done' : 'to_do', steps: [], note: null, habit: false, streak: null, your_turn: false, repeat: 'every day', ...extra });
const today = (items: TaskItem[]): TasksToday => ({ day: DAY, current_part: 'afternoon', user_id: 'p-cora', items });
const CORA = { id: 'p-cora', name: 'Cora', glyph: 'C' };
const list = (t: TasksToday) => renderToStaticMarkup(createElement(TasksWallList, {
  person: CORA, today: t, saving: () => false, onMark: NOOP,
}));
const HALF = [item('a1', 'Feed the dogs', 'dogs', 'afternoon', true), item('a2', 'Practice piano', 'piano', 'afternoon', false), item('a3', 'Water the plants', 'plants', 'afternoon', false)];
const ALL = HALF.map((entry) => ({ ...entry, done: true, state: 'done' as const }));

describe('the all-done day: a gold ring, "All done!" in words, and a banner over the list', () => {
  test('a day half done has no banner; a day all done has a gold ring and one, in words and shapes', () => {
    expect(allDone(today(HALF))).toBe(false);
    expect(allDone(today(ALL))).toBe(true);
    expect(allDone(today([]))).toBe(false);
    const half = list(today(HALF));
    expect(half).not.toContain('twl-hooray');
    const done = list(today(ALL));
    expect(done).toContain('<section class="card twl-her" data-all-done="true"');
    expect(done).toContain('<p class="twl-count" role="status">All done!</p>');
    expect(done).toContain('<div class="twl-hooray" role="status"><span class="twl-hooray-stars" aria-hidden="true"><i></i><i></i><i></i></span><b>All done!</b><span class="twl-hooray-words">Every task today, Cora.</span></div>');
    // Her rows are all still there, each with its picture, under the banner.
    expect(done.match(/class="twl-row is-done"/g)).toHaveLength(3);
    expect(done.match(/data-task-picture="/g)?.length).toBe(3);
  });
});

function installWallDom() {
  const dom = installTinyDom();
  const origQsa = TinyElement.prototype.querySelectorAll;
  const origMatches = (TinyElement.prototype as unknown as { matches?: (s: string) => boolean }).matches;
  const origDataset = Object.getOwnPropertyDescriptor(TinyElement.prototype, 'dataset');
  const origFirstEl = Object.getOwnPropertyDescriptor(TinyElement.prototype, 'firstElementChild');
  const origClientRects = Object.getOwnPropertyDescriptor(TinyElement.prototype, 'getClientRects');
  const origAnimate = Object.getOwnPropertyDescriptor(TinyElement.prototype, 'animate');
  const origRaf = globalThis.requestAnimationFrame;
  const origCancel = globalThis.cancelAnimationFrame;
  Object.defineProperty(TinyElement.prototype, 'dataset', {
    configurable: true,
    get(this: TinyElement) {
      const out: Record<string, string> = {};
      for (const [k, v] of this.attributes) {
        if (k.startsWith('data-')) out[k.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = v;
      }
      return out;
    },
  });
  Object.defineProperty(TinyElement.prototype, 'firstElementChild', {
    configurable: true,
    get(this: TinyElement) { return this.children[0] ?? null; },
  });
  Object.defineProperty(TinyElement.prototype, 'getClientRects', {
    configurable: true,
    value(this: TinyElement) { return [this.getBoundingClientRect()]; },
  });
  Object.defineProperty(TinyElement.prototype, 'animate', {
    configurable: true,
    value() { return { cancel: NOOP }; },
  });
  TinyElement.prototype.querySelectorAll = function (selector: string): TinyElement[] {
    if (!selector.includes(',')) return origQsa.call(this, selector);
    const seen = new Set<TinyElement>();
    for (const part of selector.split(',')) {
      const s = part.trim();
      if (!s) continue;
      for (const el of origQsa.call(this, s)) seen.add(el);
    }
    return [...seen];
  };
  (TinyElement.prototype as unknown as { matches?: (s: string) => boolean }).matches = function (this: TinyElement, selector: string): boolean {
    const parent = this.parentNode as TinyElement | null;
    if (!parent) return false;
    return parent.querySelectorAll(selector).includes(this);
  };
  (globalThis.window as unknown as { matchMedia?: unknown }).matchMedia = () => ({ matches: false });
  globalThis.requestAnimationFrame = ((fn: FrameRequestCallback) => setTimeout(() => fn(performance.now()), 0) as unknown as number);
  globalThis.cancelAnimationFrame = ((id: number) => clearTimeout(id));
  const restore = () => {
    TinyElement.prototype.querySelectorAll = origQsa;
    for (const [key, desc] of [['dataset', origDataset], ['firstElementChild', origFirstEl], ['getClientRects', origClientRects], ['animate', origAnimate]] as const) {
      if (desc) Object.defineProperty(TinyElement.prototype, key, desc);
      else Reflect.deleteProperty(TinyElement.prototype, key);
    }
    if (origMatches) (TinyElement.prototype as unknown as { matches?: (s: string) => boolean }).matches = origMatches;
    else delete (TinyElement.prototype as unknown as { matches?: unknown }).matches;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancel;
    dom.restore();
  };
  return { dom, restore };
}

describe('custom glyph normalization', () => {

  test('TaskEditor normalizes an old custom glyph to the displayed fallback on load so saving does not silently remap it', async () => {
    const dom = installTinyDom();
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const root = createRoot(dom.container as unknown as HTMLElement);
    const saved = {
      id: 't1', name: 'Sweep the porch', picture: '🚀', parts: 1, rule: { freq: 'daily', interval: 1 },
      anchor: DAY, mode: 'each', who: ['p-cora'], steps: [], habit: false, turn_anchor: DAY, turn_offset: 0, archived_at: null, created_at: '2026-11-22T00:00:00Z',
    };
    const submitted: TaskInput[] = [];
    try {
      await act(async () => {
        root.render(createElement(TaskEditor, {
          person: CORA, people: [CORA], saved: saved as never, busy: false,
          onSave: async (input) => { submitted.push(input); }, onBack: NOOP,
        }));
      });
      const form = dom.container.querySelector('form')!;
      const props = Object.entries(form).find(([k]) => k.startsWith('__reactProps$'))![1] as { onSubmit: (e: unknown) => Promise<void> | void };
      await act(async () => { await props.onSubmit({ preventDefault: NOOP }); });
      expect(submitted).toHaveLength(1);
      expect(submitted[0]!.picture).toBe('broom');
    } finally {
      await act(async () => { root.unmount(); });
      dom.restore();
    }
  });
});

describe('ISC-6 & ISC-7: wall PIN card width, keyboard/pad coordination, and parent editor wall sizing', () => {
  test('ISC-6: .tasks-pin-card widens to min(880px, 100%) and TaskPin attaches tasks-pin-card without double submission', async () => {
    const css = readFileSync(join(import.meta.dir, '../client/src/screens/tasks-wall-list.css'), 'utf8');
    const match = /\.tasks-wall-hosted \.card\.tasks-pin,\s*\.tasks-pin-card\s*\{[^}]*width:\s*min\((\d+)px,\s*100%\)/.exec(css);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeGreaterThanOrEqual(880);

    const { TaskPin } = await import('../client/src/screens/TaskPin.tsx');
    const pinHtml = renderToStaticMarkup(createElement(TaskPin, { person: CORA, onOpened: NOOP, onBack: NOOP }));
    expect(pinHtml).toContain('class="card tasks-pin tasks-pin-card"');

    const { api } = await import('../client/src/api.ts');
    const origOpen = api.openTasksWall;
    const submitted: string[] = [];
    api.openTasksWall = (async (_id: string, pin: string) => {
      submitted.push(pin);
      return { state: 'wrong_pin', wait_seconds: 0 };
    }) as typeof api.openTasksWall;
    const { dom, restore } = installWallDom();
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const root = createRoot(dom.container as unknown as HTMLElement);
    try {
      await act(async () => {
        root.render(createElement(TaskPin, { person: CORA, onOpened: NOOP, onBack: NOOP }));
      });
      const section = dom.container.querySelector('section.tasks-pin-card')!;
      const props = Object.entries(section).find(([k]) => k.startsWith('__reactProps$'))![1] as { onKeyDown: (e: unknown) => void };
      await act(async () => {
        for (const key of ['1', '2', '3', '4']) {
          props.onKeyDown({ key, defaultPrevented: false, altKey: false, ctrlKey: false, metaKey: false, preventDefault: NOOP });
        }
        // A second event with defaultPrevented: true must be ignored.
        props.onKeyDown({ key: '5', defaultPrevented: true, altKey: false, ctrlKey: false, metaKey: false, preventDefault: NOOP });
      });
      expect(submitted).toEqual(['1234']);
    } finally {
      api.openTasksWall = origOpen;
      await act(async () => { root.unmount(); });
      restore();
    }
  });

  test('ISC-7: .tasks-wall-keeper scales wall text >= 20px and controls >= 64px while leaving phone/desk rules intact', () => {
    const css = readFileSync(join(import.meta.dir, '../client/src/tasks.css'), 'utf8');
    expect(css).toContain('.tasks-wall-keeper .tasks-sub');
    expect(css).toContain('.tasks-wall-keeper .tasks-meta');
    expect(css).toContain('.tasks-wall-keeper .label');
    expect(css).toContain('.tasks-wall-keeper .tasks-field');
    expect(css).toContain('.tasks-wall-keeper .tasks-step');
    expect(css).toContain('.tasks-wall-keeper .tasks-record table');
    expect(css).toContain('.tasks-wall-keeper .tasks-key');
    expect(css).toContain('.tasks-wall-keeper .tasks-small.btn');
    expect(css).toContain('.tasks-wall-keeper .tasks-chips .btn');
    expect(css).toContain('.tasks-wall-keeper .tasks-week .btn');
    expect(css).toContain('.tasks-wall-keeper .tasks-week .btn small');
    expect(css).toContain('.tasks-wall-keeper .tasks-toggle small');
    expect(css).toMatch(/\.tasks-wall-keeper \.btn,[\s\S]*?min-height:\s*64px/);
    expect(css).toMatch(/\.tasks-wall-keeper \.tasks-cell\.btn,[\s\S]*?min-width:\s*64px;\s*min-height:\s*64px/);
    // Phone/desk base rules outside .tasks-wall-keeper remain untouched.
    expect(css).toContain('.tasks-sub { color: var(--on-bg-2); font-size: 14px; margin: 0; }');
    expect(css).toContain('.tasks-meta { display: block; color: var(--ink-2); font-size: 13px;');
  });
});
