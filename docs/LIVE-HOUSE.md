# Outside: the house in the real weather

A photo-style picture of the house under a living sky. The sky follows the clock and the weather Home
Assistant reports, the windows light up with the real lights, and touching a window switches that light.

![The Outside page, from the mockup](screenshots/outside-mockup.jpg)

This joins two handoffs into one feature, because the owner saw that they are one: the photorealistic house
([LIVE-HOUSE-VIEW.md](LIVE-HOUSE-VIEW.md), PR #14) and the animated weather sky
([CIELO-WEATHER-HANDOFF.md](CIELO-WEATHER-HANDOFF.md), PR #15). Their rules still stand. This page says how
they fit together and what is done.

## Where it is

| Part | State |
|---|---|
| Sky renderer, on its own, with no network or Home Assistant code | Done, tested |
| House pictures, lamps, falling rain and snow | Done, tested |
| Sample house (made up, original) | Done |
| Mockup of every screen | Done, **waiting for the owner's yes** |
| Hourly forecast and settings on the server | Next |
| The screens in the app (React) | After the yes (AGENTS.md, section 4) |
| Speed on the wall's own Raspberry Pi | Not measured. It can only be measured there |

## Three places, each with its own switch

All of them are off until someone turns them on in the wall's settings menu.

| Place | What it shows |
|---|---|
| **Outside page** | A second page behind THE HOUSE door, also opened by touching the weather at the top of the wall. The house, the weather now, 24 hours, eight days and the lights. A tab beside the Map on phones and computers. |
| **Behind the home board** | Only the sky, behind a veil of the wall's own ground colour, so every card stays readable. It takes no touches. |
| **Resting screen** | The house, a large clock and five days, in place of The Daily newspaper. The newspaper stays the default. |

## The picture is three layers

```mermaid
flowchart TB
  A["1. Sky: one small WebGL canvas, scaled up"] --> B["2. House: pictures with a see-through sky"]
  B --> C["3. Rain and snow in front"]
  C --> D["Panels and touch areas (HTML)"]
```

| File in `client/src/wall/weather/` | Its one job |
|---|---|
| `cielo/` | The borrowed sky: sun and moon, weather to light, shader. [Where it came from](../client/src/wall/weather/cielo/NOTICE.md) |
| `sky-scene.ts` | When the sky is drawn: its pace, stopping while hidden, stepping down on a slow computer, a painted sky with no WebGL |
| `house-scene.ts` | The house: mixes clear, grey, dusk and night by the sun's height, and adds each lit lamp |
| `falling.ts` | Rain, snow and hail in front of the house, on the sky's clock |

There is one loop, the sky's. The house is drawn only when something changes.

## What it says when it does not know

| What happened | What is shown |
|---|---|
| The reading is more than two hours old | A plain sky by the clock, no rain or snow, and how old the reading is |
| The house does not answer | The same sky, in words, and "Can't tell" on every light |
| One light cannot be read | That window is dark with a "?", never shown as off |
| No hourly forecast from this weather entity | The days only |
| No weather entity | The page says where to name one |
| The house pictures do not load | The sky alone, and the lights as a list |

A picture of the future is always marked: a dashed panel, the hour it stands for, and a large "Back to now".
Lights in it stay as they are now, because nobody can forecast a lamp.

Snow lies on the ground while it is snowing, and after that for as long as the last day's readings stayed near
freezing. The server works this out in memory; nothing is stored.

## Where the house is

The sun and moon need a place. The server reads it from Home Assistant and hands the browser **whole degrees
only** (about 100 km), never an address. With none, the sun keeps plain clock hours and no sunrise or sunset is
printed. Nothing guesses a location or asks an outside service for one.

## Your own house

`client/public/house/sample/` holds a made-up house, so the feature works out of the box. A real house is private:
its pictures and the list of which light is which stay out of this public repository.

Every picture must be taken from **one fixed spot**. For each ground (bare, and snowy if you like):

1. A clear day, a grey day, just after sunset with the lights off, and night with the lights off.
2. After dark, one picture per light with only that light on.

`house.json` beside the pictures lists them. A lamp's picture holds only that lamp's own glow on black, cut to
`box` (x, y, width, height in the full picture's px):

```json
{
  "width": 1920, "height": 1080,
  "bare": {
    "looks": { "clear": "clear.webp", "overcast": "grey.webp", "dusk": "dusk.webp", "night": "night.webp" },
    "glows": { "porch": { "src": "porch-glow.webp", "box": [507, 351, 1152, 729] } }
  }
}
```

The sky in every look is cut out (transparent), so the living sky shows through.

## Working on it

```bash
bun test test/wall-sky-scene.test.ts   # the numbers and the loop
bun run build                          # the mockup borrows the built stylesheet
bun design/live-house/build.ts         # writes var/live-house-mockup.html
```

The mockup also needs two pieces of the running demo wall, its home board and its settings menu, saved as
`board.html` and `settings.html` in `var/live-house-snap/`.
