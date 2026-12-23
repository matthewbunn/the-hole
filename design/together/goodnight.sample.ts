type View = Awaited<ReturnType<typeof import('../../server/modules/map/together/goodnight').read>>;

export function demo(empty: boolean, wall: boolean): View {
  return {
    connected: !empty, tomorrow: '2026-12-05', calendar: empty ? 'local' : 'connected',
    checks: empty ? [] : [
      { group: 'doors', label: 'Front door', value: 'Closed', status: 'ok' },
      { group: 'doors', label: 'Back door', value: 'Locked', status: 'ok' },
      { group: 'windows', label: 'Study', value: 'Open', status: 'attention' },
      { group: 'lights', label: 'Downstairs', value: 'Off', status: 'ok' },
      { group: 'alarms', label: 'Morning', value: 'Tomorrow 7:00 AM', status: 'ok' },
      { group: 'care', label: 'Pip · Fed', value: 'Done', status: 'ok' },
      { group: 'care', label: 'Pip · Walk', value: 'Done', status: 'ok' },
    ],
    unmonitored: empty ? ['doors', 'windows', 'lights', 'alarms', 'care'] : [],
    events: empty ? [] : [
      { time: '9:00 AM', title: wall ? 'Calendar event' : 'Farmers’ market' },
      { time: '6:30 PM', title: wall ? 'Calendar event' : 'Dinner for two' },
    ],
    attention: empty ? 0 : 1, unknown: empty ? 5 : 0, configured: !empty && !wall,
    canRun: !empty && !wall, justSent: false,
  };
}
