/**
 * Puts the Outside mockup in one file with nothing to fetch:
 *   bun design/live-house/build.ts [folder with board.html and settings.html]
 * The folder holds the running demo wall's own markup (its home board and its settings menu), so the
 * mockup shows the real board; the whole stylesheet comes from the last `bun run build`.
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const here = import.meta.dir;
const root = join(here, '../..');
const snap = process.argv[2] ?? join(root, 'var/live-house-snap');
const pictures = process.argv[3] ?? join(root, 'client/public/house/sample');
const read = (path: string) => readFileSync(path, 'utf8');
const data = (path: string, type: string) => `data:${type};base64,${readFileSync(path).toString('base64')}`;

const bundle = await Bun.build({ entrypoints: [join(here, 'mockup.ts')], format: 'iife', minify: true, target: 'browser' });
if (!bundle.success) throw new AggregateError(bundle.logs, 'the mockup did not build');
const script = await bundle.outputs[0]!.text();

const marks = join(root, 'client/public/wall/kit/wx');
const wx = Object.fromEntries(readdirSync(marks).filter((f) => f.endsWith('.ground.svg')).map((f) => [f.replace('.ground.svg', ''), data(join(marks, f), 'image/svg+xml')]));
const house = JSON.parse(read(join(pictures, 'house.json'))) as { width: number; height: number; bare: Pics; snow?: Pics };
type Pics = { looks: Record<string, string>; glows: Record<string, { src: string; box: number[] }> };
const inline = (set: Pics | undefined): Pics | undefined => set && {
  looks: Object.fromEntries(Object.entries(set.looks).map(([k, f]) => [k, data(join(pictures, f), 'image/webp')])),
  glows: Object.fromEntries(Object.entries(set.glows).map(([k, g]) => [k, { ...g, src: data(join(pictures, g.src), 'image/webp') }])),
};
const mock = { wx, art: { ...house, bare: inline(house.bare), snow: inline(house.snow) }, board: read(join(snap, 'board.html')), settings: read(join(snap, 'settings.html')) };

const assets = join(root, 'client/dist/assets');
const css = readdirSync(assets).filter((f) => f.endsWith('.css')).map((f) => read(join(assets, f))).join('\n');
const chip = (key: string, items: [string, string][]) => items.map(([v, label]) => `<button type="button" data-set="${key}:${v}">${label}</button>`).join('');
const html = `<!DOCTYPE html>
<html lang="en" class="wall-doc" data-theme="christmas"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Outside: the house in the real weather</title>
<meta name="claude:search" content="Clickable mockup of a kitchen wall screen called Outside: a photo-style house under a moving sky that follows the weather, with hourly and daily forecast and light switches in the windows. Buttons change the screen, weather, time of day and missing data. Also a home board, a resting clock screen, settings, phone and computer views. All data is made up.">
<style>${css}</style><style>${read(join(root, 'client/src/wall/weather/outside.css'))}</style><style>${read(join(here, 'mockup.css'))}</style></head>
<body><div class="mk-bar"><h1>Outside <small>Mockup. The house, weather and lights are made up.</small></h1>
<div class="mk-set"><span>Screen</span>${chip('screen', [['outside', 'Outside page'], ['board', 'Home board'], ['rest', 'Resting screen'], ['settings', 'Settings'], ['phone', 'Phone'], ['desk', 'Computer']])}</div>
<div class="mk-set"><span>Weather</span>${chip('sky', [['plain', 'Partly cloudy'], ['clear', 'Clear'], ['snow', 'Snow'], ['rain', 'Rain'], ['fog', 'Fog'], ['storm', 'Storm']])}</div>
<div class="mk-set"><span>Time</span>${chip('time', [['noon', 'Noon'], ['dusk', 'Dusk'], ['night', 'Night']])}</div>
<details class="mk-more"><summary>More</summary><div>
<div class="mk-set"><span>Ground</span>${chip('snow', [['1', 'Snow'], ['0', 'Grass']])}</div>
<div class="mk-set"><span>Colors</span>${chip('theme', [['christmas', 'Christmas'], ['base', 'Everyday']])}</div>
<div class="mk-set"><span>If something is missing</span>${chip('data', [['full', 'All there'], ['few', 'Days only'], ['old', '3 hours old'], ['offline', 'House offline'], ['unset', 'Not set up']])}</div>
</div></details></div>
<div class="mk-room"><div class="mk-stage" data-stage></div></div>
<script>window.MOCK=${JSON.stringify(mock).replaceAll('<', '\\u003c')}</script><script>${script.replaceAll('</script', '<\\/script')}</script></body></html>`;
mkdirSync(join(root, 'var'), { recursive: true });
writeFileSync(join(root, 'var/live-house-mockup.html'), html);
console.log(`var/live-house-mockup.html, ${Math.round(html.length / 1024)} KB`);
