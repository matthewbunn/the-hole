/** The builder's icons: one plain line drawing for each kind of device, in the colour of the words around it. */
import type { ReactElement } from 'react';
import type { Kind } from './draft.ts';

const PATHS: Readonly<Record<Kind, string>> = {
  light: 'M9 18h6M10 21h4M12 3a6 6 0 0 1 3.5 10.9c-.6.5-.9 1-.9 1.6H9.400c0-.6-.3-1.100-.9-1.600A6 6 0 0 1 12 3z',
  media: 'M4.5 5h15A1.5 1.5 0 0 1 21 6.500v9a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 15.500v-9A1.500 1.500 0 0 1 4.500 5zM9 20h6',
  switch: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  lock: 'M6.500 11h11a1.500 1.500 0 0 1 1.500 1.500v6a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 5 18.500v-6A1.500 1.500 0 0 1 6.500 11zM8 11V8a4 4 0 0 1 8 0v3',
  vacuum: 'M12 3.500a8.500 8.500 0 1 0 0 17a8.500 8.500 0 0 0 0-17zM12 7a2 2 0 1 0 0 4a2 2 0 0 0 0-4zM6 16h12',
  camera: 'M5 7h8a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM15 11l6-3v8l-6-3z',
  door: 'M6 21V3h11v18M3 21h18M14 12v.5',
  motion: 'M12 10a2 2 0 1 0 0 4a2 2 0 0 0 0-4zM8 8a6 6 0 0 0 0 8M16 8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14',
  temp: 'M12 4a2 2 0 0 1 2 2v7.500a4 4 0 1 1-4 0V6a2 2 0 0 1 2-2zM12 10v7',
};

export function KindDot({ kind }: { kind: Kind }): ReactElement {
  return <span className={`mb-dot is-${kind}`} aria-hidden="true"><svg viewBox="0 0 24 24"><path d={PATHS[kind]} /></svg></span>;
}
