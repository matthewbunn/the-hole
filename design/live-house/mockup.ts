/**
 * The Outside mockup (docs/LIVE-HOUSE.md): every screen of the photo-style
 * house under the living sky, before any React. It draws with the real scene
 * (sky-scene.ts, house-scene.ts, falling.ts) and the real stylesheet
 * (outside.css); only the words, the weather and the lights are made up.
 * `bun design/live-house/build.ts` puts it in one file, var/live-house-mockup.html.
 */
import { SkyScene } from '../../client/src/wall/weather/sky-scene.ts';
import { HouseScene, type HouseArt, type HouseBox } from '../../client/src/wall/weather/house-scene.ts';
import { Falling } from '../../client/src/wall/weather/falling.ts';
import { SKY, degrees } from '../../client/src/wall/weather/sky.ts';

type Kit = { wx: Record<string, string>; art: HouseArt; board: string; settings: string };
const kit = (window as unknown as { MOCK: Kit }).MOCK;

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-22T21:50:00Z');
const ZONE = 'America/New_York';
const PLACE = { lat: 40, lon: -75 };
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: ZONE, ...o });
const hourWord = (t: number) => fmt({ hour: 'numeric' }).format(t).replace(' ', ' ');
const clock = (t: number) => { const [a, b] = fmt({ hour: 'numeric', minute: '2-digit' }).format(t).split(' '); return { time: a!, half: b! }; };
const dayKey = (t: number) => fmt({ day: 'numeric' }).format(t);
const longDay = (t: number) => `${fmt({ weekday: 'long' }).format(t)} ${dayKey(t)} ${fmt({ month: 'long' }).format(t)}`;

type Hour = { at: number; cond: string; temp: number; wet: number; wind: number };
type Day = { at: number; cond: string; high: number; low: number };
type Screen = 'outside' | 'board' | 'rest' | 'settings' | 'phone' | 'desk';
type Data = 'full' | 'few' | 'old' | 'offline' | 'unset';
type Lamp = 'on' | 'off' | 'unknown';

const PLAIN: [string, number, number, number][] = [
  ['partlycloudy', 31, 10, 8], ['partlycloudy', 30, 10, 8], ['cloudy', 29, 30, 9], ['cloudy', 28, 50, 10], ['snowy', 27, 80, 11], ['snowy', 26, 90, 12],
  ['snowy', 25, 90, 12], ['snowy', 25, 70, 10], ['cloudy', 24, 40, 9], ['partlycloudy', 22, 20, 8], ['clear-night', 21, 0, 6], ['clear-night', 19, 0, 5],
  ['clear-night', 18, 0, 5], ['clear-night', 17, 0, 4], ['clear-night', 17, 0, 4], ['sunny', 18, 0, 5], ['sunny', 20, 0, 6], ['sunny', 23, 0, 7],
  ['sunny', 27, 0, 8], ['sunny', 30, 0, 8], ['sunny', 33, 0, 9], ['partlycloudy', 34, 5, 9], ['partlycloudy', 34, 5, 9], ['partlycloudy', 33, 10, 8],
];
const DAYS: [string, number, number][] = [['partlycloudy', 33, 17], ['sunny', 34, 17], ['snowy', 30, 22], ['snowy', 28, 19], ['cloudy', 31, 20], ['partlycloudy', 36, 24], ['rainy', 41, 33], ['fog', 42, 34]];
const SKIES: Record<string, { label: string; cond: string; temp: number; wet: number; wind: number }> = {
  plain: { label: 'Partly cloudy', cond: 'partlycloudy', temp: 31, wet: 10, wind: 8 },
  clear: { label: 'Clear', cond: 'sunny', temp: 33, wet: 0, wind: 5 },
  snow: { label: 'Snow', cond: 'snowy', temp: 27, wet: 90, wind: 12 },
  rain: { label: 'Rain', cond: 'rainy', temp: 41, wet: 90, wind: 14 },
  fog: { label: 'Fog', cond: 'fog', temp: 38, wet: 20, wind: 3 },
  storm: { label: 'Storm', cond: 'lightning-rainy', temp: 66, wet: 95, wind: 24 },
};
/** Picking one of these also clears the snow from the ground; the Ground switch can put it back. */
const GREEN = new Set(['rain', 'fog', 'storm']);
const TIMES: Record<string, { label: string; at: number }> = {
  noon: { label: 'Noon', at: Date.parse('2026-12-22T17:00:00Z') },
  dusk: { label: 'Dusk', at: NOW },
  night: { label: 'Night', at: Date.parse('2026-12-23T01:30:00Z') },
};
const LAMPS: { id: string; name: string; spot: HouseBox; state: Lamp }[] = [
  { id: 'porch', name: 'Porch', spot: [872, 562, 172, 150], state: 'on' },
  { id: 'living', name: 'Living room', spot: [646, 566, 172, 126], state: 'on' },
  { id: 'kitchen', name: 'Kitchen', spot: [1046, 580, 94, 76], state: 'on' },
  { id: 'bedroom', name: 'Bedroom', spot: [672, 420, 124, 100], state: 'off' },
  { id: 'upstairs', name: 'Upstairs hall', spot: [882, 450, 292, 70], state: 'on' },
  { id: 'garage', name: 'Garage', spot: [1246, 562, 240, 144], state: 'off' },
  { id: 'path', name: 'Path lights', spot: [905, 706, 330, 70], state: 'on' },
  { id: 'holiday', name: 'Holiday lights', spot: [570, 284, 326, 130], state: 'on' },
];

