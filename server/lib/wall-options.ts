/** Defaults shared by the settings menu and the wall when no override has been saved. */
export function wallCardDefaults(env: Record<string, string | undefined> = process.env) {
  return {
    wall_adult_tasks: !/^(off|0|false|no)$/i.test((env.BURROW_WALL_ADULT_TASKS ?? '').trim()),
    holiday_looks: !/^(off|0|false|no)$/i.test((env.BURROW_HOLIDAY_LOOKS ?? '').trim()),
  };
}

/** Where the living picture of the house shows (docs/LIVE-HOUSE.md), from BURROW_OUTSIDE, a list of page, board and rest: nowhere until someone says so. */
export function outsideDefaults(env: Record<string, string | undefined> = process.env) {
  const places = (env.BURROW_OUTSIDE ?? '').toLowerCase().split(/[\s,]+/);
  return {
    outside_page: places.includes('page'),
    outside_board: places.includes('board'),
    outside_rest: places.includes('rest'),
    outside_motion: true,
    outside_quality: 'auto' as const,
  };
}
