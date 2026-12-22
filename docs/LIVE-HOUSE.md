# Outside: the house in the real weather

A photo-style picture of the house under a living sky. The sky follows the clock and the weather Home
Assistant reports, the windows light up with the real lights, and labels beside the house say what the doors,
the car and the lights are doing. Touch a window or its label to switch that light. Drag along the forecast to
see the house in tonight's snow.

![The Outside page on the kitchen wall, with the made-up house](screenshots/outside.jpg)

| The forecast, dragged to midnight | On a phone |
|---|---|
| ![The same house in snow at night, in a dashed gold frame](screenshots/outside-forecast.jpg) | <img alt="The picture, the hours and the doors in one column" src="screenshots/outside-phone.jpg" width="240"> |

## Where it stands

| Part | State |
|---|---|
| Kitchen wall: the page, the sky behind the home board, the resting screen, the switches in the settings | Done, tested |
| Phones, tablets and computers: a tab beside the Map | Done, tested |
| Server: hours ahead, sun times, lamps, labels, settings, your own pictures | Done, tested |
| Made-up house to show it with | Done |
| Pictures of your own house | [Yours to add](#your-own-house) |
| Speed on the wall's own Raspberry Pi | Not measured. It can only be measured there |

It joins two handoffs, because the owner saw that they are one feature: the photorealistic house
([LIVE-HOUSE-VIEW.md](LIVE-HOUSE-VIEW.md), PR #14) and the animated weather sky
([CIELO-WEATHER-HANDOFF.md](CIELO-WEATHER-HANDOFF.md), PR #15). Their rules still stand.

## Three places, each with its own switch

All of them are off until someone turns them on, in the wall's settings menu or with `BURROW_OUTSIDE` in `.env`.

| Place | `BURROW_OUTSIDE` | What it shows |
|---|---|---|
| **Outside page** | `page` | A second page behind THE HOUSE door, also opened by touching the weather at the top of the wall. On phones and computers it is a tab beside the Map (`/map?view=outside`). |
| **Behind the home board** | `board` | Only the sky, behind dark glass, so every card and the words at the top stay readable. It takes no touches. |
| **Resting screen** | `rest` | The house, a large clock and the forecast, in place of The Daily newspaper and at the same quiet moments. The newspaper stays the default. |

`BURROW_OUTSIDE=page,rest` turns on two of them. Moving weather and picture quality have their own switches in the
settings menu. While all three are off, the wall is told nothing about any of this and asks the house for nothing.

## What a touch does

| Touch | What happens |
|---|---|
| A window or a lamp in the picture, or a light's label | That light switches. On a phone the lights are buttons under the picture |
| **Lights**, on the wall | Every light as a list |
| Drag along the hours | The house, the sky and the numbers show that hour |
| A day | That day at noon |
| **Back to now** | The house as it is |
| The resting screen | The home board comes back, as it does from the newspaper. On the forecast, the Outside page opens instead |

Doors, locks, the car and the meter are only read. No touch on this page can open or unlock anything.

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
| The house does not answer for 20 seconds | "Can't tell" on every light and label. The weather and the forecast stay until they are two hours old |
| A light does not switch | It goes back to what it was, with the house's own reason |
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
  S -- "every 4 s while a page is open" --> L["live.ts: the lights, and what is no longer known"]
  S -- "blocks.map.outside, with the wall's board" --> W["outside.ts: words and numbers"]
  L --> W
  W --> P["page, resting screen, home board, phone, computer"]
  W --> C["picture.ts: sky, house, falling"]
  C --> P
```

| File | Its one job |
|---|---|
| `server/modules/map/outside.ts` | What the screens are told: hours, sun, air, snow on the ground, lamps, labels |
| `server/modules/map/outside-house.ts` | The two files above, checked, and an entity's state in plain words |
| **`client/src/wall/outside/`** | |
| `outside.ts` | One moment, the curve's hours, the days, lamps and labels, on the wall's own clock |
| `live.ts` | An open page's reads and light switches, and when the house counts as lost |
| `hours-curve.ts`, `HoursStrip.tsx` | The forecast curve as numbers, and the strip a finger moves along |
| `picture.ts`, `framing.ts` | The three canvases as one thing, and where a point of the house lands on the screen |
| `sky-scene.ts` | When the sky is drawn: its pace, stopping while hidden, stepping down on a slow computer, a painted sky with no WebGL |
| `house-scene.ts` | Mixes the four looks by the sun's height and the clouds, adds each lit lamp, lays fog by distance |
| `falling.ts` | Rain, snow and hail in front of the house, on the sky's clock |
| `cielo/` | The borrowed sky: sun and moon, weather to light, shader. [Where it came from](../client/src/wall/outside/cielo/NOTICE.md) |
| `OutsidePage.tsx`, `OutsideRest.tsx`, `OutsideBoardSky.tsx` | The three places on the wall |
| **`client/src/screens/`** | |
| `Outside.tsx`, `MapDoor.tsx` | The page on phones and computers, and its two tabs |

There is one loop, the sky's. The house is drawn only when something changes, and nothing is drawn while nobody can
see it.

```bash
bun test test/map-outside.test.ts test/wall-outside.test.ts test/wall-sky-scene.test.ts test/wall-hours-curve.test.ts \
  test/outside-live.test.ts test/outside-wall.test.tsx test/outside-portal.test.tsx
```

The made-up house was modelled for this and rendered with Blender, with models and textures from
[Poly Haven](https://polyhaven.com) (CC0).
