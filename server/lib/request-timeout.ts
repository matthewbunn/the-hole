import { PENSIEVE_QUIET_SECONDS } from '../modules/pensieve/immich.ts';
import { matchPath } from './http.ts';

/**
 * Bun closes a request that has sent nothing for 10 seconds. A route that waits on another
 * server for longer than that is named here with the time it may stay quiet; every other
 * route keeps Bun's default.
 */
export function requestTimeoutSeconds(method: string, pathname: string): number | null {
  // Dinner awaits HA's bounded bootstrap and then its bounded service POST
  // (up to eight seconds each); keep the reply alive until acceptance/refusal.
  if (method === 'POST' && pathname.startsWith('/api/m/map/')
    && matchPath('/dinner', pathname.slice('/api/m/map'.length))) return 20;
  // The wall's music runs the same commands (run ISA wall-command-center F5), so it keeps the same allowance.
  if (method === 'POST' && ['play', 'control', 'group'].some(action => matchPath(`/api/m/music/${action}`, pathname) || matchPath(`/api/panel/m/music/${action}`, pathname))) return 30;
  // Pensieve's reads wait on the house Immich: a search, or an asset check and then its bytes.
  if (method === 'GET' && (pathname.startsWith('/api/m/pensieve/') || pathname.startsWith('/api/panel/m/pensieve/'))) return PENSIEVE_QUIET_SECONDS;
  if (method === 'GET' && /^\/api\/(panel\/)?m\/map\/together\/memories\/(photo|motion)\//.test(pathname)) return PENSIEVE_QUIET_SECONDS;
  if (method === 'POST' && pathname === '/api/m/map/together/memories') return PENSIEVE_QUIET_SECONDS;
  // The wall's add waits on up to four Google calls of 6 s each (token, access proof, insert, get),
  // and a Keeper's check on two (wall beats F7, calendar write plan v3 section 8).
  if (method === 'POST' && (pathname === '/api/panel/m/calendar/wall/events' || pathname === '/api/m/calendar/wall/check')) return 35;
  // A change or a removal (H2): the token, the access proof, a read, the write and a get after a lost answer.
  if ((method === 'PATCH' || method === 'DELETE') && matchPath('/api/panel/m/calendar/wall/events/:id', pathname)) return 35;
  // Pat's voice add is the wall's add, and its Undo the wall's removal (H3).
  if (method === 'POST' && (pathname === '/api/m/calendar/events/voice' || matchPath('/api/panel/m/calendar/wall/events/:id/undo', pathname))) return 35;
  return null;
}
