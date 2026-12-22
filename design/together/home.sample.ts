import { ROOM_BY_ID } from '../../server/modules/map/rooms.ts';

type View = Awaited<ReturnType<typeof import('../../server/modules/map/together/home').read>>;

export function demo(empty: boolean, wall: boolean): View {
  const now = Date.now();
  return {
    connected: !empty, configured: !empty,
    people: [
      { name: 'Alex', username: 'alex', glyph: '🧭', room: empty ? null : ROOM_BY_ID.get('kitchen')!,
        status: empty ? 'unknown' : 'home', etaMinutes: null },
      { name: 'Sam', username: 'sam', glyph: '🌿', room: null,
        status: empty ? 'unknown' : 'returning', etaMinutes: empty ? null : 12 },
    ],
    dog: empty ? null : { name: 'Pip', glyph: '🐾', room: ROOM_BY_ID.get('playroom')! },
    greeting: empty ? null : 'Alex',
    weather: empty ? null : { condition: 'rainy', temperature: 61, unit: '°F', observed_at: new Date(now).toISOString(), stale: false },
    welcome: empty || wall ? null : false,
    changes: empty || wall ? null : [
      { at: now - 75_000, label: 'Pip', from: 'Upstairs Hall', to: 'Playroom' },
      { at: now - 220_000, label: 'Porch light', from: 'off', to: 'on' },
      { at: now - 600_000, label: 'Alex', from: 'Entry', to: 'Kitchen' },
      { at: now - 900_000, label: 'Front door open', from: 'on', to: 'off' },
    ],
  };
}
