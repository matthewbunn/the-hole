type View = Awaited<ReturnType<typeof import('../../server/modules/map/together/dates').read>>;

export function demo(empty: boolean, wall: boolean): View {
  const next = { title: 'Stargazing with a flask of cocoa', day: '2026-10-09', time: '8:00 PM – 9:30 PM',
    id: 'stars', start: Date.parse('2026-10-10T01:00:00Z'), end: Date.parse('2026-10-10T02:30:00Z') };
  const slot = { start: Date.parse('2026-10-10T23:00:00Z'), end: Date.parse('2026-10-11T00:30:00Z'),
    day: '2026-10-10', time: '6:00 PM – 7:30 PM', condition: 'cloudy' };
  const later = { ...slot, start: slot.start + 86400000, end: slot.end + 86400000, day: '2026-10-11', condition: 'sunny' };
  const favorites: View['favorites'] = [
    { id: 'cafe', title: 'Supper at the Lantern Café', kind: 'restaurant', minutes: 90, cost: 50, outdoors: false },
    { id: 'lake', title: 'A walk along the lake', kind: 'activity', minutes: 90, cost: 0, outdoors: true },
  ];
  const suggestions: View['suggestions'] = [...favorites.map((idea, order) => ({ ...idea, order, ...slot,
    slots: [slot, later], favorite: true })), { id: 'film', title: 'A classic film and homemade popcorn',
    kind: 'movie', minutes: 90, cost: 5, outdoors: false, order: 2, ...slot, slots: [slot, later], favorite: false }];
  const ical = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nSUMMARY:Stargazing\r\nDTSTART:20261010T010000Z\r\nDTEND:20261010T023000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
  return { budget: 60, calendar: empty ? 'local' : 'connected', next: empty ? null : next,
    suggestion: empty ? null : suggestions[0], suggestions: empty || wall ? [] : suggestions,
    favorites: empty || wall ? [] : favorites, plans: empty || wall ? [] : [{ ...next, ical }] };
}
