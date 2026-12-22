type Person = { name: string; username: string; glyph: string };
type Child = Node | string | number | false | null | undefined;
export type Props<T> = {
  data: T;
  wall: boolean;
  people: Person[];
  me: Person | null;
  act(action: string, body?: Record<string, unknown>): Promise<boolean>;
  open(feature: string): void;
  get<U>(path: string): Promise<U>;
  signal: AbortSignal;
  notice(message: string): void;
};

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = cls;
  for (const child of children) {
    if (child !== null && child !== undefined && child !== false) el.append(typeof child === 'number' ? String(child) : child);
  }
  return el;
}
export const card = (...children: Child[]) => h('div', 'tg-card', ...children);
export const row = (...children: Child[]) => h('div', 'tg-row', ...children);
export const stack = (...children: Child[]) => h('div', 'tg-stack', ...children);
export function button(label: string, click: () => unknown, primary = false) {
  const el = h('button', primary ? 'tg-primary' : '', label);
  el.type = 'button';
  el.onclick = click;
  return el;
}
export function input(label: string, initial = '', type = 'text') {
  const el = h('input', '');
  el.setAttribute('aria-label', label);
  el.placeholder = label;
  el.type = type;
  el.value = initial;
  return el;
}
