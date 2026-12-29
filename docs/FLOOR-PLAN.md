# Your own floor plan on the Map

The Map comes with a made-up house. Give Hearth one small file and it draws yours instead, on the kitchen
wall, on phones and on the Keeper page. The file is private: git and the container image leave it out.

![A made-up cottage on the kitchen wall, with name tags](screenshots/floor-plan.jpg)

## Set it up

1. Copy [`data/floor-plan.example.json`](../data/floor-plan.example.json) to `floor-plan.local.json` and draw your house in it.
2. Put the file where Hearth reads it. It is read again when it changes; an edit needs no restart.

   | How Hearth runs | Where the file goes | What to set |
   |---|---|---|
   | On the computer itself | `data/floor-plan.local.json` | Nothing |
   | In a container | The folder mounted at `/app/var` | `BURROW_FLOOR_PLAN=/app/var/floor-plan.local.json` in `.env` |

3. Open the **Map** and press **Edit map** ([the map builder](MAP-BUILDER.md)). Lights, speakers and sensors are
   already in the room that has the same name as their area in Home Assistant. Drag each one to its real spot and save.

Take the file away and the made-up house is back.

## How the file is written

Everything is in feet. `x` runs from left to right and `y` from the front of the house to the back, so the front
door is at the bottom of the drawing. Only the proportions matter, so metres work too.

| Key | What it is | How it is written |
|---|---|---|
| `rooms` | The rooms | `name`, `shape` (`[x0, y0, x1, y1]`, or a list of corners), `label` (where the name stands), `areas` (other names Home Assistant uses for it) |
| `walls` | Straight walls | `[x0, y0, x1, y1]` |
| `openings` | Gaps in a wall with no door | The same |
| `windows`, `garageDoors` | Panes in a wall | The same |
| `doors` | A door and its swing | `[hinge x, hinge y, end x, end y, open x, open y]`: the gap, then where the open door's edge is |
| `partitions` | Half walls | `[x0, y0, x1, y1]` |
| `screens` | A porch's screens or railing | The same |
| `furniture` | Outlines | `box` or `circle` (`[x, y, radius]`), and a `kind`: `bed` `sofa` `tub` `toilet` `sink` `stove` `washer` `drums` `steps` `hatch`, or none for a plain box |
| `tags` | Name tags | `name`, `kind` (`person`, `dog` or `cat`), `entity` |

A wall is drawn whole; its doors, windows and openings are cut out of it. An entry Hearth cannot read is left out,
and `bun run verify-custom` says how many.

## Name tags

A tag stands in the room its sensor names. That is what a room presence sensor says, such as the **Area** sensor
[Bermuda](https://github.com/agittins/bermuda) makes for each phone or pet tag.

- Away, unknown or an old reading: no tag.
- Nothing is saved. There is no history of who was where.
- Only signed-in people and the wall's own network (`BURROW_WALL_NETS`) see tags.

## What to know

- One floor.
- A mark stays inside its room's walls.
- Your saved marks are not changed by adding the file. A mark in a room your house does not have waits under
  unsorted until you place it.
