# Outside: the house in the real weather

A photo-style picture of the house under a living sky. The sky follows the clock and the weather Home
Assistant reports, the windows light up with the real lights, and labels beside the house say what the doors,
the car and the lights are doing. Touch a window or its label to switch that light. Drag along the forecast to
see the house in tonight's snow.

![The Outside page, from the mockup, with a made-up house](screenshots/outside-mockup.jpg)

## Where it stands

| Part | State |
|---|---|
| Living sky, house pictures, lamps, fog, falling rain and snow | Done, tested |
| Made-up house to show it with | Done |
| Server: hours ahead, sun times, lamps, labels, settings, your own pictures | Done, tested |
| Mockup of every screen | Done, **waiting for the owner's yes** |
| The screens in the app (React) | After the yes (AGENTS.md, section 4) |
| Speed on the wall's own Raspberry Pi | Not measured. It can only be measured there |

It joins two handoffs, because the owner saw that they are one feature: the photorealistic house
([LIVE-HOUSE-VIEW.md](LIVE-HOUSE-VIEW.md), PR #14) and the animated weather sky
([CIELO-WEATHER-HANDOFF.md](CIELO-WEATHER-HANDOFF.md), PR #15). Their rules still stand.

## Three places, each with its own switch

All of them are off until someone turns them on, in the wall's settings menu or with `BURROW_OUTSIDE` in `.env`.

| Place | `BURROW_OUTSIDE` | What it shows |
|---|---|---|
| **Outside page** | `page` | A second page behind THE HOUSE door, also opened by touching the weather at the top of the wall. On phones and computers it is a tab beside the Map. |
| **Behind the home board** | `board` | Only the sky, behind dark glass, so every card and the words at the top stay readable. It takes no touches. |
| **Resting screen** | `rest` | The house, a large clock and the forecast, in place of The Daily newspaper. The newspaper stays the default. |

`BURROW_OUTSIDE=page,rest` turns on two of them. Moving weather and picture quality have their own switches in the
settings menu. While all three are off, the wall is told nothing about any of this and asks the house for nothing.

## Set it up

It needs Home Assistant (`BURROW_HASS_URL`, `BURROW_HASS_TOKEN`) and a weather entity (`BURROW_WEATHER_ENTITY`).
Everything below is optional: a part that is not named is not shown.

1. Copy [`data/house.example.json`](../data/house.example.json) to `house.local.json` and put your own entity names in it.

   ```json
   {
     "lights": { "porch": "light.front_porch", "living": "light.living_room" },
     "labels": [
       { "place": "porch", "light": "porch" },
       { "place": "garage", "name": "Garage door", "entity": "cover.garage_door" },
       { "place": "car", "name": "Car", "entity": "binary_sensor.car_charging", "also": "sensor.car_battery" }
     ]
   }
   ```

2. Put the file where Hearth reads it. It is read again when it changes; nothing needs a restart.

   | How Hearth runs | Where the file goes | What to set |
   |---|---|---|
   | On the computer itself | `data/house.local.json` | Nothing |
   | In a container | The folder mounted at `/app/var` | `BURROW_HOUSE_CONFIG=/app/var/house.local.json` in `.env` |

3. Turn it on: **Settings, Outside** on the wall, or `BURROW_OUTSIDE=page` in `.env`.

**The names on the left are the picture's own.** The made-up house has these:

| | Names |
|---|---|
| Lamps (`lights`) | `front` `porch` `living` `kitchen` `bedroom` `upstairs` `garage` `path` `patio` `holiday` |
| Places for a label | `garage` `door` `power` `car` `living` `bedroom` `patio` |

- A lamp must also be a light or a switch on the Map. Touching it uses the Map's own switch, with the Map's rules.
- A label can read a door, a window, a lock, a car, a thermostat, a valve, a sensor or a light. It only reads.
  Eight labels at most, one for each place.
- `also` adds a second thing beside the first, as in "Charging 82%".
- A door, a garage or a lock left open, and a leak or smoke sensor that has gone off, is marked. It also shows on the
  resting screen.

## Your own house

A real house is private: its pictures and the list of what is what stay out of this public repository, in
`data/house/` (or the folder in `BURROW_HOUSE_DIR`, `/app/var/house` in a container). Without it the made-up house
is shown.

Every picture has to be the same view from **one fixed spot**, 1920×1080, with the sky cut out (transparent). For the
bare ground, and once more with snow if you like:

| Picture | What it is |
|---|---|
| `clear` | A sunny day |
| `overcast` | A grey day |
| `dusk` | Just after sunset, every light off |
| `night` | Night, every light off |
| One for each lamp | Only that lamp's own glow, on black, cut to the part it reaches |

One look is enough to start with; a missing one is stood in for by the nearest. `house.json` in the same folder says
what is where, in the picture's own px. The made-up house has [the full file](../client/public/house/sample/house.json).

```json
{
  "width": 1920, "height": 1080, "horizon": 265,
  "bare": {
    "looks": { "clear": "clear.webp", "overcast": "grey.webp", "dusk": "dusk.webp", "night": "night.webp" },
    "glows": { "porch": { "src": "porch-glow.webp", "box": [972, 499, 606, 405] } }
  },
  "lights": { "porch": { "name": "Porch", "spot": [1052, 622, 78, 100] } },
  "places": { "garage": { "at": [1372, 588], "tag": [1300, 384] } }
}
```

| Key | What it says |
|---|---|
| `horizon` | How far down the land begins; the sky's own horizon is put there |
| `bare`, `snow` | The pictures without and with snow. `box` is x, y, width and height |
| `lights` | Each lamp's name, and the part of the picture that switches it |
| `places` | `at` is the thing itself, `tag` the top left corner of its label. `path`, an SVG path, lets sparks run along it while power comes in |
| `far` | Optional: a picture whose transparency says how far away each part is, so fog lies in the distance first |

## What it says when it does not know

| What happened | What is shown |
|---|---|
| The reading is more than two hours old | The last one with its age, a plain sky by the clock, no rain or snow |
| The house does not answer | The same, and "Can't tell" on every light and label. The forecast stays until it is two hours old |
| One light cannot be read | That window is dark and its label says "Can't tell", never "Off" |
| The weather source has no hours | The seven days, and one line where the curve would be |
| No weather source | A plain sky by the clock, and where to name one |
| A number the source leaves out (sunburn, pressure, chance of rain) | Nothing in its place |
| The house pictures do not load | The sky alone, and the lights as a list |

A picture of the future is always marked: a dashed gold frame, the hour it stands for, and a large "Back to now".
The lights in it stay as they are now, because nobody can forecast a lamp, and the labels step aside.

Snow lies while it is snowing and for a day after, unless it has turned mild since (over 3 °C or 37 °F). The server
keeps this in memory; nothing is stored, and a restart forgets it.

## Who sees what

- The wall and signed-in people see the labels and your own pictures. A wall address outside `BURROW_WALL_NETS` gets
  the made-up house and no labels.
- The sun and the moon need to know where the house is. The server rounds that to **whole degrees** (about 100 km)
  before anything else sees it. If Home Assistant has not been told, the sun keeps plain clock hours and no sunrise or
  sunset is printed. Nothing guesses a place or asks an outside service for one.
- No part of this talks to the internet, and the browser never talks to Home Assistant.

## For whoever works on it

```mermaid
flowchart LR
  HA[Home Assistant] --> S["server: outside.ts, outside-house.ts"]
  F["house.local.json, house/"] --> S
  S -- "blocks.map.outside" --> W["outside.ts: words and numbers"]
  W --> P["page, resting screen, phone, computer"]
  W --> C["sky-scene, house-scene, falling"]
  C --> P
```

| File | Its one job |
|---|---|
| `server/modules/map/outside.ts` | What the screens are told: hours, sun, air, snow on the ground, lamps, labels |
| `server/modules/map/outside-house.ts` | The two files above, checked, and an entity's state in plain words |
| `client/src/wall/outside/outside.ts` | One moment, the curve's hours, the days, lamps and labels, on the wall's own clock |
| `client/src/wall/outside/hours-curve.ts` | The forecast curve as numbers, and the moment a finger on it means |
| `client/src/wall/outside/sky-scene.ts` | When the sky is drawn: its pace, stopping while hidden, stepping down on a slow computer, a painted sky with no WebGL |
| `client/src/wall/outside/house-scene.ts` | Mixes the four looks by the sun's height and the clouds, adds each lit lamp, lays fog by distance |
| `client/src/wall/outside/falling.ts` | Rain, snow and hail in front of the house, on the sky's clock |
| `client/src/wall/outside/cielo/` | The borrowed sky: sun and moon, weather to light, shader. [Where it came from](../client/src/wall/outside/cielo/NOTICE.md) |

There is one loop, the sky's. The house is drawn only when something changes.

```bash
bun test test/map-outside.test.ts test/wall-outside.test.ts test/wall-sky-scene.test.ts test/wall-hours-curve.test.ts
bun run build                          # the mockup borrows the built stylesheet
bun design/live-house/build.ts         # writes var/live-house-mockup.html
```

The mockup also needs two pieces of the running demo wall, its home board and its settings menu, saved as
`board.html` and `settings.html` in `var/live-house-snap/`.

The made-up house was modelled for this and rendered with Blender, with models and textures from
[Poly Haven](https://polyhaven.com) (CC0).
