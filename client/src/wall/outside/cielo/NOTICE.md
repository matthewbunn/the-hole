# The sky renderer in this folder

Part of [Cielo Weather Card](https://github.com/fabioscarparo/cielo-weather-card) by Fabio Scarparo,
used under the MIT licence in [LICENSE](./LICENSE). Hearth keeps a small copy and never loads
anything from the card's site, its demo or a CDN.

| | |
|---|---|
| Version | v0.3.2 |
| Commit | `a409979b90d82b6732579660c5cedca7bf634ca4` |
| Taken on | 2026-12-22 |

## What was taken

| Here | Upstream |
|---|---|
| `util.ts` | the number and colour helpers of `src/20-util.js` |
| `astro.ts` | `src/30-astro.js` (sun and moon) |
| `sky-model.ts` | `src/40-sky-model.js` (weather to light) |
| `shader.ts` | the single-pass WebGL 1 shader of `src/50-shader.js` |
| `renderer.ts` | the WebGL 1 half of `src/60-renderer.js` |

`../sky-scene.ts` is Hearth's own: it decides when to draw, how often, and what to do without WebGL.

## What was changed

- Rewritten as typed modules. The upstream files are one script joined at build time.
- The light under a cloudy night sky (`ambBot` in `sky-model.ts`) is near grey instead of orange, to sit
  with the house's moonlit pictures.
- The sun's edge in `shader.ts` fades over more pixels, so it stays round when the sky is drawn small and
  stretched over a wall.
- The clouds' march starts at one of nine even places, a different one for each of any nine neighbours, and a
  second pass (`SKY_SMOOTH` in `shader.ts`) takes their mean. That takes out the hatching which shows when a small
  sky is stretched over a wall. Upstream blends several frames for this, in a tier that is left out here.
- Fog gets thinner with height only slowly, so the sky over a house in fog is fog too.
- The `high`, `cinema` and `epic` quality tiers are left out, with the code only they use. A wall's
  Raspberry Pi cannot hold them.
- The epic tier's engine (`vendor/epic-engine`, MIT, © 2026 Lovis Odin) is **not** included.
- The card itself, its editor, its translations, its demo data and its Home Assistant calls are not
  included. Weather reaches this code only through Hearth's own server.

## Taking a newer version

1. Clone the wanted tag somewhere outside this repository and read its `LICENSE` and `vendor/` notices again.
2. Compare the five `src/` files above between the old commit and the new one.
3. Carry over what changed in the parts listed here, and update the version, commit and date.
4. Run `bun test test/wall-sky-scene.test.ts` and `bunx tsc --noEmit`, then look at the sky in a browser.
