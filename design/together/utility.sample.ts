type View = Awaited<ReturnType<typeof import('../../server/modules/map/together/utility').read>>;

export function demo(empty: boolean, _wall: boolean): View {
  const study = { label: 'Study', floor: 1, x: 74.4, y: 76.3 };
  return {
    connected: !empty,
    location: empty ? null : study,
    monitors: empty ? [] : [
      { kind: 'TrueNAS', label: 'Main pool', health: 'ok', value: 'Online' },
      { kind: 'Storage', label: 'Photo archive', health: 'ok', value: '72% used', percent: 72 },
      { kind: 'Docker', label: 'Jellyfin', health: 'ok', value: 'Running' },
      { kind: 'Backup', label: 'Offsite copy', health: 'attention', value: '37h ago' },
      { kind: 'Internet', label: 'Network', health: 'ok', value: 'Connected' },
      { kind: 'Device', label: 'Zigbee bridge', health: 'ok', value: 'Online' },
    ],
    rooms: empty ? [] : [
      { ...study, watts: 215, devices: [
        { label: 'Desktop', watts: 148, overStandby: true },
        { label: 'Server', watts: 67, overStandby: false },
      ] },
      { label: 'Kitchen', floor: 1, x: 48.2, y: 27.6, watts: 154, devices: [
        { label: 'Refrigerator', watts: 154, overStandby: false },
      ] },
      { label: 'Laundry', floor: 2, x: 20.1, y: 64.1, watts: 51, devices: [
        { label: 'Dehumidifier', watts: 51, overStandby: false },
      ] },
    ],
    watts: empty ? null : 420, attention: empty ? 0 : 1, unknown: 0, ghosts: empty ? 0 : 1, missingMeters: 0,
    currency: 'USD', dailyCost: empty ? null : 1.6128,
  };
}
