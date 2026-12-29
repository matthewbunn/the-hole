# The map builder

**Map, Edit map.** Every device Home Assistant has, listed beside your floor map. Only Keepers see the button.

| To do this | Do that |
|---|---|
| Put a device on the map | Drag it from the list onto a room. On a phone, drag its icon, or tap it and then tap the map |
| Move it | Drag it on the map, or use the arrow keys |
| Take it off | Drag it back onto the list, or press **Take off the map** |
| Rename it | Press it and type a new name. Its name in Home Assistant stays as it is |
| Keep it all | **Save**. Nothing changes for anyone before that |

## What to know

- The list is read from Home Assistant each time the builder opens, so a new device is there the next time.
- A device whose area in Home Assistant has the name of a room starts in that room.
- Switches and plugs never start on the map: a tap would turn off whatever is plugged in. Drag in the ones you want.
- What Home Assistant calls a setting or a diagnostic waits in the last group, **Settings and other bits**.
- With your own floor plan, everything on the map shows on the whole floor.
- A lock and a robot vacuum show their state on the Map page. A tap never unlocks a door. The kitchen wall shows
  lights, switches, speakers and cameras.
- Listed: lights, switches, media players, cameras, locks, vacuums, temperature sensors, and door, window and motion sensors.

One Save is one request (`POST /api/m/map/mapping/batch`): every change lands, or none does.
