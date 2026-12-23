/**
 * Where Hearth is being shown from.
 *
 * At its own address Hearth sits at the root, and `BASE` is empty. Inside the Home Assistant app it is shown under a
 * path of Home Assistant's (`/api/hearth/ui`): the server is told so by the integration and writes it on the document
 * (`data-base` on <html>, `placeDocument` in server/app.ts).
 *
 * Everything in the app is written from the root: '/tasks', '/api/session', '/map/ink-f1.webp'. The base is added and
 * taken away only here, at the edge where an address meets the browser:
 *
 *   - `src`, `href` and `poster` in JSX get it by themselves (client/src/jsx/jsx-runtime.ts);
 *   - `fetch`, `new Audio`, `history` and `location.assign` are given `placed(address)`;
 *   - `location.pathname` is read with `pathNow()`.
 */

import { shownUnder } from '../../shared/shown-under.ts';

export const BASE: string = shownUnder(typeof document === 'undefined' ? '' : document.documentElement?.dataset?.base);

/** An address inside the app as the browser needs it. Anything that does not start at the root is left as it is. */
export function placed(address: string, base: string = BASE): string {
  return base && address.startsWith('/') && !address.startsWith('//') ? base + address : address;
}

/** The browser's path as the app writes it, or null for a path that is not the app's. */
export function inApp(pathname: string, base: string = BASE): string | null {
  if (!base) return pathname;
  if (pathname === base) return '/';
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : null;
}

/** The path showing now, as the app writes it. */
export function pathNow(): string {
  return inApp(window.location.pathname) ?? window.location.pathname;
}
