import type { ElementType, Key, ReactElement } from 'react';
import { BASE, placed } from '../base.ts';

/** The attributes of a plain element that hold an address the browser fetches or follows. */
const ADDRESSES = ['src', 'href', 'poster', 'xlinkHref'] as const;

type Props = Record<string, unknown>;

/** The same props with every address in them put under `base`. The caller's object is never changed. */
export function placedProps(type: ElementType, props: Props, base: string = BASE): Props {
  if (typeof type !== 'string') return props;
  let given = props;
  for (const name of ADDRESSES) {
    const value = props[name];
    if (typeof value !== 'string') continue;
    const address = placed(value, base);
    if (address !== value) given = { ...given, [name]: address };
  }
  return given;
}

/** One of React's element makers, given placed props. At Hearth's own address it is React's own maker, untouched. */
export function placing<Rest extends [key?: Key, ...rest: unknown[]]>(
  make: (type: ElementType, props: unknown, ...rest: Rest) => ReactElement,
  base: string = BASE,
): (type: ElementType, props: unknown, ...rest: Rest) => ReactElement {
  if (!base) return make;
  return (type, props, ...rest) => make(type, placedProps(type, props as Props, base), ...rest);
}
