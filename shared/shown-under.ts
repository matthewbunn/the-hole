/**
 * Hearth shown under a path of another server's, as inside the Home Assistant app (`/api/hearth/ui`).
 *
 * Whoever passes the pages on names that path in this header on every request; it is the one Home Assistant's own
 * add-ons are told their path in. The server writes the path on the document (`placeDocument` in server/app.ts) and
 * the client goes by it (client/src/base.ts). Shared, so both take the same paths and refuse the same ones.
 */
export const SHOWN_UNDER_HEADER = 'x-ingress-path';

/** The path, or '' for anything that is not one: it is written into served markup. */
export function shownUnder(value: string | null | undefined): string {
  return value && value.length <= 100 && /^(?:\/[A-Za-z0-9_-]+)+$/.test(value) ? value : '';
}