const state = {
  screen: 'outside' as Screen, sky: 'plain', time: 'dusk', data: 'full' as Data, snow: true, theme: 'christmas',
  pick: null as null | { kind: 'hour' | 'day'; index: number }, lamps: Object.fromEntries(LAMPS.map((l) => [l.id, l.state])) as Record<string, Lamp>,
};
for (const [key, value] of new URLSearchParams(location.hash.slice(1))) {
  if (key === 'pick') { const [kind, index] = value.split('-'); state.pick = { kind: kind as 'hour' | 'day', index: Number(index) }; }
  else if (key === 'snow') state.snow = value === '1';
  else if (key in state) (state as Record<string, unknown>)[key] = value;
}

// ---------------------------------------------------------------- the made-up weather

const nowAt = () => TIMES[state.time]!.at;
const night = (t: number) => { const h = Number(fmt({ hour: 'numeric', hourCycle: 'h23' }).format(t)); return h < 7 || h >= 17; };
const facing = (cond: string, t: number) => (cond === 'sunny' && night(t) ? 'clear-night' : cond === 'clear-night' && !night(t) ? 'sunny' : cond);
function hours(): Hour[] {
  const sky = SKIES[state.sky]!;
  const first = Math.floor(nowAt() / HOUR) * HOUR;
  const shift = Math.round((first - Math.floor(NOW / HOUR) * HOUR) / HOUR);
  return PLAIN.map((_, i) => {
    const [cond, temp, wet, wind] = PLAIN[(((i + shift) % 24) + 24) % 24]!;
    const at = first + i * HOUR;
    const held = i < 4 && state.sky !== 'plain';
    return { at, cond: facing(i === 0 || held ? sky.cond : cond, at), temp: i === 0 || held ? sky.temp - i : temp, wet: held || i === 0 ? sky.wet : wet, wind: held || i === 0 ? sky.wind : wind };
  });
}
const days = (): Day[] => DAYS.map(([cond, high, low], i) => ({
  at: Date.parse('2026-12-22T17:00:00Z') + i * 24 * HOUR,
  cond: i ? cond : facing(SKIES[state.sky]!.cond, Date.parse('2026-12-22T17:00:00Z')),
  high: i ? high : Math.max(high, SKIES[state.sky]!.temp + 1), low: i ? low : Math.max(low, SKIES[state.sky]!.temp - 16),
}));

