/** Defaults shared by the settings menu and the wall when no override has been saved. */
export function wallCardDefaults(env: Record<string, string | undefined> = process.env) {
  return {
    wall_adult_tasks: /^(on|1|true|yes)$/i.test((env.BURROW_WALL_ADULT_TASKS ?? '').trim()),
    holiday_looks: !/^(off|0|false|no)$/i.test((env.BURROW_HOLIDAY_LOOKS ?? '').trim()),
  };
}
