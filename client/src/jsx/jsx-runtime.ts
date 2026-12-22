/**
 * What JSX compiles to in the client (`jsxImportSource` in tsconfig.json and vite.config.ts): React's own runtime,
 * with the addresses in plain elements put under the base when Hearth is shown inside Home Assistant. A screen writes
 * `<img src="/api/media/…">` and `<a href="/tasks">` and works in both places. See ../base.ts.
 */
import * as react from 'react/jsx-runtime';
import { placing } from './placed.ts';

export { Fragment } from 'react/jsx-runtime';
export type { JSX } from 'react/jsx-runtime';

export const jsx = placing(react.jsx);
export const jsxs = placing(react.jsxs);
