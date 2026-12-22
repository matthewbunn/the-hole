/** The same as ./jsx-runtime.ts, for the development build and the tests. */
import * as react from 'react/jsx-dev-runtime';
import { placing } from './placed.ts';

export { Fragment } from 'react/jsx-dev-runtime';
export type { JSX } from 'react/jsx-dev-runtime';

export const jsxDEV = placing(react.jsxDEV);