const readable = () => state.data === 'full' || state.data === 'few';
type Shown = { at: number; cond: string | null; temp: number | null; kind: 'now' | 'forecast'; hour?: Hour; day?: Day };
function shown(): Shown {
  const list = hours();
  if (state.pick && readable()) {
    if (state.pick.kind === 'hour' && state.data === 'full') { const h = list[state.pick.index]!; return { at: h.at, cond: h.cond, temp: h.temp, kind: 'forecast', hour: h }; }
    if (state.pick.kind === 'day') { const d = days()[state.pick.index]!; return { at: d.at, cond: d.cond, temp: null, kind: 'forecast', day: d }; }
  }
  if (!readable()) return { at: nowAt(), cond: null, temp: null, kind: 'now' };
  return { at: nowAt(), cond: list[0]!.cond, temp: list[0]!.temp, kind: 'now', hour: list[0]! };
}

// ---------------------------------------------------------------- the scene

const sceneBox = document.createElement('div');
sceneBox.className = 'wall-scene';
sceneBox.setAttribute('aria-hidden', 'true');
sceneBox.innerHTML = '<canvas data-layer="sky"></canvas><canvas data-layer="house"></canvas><canvas data-layer="falling"></canvas>';
const [skyCanvas, houseCanvas, fallCanvas] = [...sceneBox.querySelectorAll('canvas')] as [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const falling = new Falling(fallCanvas);
const sky = new SkyScene(sceneBox, skyCanvas, { quality: 'low', motion: !calm, offsetMinutes: -300, onFrame: (dt) => falling.tick(dt) });
const house = new HouseScene(houseCanvas, kit.art, { motion: !calm });

/** Which part of the picture each screen shows, in the picture's own px. */
const VIEW: Partial<Record<Screen, { crop: HouseBox; width: number; height: number }>> = {
  outside: { crop: [70, 71, 1794, 1009], width: 1920, height: 1080 },
  board: { crop: [0, 0, 1920, 1080], width: 1920, height: 1080 },
  rest: { crop: [0, 0, 1920, 1080], width: 1920, height: 1080 },
  settings: { crop: [0, 0, 1920, 1080], width: 1920, height: 1080 },
  phone: { crop: [520, 150, 1060, 762], width: 390, height: 300 },
  desk: { crop: [330, 130, 1360, 720], width: 1000, height: 440 },
};
/** The picture's own horizon, in its px from the top. */
const HORIZON = 652;

function light(snap = false): void {
  const view = VIEW[state.screen]!;
  const now = shown();
  const cond = now.cond ?? (night(now.at) ? 'clear-night' : 'sunny');
  const onlySky = state.screen === 'board' || state.screen === 'settings';
  const scale = Math.max(view.width / view.crop[2], view.height / view.crop[3]);
  const horizon = view.height - (view.height - view.crop[3] * scale) / 2 - (HORIZON - view.crop[1]) * scale;
  sky.frame({ width: view.width, height: view.height, horizon: onlySky ? 40 : horizon, land: onlySky ? 'none' : 'hills' });
  sky.show({ at: now.at, cond, place: PLACE, windMs: (now.hour?.wind ?? 6) * 0.447, bearing: 285, tempC: now.temp === null ? undefined : (now.temp - 32) / 1.8 }, snap);
  const tone = sky.tone!;
  houseCanvas.hidden = onlySky;
  fallCanvas.hidden = onlySky;
  house.frame({ width: view.width, height: view.height, crop: view.crop });
  house.show({
    elevation: tone.elevation, cloud: tone.cover, snow: state.snow || cond.startsWith('snowy'),
    lit: new Set(LAMPS.filter((l) => lampState(l.id) === 'on').map((l) => l.id)),
    fog: { amount: tone.fog, color: tone.horizon },
  }, snap);
  falling.show({ rain: tone.rain, snow: tone.snow, hail: tone.hail, lean: tone.lean, color: tone.day > 0.5 ? 'white' : 'lightsteelblue' });
  falling.frame(view.width, view.height);
}

// ---------------------------------------------------------------- the screens

const icon = (body: string, box = 48) => `<svg viewBox="0 0 ${box} ${box}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const LAMP: Record<Lamp, string> = {
  on: icon('<path d="M17 9h14l6 17H11z" fill="currentColor"/><path d="M24 26v13M16 40h16M7 32l-3 4M41 32l3 4M14 33l-1 4M34 33l1 4"/>'),
  off: icon('<path d="M17 9h14l6 17H11zM24 26v13M16 40h16"/>'),
  unknown: icon('<circle cx="24" cy="24" r="17" stroke-dasharray="5 6"/><path d="M19 19a5 5 0 1 1 7 5c-2 1-2 2-2 4M24 34v.2"/>'),
};
const CLOCK = icon('<circle cx="24" cy="24" r="17"/><path d="M24 14v11l7 4"/>');
const BACK = icon('<path d="M20 10L8 22l12 12M8 22h20a10 10 0 0 1 0 20h-6"/>');
const HOUSE = icon('<path d="M6 23L24 8l18 15M11 20v20h26V20M20 40V29h8v11"/>');
const HOME = icon('<path d="M30 10L16 24l14 14M17 24h24"/>');
const mark = (cond: string, size = '') => { const m = SKY[cond]?.mark; return m ? `<img src="${kit.wx[m]}" alt="" ${size}>` : ''; };
const word = (cond: string) => SKY[cond]?.word ?? '';
const lampState = (id: string): Lamp => (state.data === 'offline' ? 'unknown' : state.lamps[id]!);
const LAMP_WORD: Record<Lamp, string> = { on: 'On', off: 'Off', unknown: 'Can’t tell' };
const lit = () => LAMPS.filter((l) => lampState(l.id) === 'on').length;

function whenWord(now: Shown): string {
  if (now.day) return state.pick!.index === 0 ? 'Today' : fmt({ weekday: 'long' }).format(now.at);
  const gap = dayKey(now.at) !== dayKey(nowAt());
  return `${gap ? 'Tomorrow, ' : ''}${hourWord(now.at)}`;
}

function nowPanel(): string {
  const now = shown();
  const t = clock(nowAt());
  if (state.data === 'unset') {
    return `<section class="wall-outside-panel wall-outside-now" data-kind="none"><div class="wall-outside-head"><h2 class="wall-outside-k">Now</h2></div>
      <p class="wall-outside-word" style="margin-top:14px!important">No weather yet</p>
      <p class="wall-outside-note">${CLOCK}<span>The sky follows the clock until a weather source is picked in Settings, Outside.</span></p></section>`;
  }
  if (state.data === 'offline') {
    return `<section class="wall-outside-panel wall-outside-now" data-kind="none"><div class="wall-outside-head"><h2 class="wall-outside-k">Now</h2></div>
      <p class="wall-outside-word" style="margin-top:14px!important">The house is not answering</p>
      <p class="wall-outside-note">${CLOCK}<span>The sky follows the clock. Weather and lights come back on their own.</span></p></section>`;
  }
  if (state.data === 'old') {
    return `<section class="wall-outside-panel wall-outside-now" data-kind="old"><div class="wall-outside-head"><h2 class="wall-outside-k">Last word</h2><span class="wall-outside-tag">3 hours old</span></div>
      <div class="wall-outside-big">${mark('partlycloudy')}<b>33°</b></div><p class="wall-outside-word">Partly cloudy</p>
      <p class="wall-outside-note">${CLOCK}<span>No news since ${clock(nowAt() - 3 * HOUR).time} ${clock(nowAt() - 3 * HOUR).half}, so the picture shows a plain sky and no rain or snow.</span></p></section>`;
  }
  const d = days()[now.day ? state.pick!.index : dayKey(now.at) === dayKey(nowAt()) ? 0 : 1]!;
  const h = now.hour;
  const facts: [string, string][] = h && state.data === 'full'
    ? [['Feels like', `${h.temp - Math.round(h.wind * 0.7)}°`], ['Wind', `${h.wind} mph W`], [h.cond.startsWith('snow') || h.temp < 34 ? 'Chance of snow' : 'Chance of rain', `${h.wet}%`], ['Humidity', `${62 + Math.round(h.wet / 4)}%`]]
    : [];
  return `<section class="wall-outside-panel wall-outside-now" data-kind="${now.kind}" aria-live="polite">
    <div class="wall-outside-head"><h2 class="wall-outside-k">${now.kind === 'now' ? 'Now' : 'Forecast'}</h2><span class="${now.kind === 'now' ? 'wall-outside-tag' : 'wall-outside-count'}">${now.kind === 'now' ? 'Sample weather' : whenWord(now)}</span></div>
    <div class="wall-outside-big">${mark(now.cond!)}<b>${degrees(now.day ? now.day.high : now.temp)}</b></div>
    <p class="wall-outside-word">${word(now.cond!)}</p>
    <p class="wall-outside-span">${now.day ? `Low ${degrees(now.day.low)}` : `High ${degrees(d.high)} · Low ${degrees(d.low)}`}</p>
    ${facts.length ? `<dl class="wall-outside-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}
    ${now.kind === 'forecast' ? `<button type="button" class="wall-outside-back" data-do="now">${BACK}Back to now, ${t.time} ${t.half}</button>` : ''}</section>`;
}

function lampPanel(): string {
  const on = lit();
  return `<section class="wall-outside-panel wall-outside-lights"><div class="wall-outside-head"><h2 class="wall-outside-k">Lights</h2><span class="wall-outside-count">${state.data === 'offline' ? '' : on ? `${on} on` : 'all off'}</span></div>
    ${LAMPS.map((l) => { const s = lampState(l.id); return `<button type="button" class="wall-outside-light" data-state="${s}" data-lamp="${l.id}" aria-pressed="${s === 'on'}" ${s === 'unknown' ? 'disabled' : ''}>${LAMP[s]}<span>${l.name}</span><em>${LAMP_WORD[s]}</em></button>`; }).join('')}
    <p class="wall-outside-hint">${state.data === 'offline' ? 'Lights stay as they were.' : 'Or touch a window.'}</p></section>`;
}

function spots(): string {
  const [cx, cy, cw] = VIEW.outside!.crop;
  const k = 1920 / cw;
  return LAMPS.map((l) => {
    const s = lampState(l.id);
    const [x, y, w, h] = l.spot;
    const wide = Math.max(64, w * k);
    const high = Math.max(64, h * k);
    return `<button type="button" class="wall-outside-spot" data-lamp="${l.id}" ${s === 'unknown' ? 'disabled' : ''} aria-label="${l.name}: ${LAMP_WORD[s]}" style="left:${((x + w / 2 - cx) * k - wide / 2).toFixed(0)}px;top:${((y + h / 2 - cy) * k - high / 2).toFixed(0)}px;width:${wide.toFixed(0)}px;height:${high.toFixed(0)}px">${s === 'unknown' ? '<i>?</i>' : ''}</button>`;
  }).join('');
}

function hourStrip(): string {
  if (state.data === 'few') return `<p class="wall-outside-none">${CLOCK}This weather source sends days only, no hours.</p>`;
  const list = hours();
  const temps = list.map((h) => h.temp);
  const top = Math.max(...temps);
  const low = Math.min(...temps);
  const y = (t: number) => 122 + (1 - (t - low) / Math.max(1, top - low)) * 28;
  const wide = 1828 / 24;
  const pts = list.map((h, i) => [(i + 0.5) * wide, y(h.temp)] as const);
  const line = pts.map(([px, py], i) => { if (!i) return `M${px.toFixed(1)} ${py.toFixed(1)}`; const [qx, qy] = pts[i - 1]!; const m = (px + qx) / 2; return `C${m.toFixed(1)} ${qy.toFixed(1)} ${m.toFixed(1)} ${py.toFixed(1)} ${px.toFixed(1)} ${py.toFixed(1)}`; }).join('');
  const picked = state.pick?.kind === 'hour' ? state.pick.index : state.pick ? -1 : 0;
  return `<div class="wall-outside-hours" role="group" aria-label="The next 24 hours"><svg class="wall-outside-curve" viewBox="0 0 1828 160" preserveAspectRatio="none" aria-hidden="true"><path d="${line}"/>${pts.map(([px, py], i) => (i === picked ? `<circle cx="${px}" cy="${py}" r="7"/>` : '')).join('')}</svg>
    ${list.map((h, i) => `<button type="button" class="wall-outside-hour" data-hour="${i}" aria-pressed="${i === picked}" aria-label="${i ? hourWord(h.at) : 'Now'}, ${word(h.cond)}, ${h.temp} degrees"><span>${i ? hourWord(h.at) : 'Now'}</span>${mark(h.cond)}<b style="top:${(y(h.temp) - 38).toFixed(0)}px">${h.temp}°</b></button>`).join('')}</div>`;
}

function ahead(): string {
  if (state.data === 'offline' || state.data === 'unset') return '';
  if (state.data === 'old') return `<section class="wall-outside-panel wall-outside-ahead" data-days="false" style="height:120px"><p class="wall-outside-none" style="height:88px">${CLOCK}The forecast is over two hours old, so it is not shown.</p></section>`;
  return `<section class="wall-outside-panel wall-outside-ahead">${hourStrip()}
    <ol class="wall-outside-days">${days().map((d, i) => { const on = state.pick?.kind === 'day' && state.pick.index === i; return `<li><button type="button" class="wall-outside-day" data-day="${i}" aria-pressed="${on}" aria-label="${longDay(d.at)}, ${word(d.cond)}, high ${d.high}, low ${d.low}">${mark(d.cond)}<span><b>${i ? `${fmt({ weekday: 'short' }).format(d.at)} ${dayKey(d.at)}` : 'Today'}</b><strong>${d.high}°</strong><small>${d.low}°</small></span></button></li>`; }).join('')}</ol></section>`;
}

function outside(): string {
  const t = clock(nowAt());
  return `<div class="wall-outside">${spots()}<div class="wall-outside-shade"></div>
    <header class="wall-outside-bar"><button type="button" data-do="board">${HOME}<span>HOME</span></button><h1>THE HOUSE</h1>
      <nav aria-label="THE HOUSE pages"><button type="button" aria-pressed="false" data-do="map"><span>MAP</span></button><button type="button" aria-pressed="true">${HOUSE}<span>OUTSIDE</span></button></nav>
      <p class="wall-outside-when"><span>${longDay(nowAt())}</span><b>${t.time}<small>${t.half}</small></b></p></header>
    ${nowPanel()}${lampPanel()}${ahead()}</div>`;
}

function rest(): string {
  const t = clock(nowAt());
  const now = shown();
  const list = days().slice(1, 6);
  return `<div class="wall-rest" data-do="board"><div class="wall-rest-shade"></div><p class="wall-rest-touch">Touch anywhere to come back</p>
    <div class="wall-rest-foot"><div class="wall-rest-clock"><b>${t.time}<small>${t.half}</small></b><p>${longDay(nowAt())}</p></div>
    ${now.cond ? `<div class="wall-rest-now">${mark(now.cond)}<div><b>${degrees(now.temp)}</b><p>${word(now.cond)} · ${days()[0]!.high}° / ${days()[0]!.low}°</p></div></div>
    <div class="wall-rest-days">${list.map((d) => `<div class="wall-rest-day">${fmt({ weekday: 'short' }).format(d.at)}${mark(d.cond)}<b>${d.high}°</b><small>${d.low}°</small></div>`).join('')}</div>` : ''}</div></div>`;
}

function settings(): string {
  const row = (on: boolean, title: string, sub: string) => `<button type="button" class="wall-settings-toggle" aria-pressed="${on}" data-toggle><span class="wall-settings-switch" aria-hidden="true"><span></span></span><span><b>${title}</b><small>${sub}</small></span></button>`;
  const doc = new DOMParser().parseFromString(kit.settings, 'text/html');
  const nav = doc.querySelector('.wall-settings-nav')!;
  nav.querySelectorAll('[aria-current]').forEach((b) => b.removeAttribute('aria-current'));
  const own = doc.createElement('button');
  own.type = 'button'; own.textContent = 'Outside'; own.setAttribute('aria-current', 'page');
  nav.insertBefore(own, nav.querySelector('.wall-settings-lockline'));
  doc.querySelector('.wall-settings-main section')!.innerHTML = `<h2>Outside</h2><p class="wall-settings-sub">The house in the real weather. All of it starts off.</p>
    ${row(true, 'Outside page', 'A second page in THE HOUSE. Touching the weather at the top opens it too.')}
    ${row(true, 'Weather behind the home board', 'A quiet sky behind the cards.')}
    ${row(false, 'Outside as the resting screen', 'Takes the place of the newspaper after five quiet minutes.')}
    ${row(true, 'Moving weather', 'Off draws a still picture. The wall also stops by itself when it runs slow.')}
    <div class="wall-settings-toggle" style="cursor:default"><span style="flex:1"><b>Picture quality</b><small>Auto starts low and steps down if the wall falls behind.</small></span><span class="mk-pick"><button class="wall-settings-btn is-go">Auto</button><button class="wall-settings-btn">Low</button><button class="wall-settings-btn">Medium</button></span></div>`;
  return doc.body.innerHTML;
}

function pocket(desk: boolean): string {
  const now = shown();
  const list = state.data === 'full' ? hours().slice(0, desk ? 12 : 8) : [];
  const lampRow = (l: (typeof LAMPS)[number]) => { const s = lampState(l.id); return `<button type="button" class="po-lamp" data-lamp="${l.id}" data-state="${s}" aria-pressed="${s === 'on'}" ${s === 'unknown' ? 'disabled' : ''}>${LAMP[s]}<span>${l.name}<small>${LAMP_WORD[s]}</small></span></button>`; };
  const words = now.cond
    ? `<b>${degrees(now.day ? now.day.high : now.temp)}</b><span><strong>${word(now.cond)}</strong><small>${now.kind === 'forecast' ? `Forecast · ${whenWord(now)}` : `High ${days()[0]!.high}° · Low ${days()[0]!.low}°`}</small></span>`
    : `<span><strong>${state.data === 'old' ? 'Weather is 3 hours old' : state.data === 'unset' ? 'No weather yet' : 'The house is not answering'}</strong><small>The sky follows the clock.</small></span>`;
  const body = `<div class="po-scene" data-scene><div class="po-now" data-kind="${now.kind}">${words}${now.kind === 'forecast' ? '<button type="button" data-do="now">Now</button>' : ''}</div></div>
    ${list.length ? `<div class="po-card po-hours">${list.map((h, i) => `<button type="button" data-hour="${i}" aria-pressed="${(state.pick?.kind === 'hour' ? state.pick.index : 0) === i}"><small>${i ? hourWord(h.at) : 'Now'}</small>${mark(h.cond)}<b>${h.temp}°</b></button>`).join('')}</div>` : ''}
    <div class="po-card"><h2>Lights <small>${state.data === 'offline' ? '' : `${lit()} on`}</small></h2><div class="po-lamps">${LAMPS.map(lampRow).join('')}</div></div>
    ${readable() ? `<div class="po-card po-days">${days().slice(0, desk ? 7 : 5).map((d, i) => `<div><span>${i ? fmt({ weekday: desk ? 'short' : 'long' }).format(d.at) : 'Today'}</span>${mark(d.cond)}<b>${d.high}°</b><small>${d.low}°</small></div>`).join('')}</div>` : ''}`;
  const tabs = '<div class="po-tabs"><button type="button">Map</button><button type="button" aria-pressed="true">Outside</button></div>';
  if (desk) {
    return `<div class="po po-desk"><aside><p class="po-brow">Hearth</p>${['Today', 'The Calendar', 'The Family Map', 'Music', 'Tasks', 'Groceries', 'The kitchen wall'].map((n) => `<a ${n === 'The Family Map' ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</aside><main><header><div><p class="po-brow">The house</p><h1>Outside</h1></div>${tabs}</header>${body}</main></div>`;
  }
  return `<div class="po po-phone"><header><div><p class="po-brow">The house</p><h1>Outside</h1></div>${tabs}</header>${body}<nav class="po-nav">${['Today', 'Anki', 'Tasks', 'Letters', 'More'].map((n) => `<span ${n === 'More' ? 'data-on' : ''}>${n}</span>`).join('')}</nav></div>`;
}

// ---------------------------------------------------------------- the board, its header and its scene

function board(root: HTMLElement): void {
  root.innerHTML = kit.board;
  const wall = root.firstElementChild as HTMLElement;
  wall.removeAttribute('style');
  const home = wall.querySelector('.wall-home')!;
  const veil = document.createElement('div');
  veil.className = 'wall-scene-veil';
  home.parentElement!.insertBefore(sceneBox, home.parentElement!.firstChild);
  sceneBox.after(veil);
  const now = shown();
  const wx = wall.querySelector('.wall-wx');
  if (wx) {
    wx.setAttribute('data-wx', now.cond ? 'current' : 'old');
    wx.innerHTML = now.cond ? `<span class="wall-wx-mark">${mark(now.cond, 'width="64" height="64"')}</span><b class="wall-wx-temp">${degrees(now.temp)}</b><span class="wall-wx-words"><span>${word(now.cond)}</span></span>` : '';
    const door = wx.closest<HTMLElement>('.wall-place') ?? (wx as HTMLElement);
    door.style.cursor = 'pointer';
    door.dataset.do = 'outside';
  }
  const t = clock(nowAt());
  const c = wall.querySelector('.wall-clock');
  if (c) c.innerHTML = `${t.time}<span>${t.half}</span>`;
}

const stage = document.querySelector<HTMLElement>('[data-stage]')!;
const SIZE: Record<Screen, [number, number]> = { outside: [1920, 1080], board: [1920, 1080], rest: [1920, 1080], settings: [1920, 1080], phone: [390, 844], desk: [1280, 800] };

function draw(snap = false): void {
  document.documentElement.dataset.theme = state.theme;
  const [w, h] = SIZE[state.screen];
  stage.style.width = `${w}px`;
  stage.style.height = `${h}px`;
  stage.dataset.screen = state.screen;
  sceneBox.remove();
  if (state.screen === 'phone' || state.screen === 'desk') {
    stage.innerHTML = pocket(state.screen === 'desk');
    stage.querySelector('[data-scene]')!.prepend(sceneBox);
  } else if (state.screen === 'board' || state.screen === 'settings') {
    board(stage);
    if (state.screen === 'settings') (stage.firstElementChild as HTMLElement).insertAdjacentHTML('beforeend', settings());
  } else {
    stage.innerHTML = `<div class="app panel wall">${state.screen === 'outside' ? outside() : rest()}</div>`;
    stage.firstElementChild!.prepend(sceneBox);
  }
  fit();
  light(snap);
  document.querySelectorAll<HTMLButtonElement>('[data-set]').forEach((b) => {
    const [key, value] = b.dataset.set!.split(':') as [keyof typeof state, string];
    b.setAttribute('aria-pressed', String(key === 'snow' ? state.snow === (value === '1') : state[key] === value));
  });
}

function fit(): void {
  const [w, h] = SIZE[state.screen];
  const room = stage.parentElement!;
  const k = Math.min(room.clientWidth / w, (room.clientHeight || h) / h, state.screen === 'phone' || state.screen === 'desk' ? 1.25 : 4);
  stage.style.transform = `translate(-50%, -50%) scale(${k})`;
}
addEventListener('resize', fit);

document.addEventListener('click', (event) => {
  const el = (event.target as Element).closest<HTMLElement>('[data-set],[data-hour],[data-day],[data-lamp],[data-toggle],[data-do]');
  if (!el) return;
  if (el.dataset.set) {
    const [key, value] = el.dataset.set.split(':') as [string, string];
    if (key === 'snow') state.snow = value === '1'; else (state as Record<string, unknown>)[key] = value;
    if (key === 'sky') state.snow = !GREEN.has(value);
    if (key !== 'theme' && key !== 'snow') state.pick = null;
  } else if (el.dataset.hour) state.pick = el.dataset.hour === '0' ? null : { kind: 'hour', index: Number(el.dataset.hour) };
  else if (el.dataset.day) state.pick = { kind: 'day', index: Number(el.dataset.day) };
  else if (el.dataset.lamp) state.lamps[el.dataset.lamp] = state.lamps[el.dataset.lamp] === 'on' ? 'off' : 'on';
  else if (el.dataset.toggle !== undefined) { el.setAttribute('aria-pressed', String(el.getAttribute('aria-pressed') !== 'true')); return; }
  else if (el.dataset.do === 'now') state.pick = null;
  else if (el.dataset.do === 'board' || el.dataset.do === 'outside') { state.screen = el.dataset.do as Screen; state.pick = null; }
  else return;
  draw();
});

draw(true);
(window as unknown as { mock: unknown }).mock = { state, draw, sky, house };
