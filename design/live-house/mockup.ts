/**
 * The Outside mockup (docs/LIVE-HOUSE.md): every screen of the photo-style
 * house under the living sky, before any React. It draws with the real scene
 * (sky-scene.ts, house-scene.ts, falling.ts), the real forecast curve
 * (hours-curve.ts), the real words (outside.ts) and the real stylesheet
 * (outside.css). Only what the server would send is made up.
 * `bun design/live-house/build.ts` puts it in one file, var/live-house-mockup.html.
 */
import type { MapOutside, MapWeather } from '../../client/src/api.ts';
import { houseDay, setHouseTimeZone } from '../../client/src/wall/home/header.ts';
import { SkyScene } from '../../client/src/wall/outside/sky-scene.ts';
import type { House } from '../../client/src/wall/outside/house.ts';
import { HouseScene, type HouseBox } from '../../client/src/wall/outside/house-scene.ts';
import { Falling } from '../../client/src/wall/outside/falling.ts';
import { hoursCurve, momentAt, placeOf, SAY_WET, type CurveBox, type HoursCurve } from '../../client/src/wall/outside/hours-curve.ts';
import {
  condWord, dayWord, lampWord, outsideFacts, outsideLamps, outsideNews, outsidePins, skyFor, timeWords, warmth, whenWords,
  type LampState, type OutsideFact, type OutsideLamp, type OutsidePick, type OutsidePin,
} from '../../client/src/wall/outside/outside.ts';
import { isSunUp, sunEvents } from '../../client/src/wall/outside/cielo/astro.ts';
import { degrees, skyMark } from '../../client/src/wall/weather/sky.ts';
import { ICON, glyph } from './glyphs.ts';

type Kit = { wx: Record<string, string>; house: House; board: string; settings: string };
const kit = (window as unknown as { MOCK: Kit }).MOCK;

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-22T21:50:00Z');
const ZONE = 'America/New_York';
setHouseTimeZone(ZONE);
const PLACE = { lat: 40, lon: -75 };
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: ZONE, ...o });
const clock = (t: number) => { const [a, b] = fmt({ hour: 'numeric', minute: '2-digit' }).format(t).split(/\s/); return { time: a!, half: b! }; };
const longDay = (t: number) => `${fmt({ weekday: 'long' }).format(t)}, ${fmt({ month: 'long', day: 'numeric' }).format(t)}`;

type Screen = 'outside' | 'board' | 'rest' | 'settings' | 'phone' | 'desk';
type Data = 'full' | 'few' | 'old' | 'offline' | 'unset';

/** An ordinary day from 4 PM on: condition, degrees, chance of rain or snow, wind. */
const PLAIN: [string, number, number, number][] = [
  ['partlycloudy', 31, 10, 8], ['partlycloudy', 30, 10, 8], ['cloudy', 29, 10, 9], ['cloudy', 28, 15, 9], ['partlycloudy', 27, 20, 8], ['cloudy', 26, 40, 10],
  ['snowy', 26, 70, 11], ['snowy', 25, 90, 12], ['snowy', 25, 80, 12], ['snowy', 24, 60, 10], ['cloudy', 22, 30, 9], ['partlycloudy', 20, 10, 7],
  ['clear-night', 19, 0, 5], ['clear-night', 18, 0, 5], ['clear-night', 17, 0, 4], ['sunny', 17, 0, 4], ['sunny', 19, 0, 5], ['sunny', 22, 0, 6],
  ['sunny', 26, 0, 7], ['sunny', 30, 0, 8], ['sunny', 33, 0, 9], ['partlycloudy', 34, 5, 9], ['partlycloudy', 34, 5, 9], ['partlycloudy', 33, 10, 8],
];
const DAYS: [string, number, number, number][] = [['partlycloudy', 34, 17, 90], ['sunny', 34, 17, 0], ['snowy', 30, 22, 80], ['snowy', 28, 19, 70], ['cloudy', 31, 20, 20], ['partlycloudy', 36, 24, 10], ['rainy', 41, 33, 90]];
const SKIES: Record<string, { label: string; cond: string; temp: number; wet: number; wind: number }> = {
  plain: { label: 'Partly cloudy', cond: 'partlycloudy', temp: 31, wet: 10, wind: 8 },   // its degrees follow the hour (PLAIN)
  clear: { label: 'Clear', cond: 'sunny', temp: 33, wet: 0, wind: 5 },
  snow: { label: 'Snow', cond: 'snowy', temp: 27, wet: 90, wind: 12 },
  rain: { label: 'Rain', cond: 'rainy', temp: 44, wet: 90, wind: 14 },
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
/** What stands beside the house: a light, or something the house reports. */
const LABELS: MapOutside['labels'] = [
  { place: 'patio', name: null, light: 'patio' }, { place: 'bedroom', name: null, light: 'bedroom' },
  { place: 'garage', name: 'Garage door', value: 'Closed', unit: null, tone: 'plain' }, { place: 'car', name: 'Car', value: 'Charging', unit: '82%', tone: 'flow' },
  { place: 'power', name: 'House', value: '0.87', unit: 'kW', tone: 'flow' }, { place: 'living', name: null, light: 'living' }, { place: 'door', name: 'Front door', value: 'Locked', unit: null, tone: 'plain' },
];
/** The lamps that start off. */
const DARK = new Set(['bedroom', 'garage']);
const LAMPS = Object.keys(kit.house.lights);

const state = {
  screen: 'outside' as Screen, sky: 'plain', time: 'dusk', data: 'full' as Data, snow: true, theme: 'christmas', foot: 'hours' as 'hours' | 'lights', open: false,
  pick: null as OutsidePick, lamps: Object.fromEntries(LAMPS.map((id) => [id, !DARK.has(id)])) as Record<string, boolean>,
};
for (const [key, value] of new URLSearchParams(location.hash.slice(1))) {
  if (key === 'pick') {
    const [kind, n] = value.split('-');
    const start = TIMES[new URLSearchParams(location.hash.slice(1)).get('time') ?? 'dusk']!.at;
    state.pick = kind === 'day' ? { kind: 'day', day: houseDay(new Date(start + Number(n) * 24 * HOUR)) } : { kind: 'hour', at: start + Number(n) * HOUR };
  }
  else if (key === 'snow') state.snow = value === '1';
  else if (key === 'open') state.open = value === '1';
  else if (key === 'lamps') for (const id of LAMPS) state.lamps[id] = value === 'all' || value.split('+').includes(id);
  else if (key in state) (state as Record<string, unknown>)[key] = value;
}
if (GREEN.has(state.sky) && !location.hash.includes('snow=')) state.snow = false;

// ---------------------------------------------------------------- what the server would send

const nowAt = () => TIMES[state.time]!.at;
const iso = (t: number) => new Date(t).toISOString();
/** What the real page would be told, for the choices made above the stage. */
function told(): { weather: MapWeather | undefined; outside: MapOutside } {
  const sky = SKIES[state.sky]!;
  const { data } = state;
  const start = nowAt();
  const first = Math.floor(start / HOUR) * HOUR;
  const shift = Math.round((first - Math.floor(NOW / HOUR) * HOUR) / HOUR);
  const plain = (i: number) => PLAIN[(((i + shift) % 24) + 24) % 24]!;
  const picked = state.sky !== 'plain';
  const temp = picked ? sky.temp : plain(0)[1];
  const hours: MapOutside['hours'] = [{ at: iso(first), condition: sky.cond, temperature: temp, chance: sky.wet, wind: sky.wind, bearing: 285, humidity: null }];
  for (let i = 0; i < 24; i++) {
    const [cond, usual, wet, wind] = plain(i + 1);
    // The weather picked above holds for a while, a clear sky for the whole day, then runs into the ordinary one.
    const held = picked && (i < 6 || state.sky === 'clear');
    const warm = usual + (temp - plain(0)[1]) * Math.max(0, 1 - i / 14);
    const chance = held ? Math.max(0, sky.wet - i * 6) : warm > 35 ? Math.min(wet, 20) : wet;
    const word = held ? sky.cond : warm > 35 && cond === 'snowy' ? 'cloudy' : cond;
    hours.push({ at: iso(first + (i + 1) * HOUR), condition: word, temperature: Math.round(warm), chance, wind: held ? sky.wind : wind, bearing: 285, humidity: 58 + Math.round(chance / 3) });
  }
  const days = DAYS.map(([cond, high, low, wet], i) => {
    const day = houseDay(new Date(start + i * 24 * HOUR));
    if (i > 1) return { day, condition: cond, wet, high, low };
    // Today and tomorrow say what the hours say.
    const its = hours.filter((hour) => houseDay(new Date(hour.at)) === day);
    const wettest = its.reduce((a, b) => ((b.chance ?? 0) > (a.chance ?? 0) ? b : a), its[0]!);
    const rough = (wettest.chance ?? 0) >= 50;
    const degreesOf = its.map((hour) => hour.temperature ?? temp);
    return {
      day, condition: rough ? wettest.condition! : i ? cond : sky.cond, wet: wettest.chance ?? 0,
      high: Math.max(picked && !i ? temp + 1 : high, ...degreesOf), low: Math.min(picked && !i ? temp - 9 : low, ...degreesOf),
    };
  });
  const read = data === 'old' ? start - 3 * HOUR : data === 'offline' ? start - 12 * 60_000 : start - 60_000;
  const forecast = data !== 'old' && data !== 'unset';
  const events = sunEvents(start, start + 26 * HOUR, PLACE.lat, PLACE.lon);
  const next = (type: 'rise' | 'set') => { const event = events.find((e) => e.type === type); return event ? iso(event.t) : null; };
  const connected = data !== 'offline';
  return {
    weather: data === 'unset' ? undefined : {
      now: { condition: sky.cond, temperature: temp, unit: '°F', observed_at: iso(read), stale: data === 'old' || !connected },
      forecast: forecast ? days.map(({ day, condition, high, low }) => ({ day, condition, high, low })) : [], forecast_at: forecast ? iso(start - 20 * 60_000) : null,
    },
    outside: {
      page: true, board: true, rest: true, motion: true, quality: 'auto', sample: true, connected, place: PLACE,
      sun: connected ? { up: isSunUp(start, PLACE.lat, PLACE.lon), rising: next('rise'), setting: next('set') } : null,
      hours: forecast && data !== 'few' ? hours : [], hours_at: forecast && data !== 'few' ? iso(start - 20 * 60_000) : null,
      chances: data === 'few' ? {} : Object.fromEntries(days.map(({ day, wet }) => [day, wet])),
      air: data !== 'full' ? null : {
        feels: Math.round(temp - Math.max(0, sky.wind - 3) * 0.8), humidity: 58 + Math.round(sky.wet / 3), wind: sky.wind, wind_unit: 'mph', bearing: 285, pressure: 30.12, pressure_unit: 'inHg', uv: 1, cloud: null,
      },
      snow: state.snow, house: null,
      lights: Object.fromEntries(LAMPS.map((id) => [id, { entity: `light.${id}`, on: connected ? state.lamps[id]! : null }])),
      labels: LABELS.map((label) => ('light' in label ? label
        : !connected ? { ...label, value: 'Can’t tell', unit: null, tone: 'unknown' as const }
          : label.place === 'garage' && state.open ? { ...label, value: 'Open', tone: 'look' as const } : label)),
    },
  };
}

/** One read of it, in the words and numbers the screens show. */
function read() {
  const { weather, outside } = told();
  const unit = weather?.now?.unit ?? null;
  const news = outsideNews(weather, outside, new Date(nowAt()), state.pick);
  return { ...news, news, outside, unit, lamps: outsideLamps(outside, kit.house), pins: outsidePins(outside, kit.house), when: whenWords(news.shown, new Date(nowAt())) };
}
type Told = ReturnType<typeof read>;

// ---------------------------------------------------------------- the scene

const sceneBox = document.createElement('div');
sceneBox.className = 'wall-scene';
sceneBox.setAttribute('aria-hidden', 'true');
sceneBox.innerHTML = '<canvas data-layer="sky"></canvas><canvas data-layer="house"></canvas><canvas data-layer="falling"></canvas>';
const [skyCanvas, houseCanvas, fallCanvas] = [...sceneBox.querySelectorAll('canvas')] as [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const falling = new Falling(fallCanvas);
const sky = new SkyScene(sceneBox, skyCanvas, { quality: 'low', motion: !calm, offsetMinutes: -300, onFrame: (dt) => falling.tick(dt) });
const house = new HouseScene(houseCanvas, kit.house, { motion: !calm });

/** Which part of the picture each screen shows, in the picture's own px. */
const VIEW: Record<Screen, { crop: HouseBox; width: number; height: number }> = {
  outside: { crop: [0, 0, 1920, 1080], width: 1920, height: 1080 },
  board: { crop: [0, 0, 1920, 1080], width: 1920, height: 1080 },
  rest: { crop: [0, 0, 1920, 1080], width: 1920, height: 1080 },
  settings: { crop: [0, 0, 1920, 1080], width: 1920, height: 1080 },
  phone: { crop: [664, 34, 812, 958], width: 390, height: 460 },
  desk: { crop: [250, 60, 1500, 776], width: 1044, height: 540 },
};

function light(snap = false): void {
  const view = VIEW[state.screen];
  const { news, outside, unit, lamps } = read();
  const asked = skyFor(news, outside, unit);
  const onlySky = state.screen === 'board' || state.screen === 'settings';
  const scale = Math.max(view.width / view.crop[2], view.height / view.crop[3]);
  const horizon = view.height - (view.height - view.crop[3] * scale) / 2 - (kit.house.horizon - view.crop[1]) * scale;
  // Only the strip above the picture's land is ever seen: a little past the horizon, for the mist on it.
  const strip = Math.ceil(view.height - horizon + 34);
  sceneBox.style.setProperty('--sky', onlySky ? '100%' : `${strip}px`);
  sky.frame(onlySky ? { width: view.width, height: view.height, horizon: 40 } : { width: view.width, height: strip, horizon: 34, reach: 0.56 });
  sky.show(asked, snap);
  const tone = sky.tone!;
  houseCanvas.hidden = onlySky;
  fallCanvas.hidden = onlySky;
  house.frame({ width: view.width, height: view.height, crop: view.crop });
  house.show({
    elevation: tone.elevation, cloud: tone.cover, snow: outside.snow || asked.cond.startsWith('snowy'),
    lit: new Set(lamps.filter((lamp) => lamp.state === 'on').map((lamp) => lamp.id)),
    fog: { amount: tone.fog, color: tone.horizon },
  }, snap);
  falling.show({ rain: tone.rain, snow: tone.snow, hail: tone.hail, lean: tone.lean, color: tone.day > 0.5 ? 'white' : 'lightsteelblue' });
  falling.frame(view.width, view.height);
}

// ---------------------------------------------------------------- the pieces of the wall's page

const LAMP: Record<LampState, string> = { on: ICON.lampOn, off: ICON.lampOff, unknown: ICON.lampUnknown };
const FACT: Record<OutsideFact['id'], string> = { wind: ICON.wind, wet: ICON.umbrella, humidity: ICON.drop, pressure: ICON.gauge, uv: ICON.uv };
const NOTHING = { unset: 'No weather yet', offline: 'The house is not answering', quiet: 'No weather yet' } as const;
const WHY = {
  unset: 'The sky follows the clock until a weather source is named.',
  offline: 'The sky follows the clock. Weather and lights come back on their own.',
  quiet: 'The weather source has not said anything yet. The sky follows the clock.',
} as const;
/** "↑ 33°  ↓ 17°  ·  Feels like 25°", as far as they are known. */
const span = (shown: Told['shown']): string => {
  if (shown.kind === 'old' || shown.kind === 'none') return '';
  if (shown.kind === 'day') return shown.day?.low === null ? '' : `Low ${degrees(shown.day!.low)}`;
  const range = [shown.day?.high != null ? `↑ ${degrees(shown.day.high)}` : '', shown.day?.low != null ? `↓ ${degrees(shown.day.low)}` : ''].filter(Boolean).join('&ensp;');
  return [range, shown.feels === null ? '' : `Feels like ${degrees(shown.feels)}`].filter(Boolean).join('&ensp;·&ensp;');
};

function nowColumn(): string {
  const { shown, news, outside, unit, when } = read();
  const box = (kind: string, body: string) => `<section class="wall-outside-now" data-kind="${kind}" aria-live="polite">${body}</section>`;
  const note = (words: string) => `<p class="wall-outside-note">${ICON.clock}<span>${words}</span></p>`;
  if (shown.kind === 'none') return box('none', `<div class="wall-outside-head"><h2>Now</h2></div><p class="wall-outside-word" style="margin-top:8px">${NOTHING[shown.why]}</p>${note(WHY[shown.why])}`);
  if (shown.kind === 'old') {
    return box('old', `<div class="wall-outside-head"><h2>Last word</h2><span class="wall-outside-tag">${shown.age}</span></div><b class="wall-outside-big">${shown.temperature ?? ''}</b><p class="wall-outside-word">${shown.word}</p>
      ${note(shown.why === 'offline' ? 'The house is not answering, so the sky follows the clock. Weather and lights come back on their own.' : `No news since ${timeWords(shown.since)}, so the sky follows the clock and shows no rain or snow.`)}`);
  }
  const chips = outsideFacts(news, outside, unit).map(({ id, name, value }) => `<div>${FACT[id]}<dt>${name}</dt><dd>${value}</dd></div>`).join('');
  const now = shown.kind === 'now';
  return box(now ? 'now' : 'forecast', `<div class="wall-outside-head"><h2>${when}</h2>${now && !outside.sample ? '' : `<span class="wall-outside-tag">${now ? 'Sample weather' : 'Forecast'}</span>`}</div>
    <b class="wall-outside-big">${degrees(shown.temp) ?? ''}</b><p class="wall-outside-word">${condWord(shown.cond) ?? ''}</p><p class="wall-outside-span">${span(shown)}</p>
    ${chips ? `<dl class="wall-outside-facts">${chips}</dl>` : ''}${now ? '' : `<button type="button" class="wall-outside-back" data-do="now">${ICON.back}Back to now</button>`}`);
}

const pinWords = (p: OutsidePin): string => `<span>${p.name}</span><b>${p.value}${p.unit ? ` <small>${p.unit}</small>` : ''}</b>`;
function pins(): string {
  const list = read().pins;
  const wires = list.filter((p) => !p.path).map((p) => {
    const down = p.at[1] > p.tag[1];
    const y = down ? p.tag[1] + 72 : p.tag[1];
    return `<path d="M${p.at[0]} ${y}V${p.at[1] + (down ? -7 : 7)}"/><circle cx="${p.at[0]}" cy="${p.at[1]}" r="6"/>`;
  }).join('');
  const flowing = list.filter((p) => p.path && p.tone === 'flow');
  const flow = flowing.map((p) => `<path d="${p.path}"/>`).join('');
  const sparks = calm ? '' : flowing.map((p) => [0, 1, 2].map((i) => `<i class="wall-outside-spark" style="offset-path:path('${p.path}');animation-delay:${-i * 0.8}s"></i>`).join('')).join('');
  const tags = list.map((p) => {
    const at = `style="left:${p.tag[0]}px;top:${p.tag[1]}px"`;
    return p.lamp
      ? `<button type="button" class="wall-outside-pin" data-tone="${p.tone}" data-lamp="${p.lamp}" aria-pressed="${p.tone === 'on'}" ${p.tone === 'unknown' ? 'disabled' : ''} ${at}>${pinWords(p)}</button>`
      : `<div class="wall-outside-pin" data-tone="${p.tone}" ${at}>${pinWords(p)}</div>`;
  }).join('');
  return `<svg class="wall-outside-lines" viewBox="0 0 1920 1080" aria-hidden="true">${wires}${flow}</svg>${sparks}${tags}`;
}

function spots(): string {
  return read().lamps.map(({ id, name, spot: [x, y, w, h], state: lamp }) => {
    const [wide, high] = [Math.max(64, w), Math.max(64, h)];
    return `<button type="button" class="wall-outside-spot" data-lamp="${id}" ${lamp === 'unknown' ? 'disabled' : ''} aria-label="${name}: ${lampWord(lamp)}" style="left:${(x + w / 2 - wide / 2).toFixed(0)}px;top:${(y + h / 2 - high / 2).toFixed(0)}px;width:${wide}px;height:${high}px"></button>`;
  }).join('');
}

type Look = { box: CurveBox; height: number; markY: number; wordY: number; gap: number; prefix: string };
let held: { curve: HoursCurve; look: Look } | null = null;
const WALL_LOOK: Look = { box: { width: 1140, top: 82, bottom: 127, floor: 173, rain: 25, inset: 30, apart: 64 }, height: 214, markY: 6, wordY: 183, gap: 33, prefix: 'wall-outside' };

/** The strip: a slider a finger drags, with everything on it only drawn. */
function strip(look: Look): string {
  const { hours, sun, isNight, unit } = read();
  const curve = hoursCurve(hours, look.box, sun, ZONE);
  if (!curve) return `<p class="${look.prefix}-none">${ICON.clock}<span>No hours to show from this weather source.</span></p>`;
  const { from, to } = curve;
  held = { curve, look };
  const { box } = look;
  const stops = [0, 0.25, 0.5, 0.75, 1].map((o) => `<stop offset="${o}" stop-color="${warmth(curve.high - o * (curve.high - curve.low), unit)}"/>`).join('');
  const sunMark = (type: string, x: number) => `<path data-part="sun" d="M${x - 9} ${box.floor - 3}a9 9 0 0 1 18 0M${x - 5} ${box.floor - (type === 'rise' ? 18 : 22)}l5 ${type === 'rise' ? -5 : 5}l5 ${type === 'rise' ? 5 : -5}"/>`;
  const at = placeOf(curve, state.pick?.kind === 'hour' ? state.pick.at : from);
  return `<div class="${look.prefix}-hours" data-strip role="slider" tabindex="0" aria-label="The next 24 hours" aria-valuemin="0" aria-valuemax="${Math.round((to - from) / 60_000)}" aria-valuenow="0" aria-valuetext="Now" style="width:${box.width}px;height:${look.height}px">
    <svg class="wall-outside-curve" viewBox="0 0 ${box.width} ${look.height}" aria-hidden="true"><defs><linearGradient id="warm" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${box.top}" y2="${box.bottom}">${stops}</linearGradient>
      <linearGradient id="fade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="white"/><stop offset="1" stop-color="black"/></linearGradient><mask id="down"><rect x="0" y="${box.top - 6}" width="${box.width}" height="${box.floor - box.top + 6}" fill="url(#fade)"/></mask></defs>
      ${curve.night.map((n) => `<rect data-part="night" x="${n.x.toFixed(1)}" y="${box.top - look.gap - 2}" width="${n.width.toFixed(1)}" height="${box.floor - box.top + look.gap + 2}" rx="8"/>`).join('')}
      <g mask="url(#down)"><path data-part="area" d="${curve.area}" fill="url(#warm)"/></g>
      ${curve.bars.map((b) => `<rect data-part="rain" x="${b.x.toFixed(1)}" y="${b.y.toFixed(1)}" width="${b.width.toFixed(1)}" height="${b.height.toFixed(1)}" rx="3"/>`).join('')}
      <path data-part="floor" d="M${box.inset} ${box.floor}H${box.width - box.inset}"/><path data-part="line" d="${curve.line}" stroke="url(#warm)"/>
      ${curve.sun.map((s) => sunMark(s.type, Math.round(s.x))).join('')}
      <g data-hand><path data-part="hand"/><circle data-part="knob" cx="${at.x}" cy="${at.y}" r="12"/></g></svg>
    ${curve.ticks.map((t) => `${t.now ? '' : `<i style="left:${t.x.toFixed(0)}px;top:${look.markY}px">${glyph(t.cond, isNight(t.at))}</i>`}<b ${t.now ? 'data-first' : ''} style="left:${t.now ? 14 : t.x.toFixed(0)}px;top:${(t.y - look.gap - (t.now ? 6 : 0)).toFixed(0)}px">${degrees(t.temp)}</b>${t.time ? `<span ${t.now ? 'data-now data-first' : ''} style="left:${t.now ? 14 : t.x.toFixed(0)}px;top:${look.wordY}px">${t.now ? 'Now' : timeWords(t.at)}</span>` : ''}`).join('')}
    ${curve.sun.map((s) => `<span data-sun style="left:${s.x.toFixed(0)}px;top:${look.wordY}px">${timeWords(s.t)}</span>`).join('')}
    ${curve.bars.filter((b) => b.say).map((b) => `<em style="left:${(b.x + b.width / 2).toFixed(0)}px;top:${(b.y - (look.prefix === 'po' ? 15 : 21)).toFixed(0)}px">${b.wet}%</em>`).join('')}</div>`;
}

/** The day on show, for the column that is marked. */
const shownDay = (): string => { const { shown } = read(); return 'day' in shown && shown.day ? shown.day.day : houseDay(new Date(nowAt())); };
function dayColumns(prefix: string): string {
  const { days, hours, unit } = read();
  const highs = days.flatMap((d) => d.high ?? []);
  const lows = days.flatMap((d) => d.low ?? []);
  const [top, low] = [Math.max(...highs), Math.min(...lows)];
  const share = (t: number) => ((top - t) / Math.max(1, top - low)) * 100;
  const on = shownDay();
  return `<ol class="${prefix}-days">${days.map((d, i) => {
    const wet = d.wet !== null && d.wet >= SAY_WET ? d.wet : null;
    const label = [i ? longDay(Date.parse(`${d.day}T17:00:00Z`)) : 'Today', condWord(d.condition), wet === null ? null : `${wet} percent`, d.high === null ? null : `high ${d.high}`, d.low === null ? null : `low ${d.low}`].filter(Boolean).join(', ');
    const bar = d.high === null || d.low === null ? '' : `<i style="top:${share(d.high).toFixed(0)}%;bottom:${(100 - share(d.low)).toFixed(0)}%;background-image:linear-gradient(180deg, ${warmth(d.high, unit)}, ${warmth(d.low, unit)})"></i>`;
    const here = i === 0 && hours.length ? `<s style="top:${Math.min(100, Math.max(0, share(hours[0]!.temp))).toFixed(0)}%"></s>` : '';
    return `<li><button type="button" class="${prefix}-day" data-day="${d.day}" aria-pressed="${d.day === on}" aria-label="${label}"><span>${i ? dayWord(d.day) : 'Today'}</span><q>${glyph(d.condition)}${wet === null ? '' : `<em>${wet}%</em>`}</q><b>${degrees(d.high) ?? ''}</b><u>${bar}${here}</u><small>${degrees(d.low) ?? ''}</small></button></li>`;
  }).join('')}</ol>`;
}

const lampTile = (prefix: string, tag: 'em' | 'small') => ({ id, name, state: lamp }: OutsideLamp): string =>
  `<button type="button" class="${prefix}" data-state="${lamp}" data-lamp="${id}" aria-pressed="${lamp === 'on'}" ${lamp === 'unknown' ? 'disabled' : ''}>${LAMP[lamp]}<span>${name}<${tag}>${lampWord(lamp)}</${tag}></span></button>`;
/** "3 on", or that it cannot be told. */
const lit = (): string => { const { lamps, outside } = read(); return outside.connected ? `${lamps.filter((l) => l.state === 'on').length} on` : 'can’t tell'; };

function foot(resting = false): string {
  const lights = !resting && state.foot === 'lights';
  const swap = resting ? '' : `<button type="button" class="wall-outside-swap" data-do="swap">${lights ? `${ICON.curve}Forecast` : `${ICON.lampOn}Lights <em>${lit()}</em>`}</button>`;
  if (lights) return `${swap}<section class="wall-outside-foot"><div class="wall-outside-lights" role="group" aria-label="Lights">${read().lamps.map(lampTile('wall-outside-light', 'em')).join('')}</div></section>`;
  const { shown, hours, days } = read();
  if (shown.kind === 'none' && !days.length) return swap;
  if (!hours.length && !days.length) return `${swap}<section class="wall-outside-foot"><p class="wall-outside-none">${ICON.clock}<span>No forecast from the last two hours. It is asked for again every few minutes.</span></p></section>`;
  return `${swap}<section class="wall-outside-foot">${strip(WALL_LOOK)}${dayColumns('wall-outside')}</section>`;
}

function outside(): string {
  const t = clock(nowAt());
  return `<div class="wall-outside"${state.pick ? ' data-ahead' : ''}><div class="wall-outside-shade"></div>${spots()}${pins()}
    <header class="wall-outside-bar"><button type="button" data-do="board">${ICON.home}<span>HOME</span></button><h1>THE HOUSE</h1>
      <nav aria-label="THE HOUSE pages"><button type="button" aria-pressed="false" data-do="map"><span>MAP</span></button><button type="button" aria-pressed="true">${ICON.house}<span>OUTSIDE</span></button></nav>
      <p class="wall-outside-when"><span>${longDay(nowAt())}</span><b>${t.time}<small>${t.half}</small></b></p></header>
    <div data-now>${nowColumn()}</div>${foot()}</div>`;
}

function rest(): string {
  const t = clock(nowAt());
  const { shown, pins: list } = read();
  const looks = list.filter((p) => p.tone === 'look').map((p) => `<div class="wall-outside-pin" data-tone="look">${pinWords(p)}</div>`).join('');
  const now = shown.kind === 'now' ? `<div class="wall-rest-now"><b>${degrees(shown.temp) ?? ''}</b><div><p>${condWord(shown.cond) ?? ''}</p><p>${span(shown)}</p></div></div>`
    : shown.kind === 'old' ? `<div class="wall-rest-now" data-kind="old"><b>${shown.temperature ?? ''}</b><div><p>${shown.word}</p><p>${shown.age}</p></div></div>` : '';
  return `<div class="wall-rest" data-do="outside"><div class="wall-outside-shade"></div>
    <div class="wall-rest-clock"><b>${t.time}<small>${t.half}</small></b><p>${longDay(nowAt())}</p></div>${looks ? `<div class="wall-rest-look">${looks}</div>` : ''}
    ${now}${foot(true)}</div>`;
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
    ${row(false, 'Outside as the resting screen', 'The house, a big clock and the forecast, in place of the newspaper.')}
    ${row(true, 'Moving weather', 'Off draws a still picture. The wall also stops by itself when it runs slow.')}
    <div class="wall-settings-toggle" style="cursor:default"><span style="flex:1"><b>Picture quality</b><small>Auto starts low and steps down if the wall falls behind.</small></span><span class="mk-pick"><button class="wall-settings-btn is-go">Auto</button><button class="wall-settings-btn">Low</button><button class="wall-settings-btn">Medium</button></span></div>`;
  return doc.body.innerHTML;
}

// ---------------------------------------------------------------- the phone and the desk

const PHONE_LOOK: Look = { box: { width: 355, top: 66, bottom: 104, floor: 141, rain: 20, inset: 16, apart: 54 }, height: 172, markY: 9, wordY: 150, gap: 26, prefix: 'po' };
const DESK_LOOK: Look = { box: { width: 560, top: 80, bottom: 146, floor: 194, rain: 28, inset: 20, apart: 60 }, height: 232, markY: 14, wordY: 206, gap: 28, prefix: 'po' };

function pocket(desk: boolean): string {
  const { shown, pins: list, days, hours, lamps, unit, when } = read();
  const view = VIEW[desk ? 'desk' : 'phone'];
  const k = Math.max(view.width / view.crop[2], view.height / view.crop[3]);
  const put = ([x, y]: readonly [number, number]) => [(x - view.crop[0]) * k + (view.width - view.crop[2] * k) / 2, (y - view.crop[1]) * k + (view.height - view.crop[3] * k) / 2];
  const words = shown.kind === 'none' ? `<h2>Now</h2><strong>${NOTHING[shown.why]}</strong><small>The sky follows the clock.</small>`
    : shown.kind === 'old' ? `<h2>Last word<em>${shown.age}</em></h2><b>${shown.temperature ?? ''}</b><strong>${shown.word}</strong><small>The sky follows the clock.</small>`
      : `<h2>${when}${shown.kind === 'now' ? '' : '<em>Forecast</em>'}</h2><b>${degrees(shown.temp) ?? ''}</b><strong>${condWord(shown.cond) ?? ''}</strong><small>${span(shown).replaceAll('&ensp;', ' ')}</small>`;
  // Where a label fits on the desk's picture; the phone lists the same things under it.
  const DESK_TAGS: Record<string, [number, number]> = { patio: [208, 252], bedroom: [428, 118], garage: [726, 196], car: [846, 318], power: [300, 478], living: [430, 478], door: [560, 478] };
  const tags = desk ? list.map((p) => { const [x, y] = put(p.at); const t = DESK_TAGS[p.id]!; const under = t[1] > y!; return `<i class="po-wire" style="left:${x!.toFixed(0)}px;top:${(under ? y! : t[1] + 44).toFixed(0)}px;height:${Math.abs(under ? t[1] - y! : y! - t[1] - 44).toFixed(0)}px"></i><${p.lamp ? `button type="button" data-lamp="${p.lamp}"` : 'div'} class="po-pin" data-tone="${p.tone}" style="left:${t[0]}px;top:${t[1]}px">${pinWords(p)}</${p.lamp ? 'button' : 'div'}>`; }).join('') : '';
  const top = Math.max(...days.flatMap((d) => d.high ?? []));
  const low = Math.min(...days.flatMap((d) => d.low ?? []));
  const wide = Math.max(1, top - low);
  const on = shownDay();
  const rows = !days.length ? '' : `<div class="po-card po-week">${days.map((d, i) => `<button type="button" data-day="${d.day}" aria-pressed="${d.day === on}"><span>${i ? dayWord(d.day, desk ? 'short' : 'long') : 'Today'}</span>${glyph(d.condition)}<em>${d.wet !== null && d.wet >= SAY_WET ? `${d.wet}%` : ''}</em><small>${degrees(d.low) ?? ''}</small><u>${d.high === null || d.low === null ? '' : `<i style="left:${(((d.low - low) / wide) * 100).toFixed(0)}%;right:${(((top - d.high) / wide) * 100).toFixed(0)}%;background-image:linear-gradient(90deg, ${warmth(d.low, unit)}, ${warmth(d.high, unit)})"></i>`}</u><b>${degrees(d.high) ?? ''}</b></button>`).join('')}</div>`;
  const things = list.filter((p) => !p.lamp).map((p) => `<div class="po-thing" data-tone="${p.tone}">${pinWords(p)}</div>`).join('');
  const hoursCard = hours.length ? `<div class="po-card po-strip">${strip(desk ? DESK_LOOK : PHONE_LOOK)}</div>` : '';
  const lampsCard = `<div class="po-card"><h2>Lights <small>${lit()}</small></h2><div class="po-lamps">${lamps.map(lampTile('po-lamp', 'small')).join('')}</div></div>`;
  const tabs = '<div class="po-tabs"><button type="button">Map</button><button type="button" aria-pressed="true">Outside</button></div>';
  const ahead = shown.kind === 'hour' || shown.kind === 'day';
  const back = ahead ? `<button type="button" class="po-back" data-do="now">${ICON.back}Back to now</button>` : '';
  const scene = `<div class="po-scene" data-scene style="width:${view.width}px;height:${view.height}px"><div class="po-shade"></div>${tags}<div class="po-now" data-now data-kind="${ahead ? 'forecast' : shown.kind}">${words}</div>${back}</div>`;
  const mark = ahead ? ' data-ahead' : '';
  if (desk) {
    return `<div class="po po-desk"${mark}><aside><p class="po-brow">Hearth</p>${['Today', 'The Calendar', 'The Family Map', 'Music', 'Tasks', 'Groceries', 'The kitchen wall'].map((n) => `<a ${n === 'The Family Map' ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</aside><main>${scene}${tabs}<div class="po-below">${hoursCard}${rows}</div>${lampsCard}</main></div>`;
  }
  return `<div class="po po-phone"${mark}>${scene}<header><h1>Outside</h1>${tabs}</header>${hoursCard}<div class="po-things">${things}</div>${lampsCard}${rows}<nav class="po-nav">${['Today', 'Anki', 'Tasks', 'Letters', 'More'].map((n) => `<span ${n === 'More' ? 'data-on' : ''}>${n}</span>`).join('')}</nav></div>`;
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
  const { shown } = read();
  const wx = wall.querySelector('.wall-wx');
  if (wx) {
    const now = shown.kind === 'now' ? shown : null;
    wx.setAttribute('data-wx', now ? 'current' : 'old');
    wx.innerHTML = now ? `<span class="wall-wx-mark"><img src="${kit.wx[skyMark(now.cond) ?? '']}" alt="" width="64" height="64"></span><b class="wall-wx-temp">${degrees(now.temp)}</b><span class="wall-wx-words"><span>${condWord(now.cond)}</span></span>` : '';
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
  const scrolled = stage.querySelector('.po-phone')?.scrollTop ?? 0;
  stage.style.width = `${w}px`;
  stage.style.height = `${h}px`;
  stage.dataset.screen = state.screen;
  sceneBox.remove();
  held = null;
  if (state.screen === 'phone' || state.screen === 'desk') {
    stage.innerHTML = pocket(state.screen === 'desk');
    stage.querySelector('[data-scene]')!.prepend(sceneBox);
    const phone = stage.querySelector('.po-phone');
    if (phone) phone.scrollTop = scrolled;
  } else if (state.screen === 'board' || state.screen === 'settings') {
    board(stage);
    if (state.screen === 'settings') (stage.firstElementChild as HTMLElement).insertAdjacentHTML('beforeend', settings());
  } else {
    stage.innerHTML = `<div class="app panel wall">${state.screen === 'outside' ? outside() : rest()}</div>`;
    stage.firstElementChild!.prepend(sceneBox);
  }
  fit();
  light(snap);
  hand();
  document.querySelectorAll<HTMLButtonElement>('[data-set]').forEach((b) => {
    const [key, value] = b.dataset.set!.split(':') as [keyof typeof state, string];
    b.setAttribute('aria-pressed', String(key === 'snow' || key === 'open' ? state[key] === (value === '1') : state[key] === value));
  });
}

let scale = 1;
function fit(): void {
  const [w, h] = SIZE[state.screen];
  const room = stage.parentElement!;
  scale = Math.min(room.clientWidth / w, (room.clientHeight || h) / h, state.screen === 'phone' || state.screen === 'desk' ? 1.25 : 4);
  stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
}
addEventListener('resize', fit);

/** The knob, the slider's words and the day it falls in, without drawing the strip again. */
function hand(): void {
  const el = stage.querySelector<HTMLElement>('[data-strip]');
  if (!el || !held) return;
  const at = state.pick?.kind === 'hour' ? state.pick.at : held.curve.from;
  const p = placeOf(held.curve, at);
  el.querySelector('[data-part="hand"]')!.setAttribute('d', at > held.curve.from ? `M${p.x.toFixed(1)} ${held.look.box.top - held.look.gap}V${held.look.box.floor}` : 'M0 0');
  const knob = el.querySelector('[data-part="knob"]')!;
  knob.setAttribute('cx', p.x.toFixed(1));
  knob.setAttribute('cy', p.y.toFixed(1));
  const { shown, when } = read();
  el.setAttribute('aria-valuenow', String(Math.round((at - held.curve.from) / 60_000)));
  el.setAttribute('aria-valuetext', shown.kind === 'hour' || shown.kind === 'day' ? `${when}, ${condWord(shown.cond) ?? ''}, ${degrees(shown.temp) ?? ''}` : 'Now');
}

/** A moment picked with the finger still down: only what the moment changes is drawn again. */
function pickHour(at: number): void {
  const next = held && at > held.curve.from ? { kind: 'hour' as const, at } : null;
  if (JSON.stringify(next) === JSON.stringify(state.pick)) return;
  state.pick = next;
  const box = stage.querySelector<HTMLElement>('[data-now]');
  stage.querySelector('.wall-outside, .po')?.toggleAttribute('data-ahead', state.pick !== null);
  if (state.screen === 'outside' && box) box.innerHTML = nowColumn();
  else if (box) { const fresh = document.createElement('div'); fresh.innerHTML = pocket(state.screen === 'desk'); const part = fresh.querySelector('[data-now]')!; box.innerHTML = part.innerHTML; box.setAttribute('data-kind', part.getAttribute('data-kind')!); stage.querySelector('.po-back')?.remove(); const back = fresh.querySelector('.po-back'); if (back) box.after(back); }
  const on = shownDay();
  stage.querySelectorAll('[data-day]').forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.day === on)));
  hand();
  light();
}

let finger: number | null = null;
const stripX = (el: HTMLElement, clientX: number) => (clientX - el.getBoundingClientRect().left) / scale;
document.addEventListener('pointerdown', (event) => {
  const el = (event.target as Element).closest<HTMLElement>('[data-strip]');
  if (!el || !held || state.screen === 'rest') return;
  finger = event.pointerId;
  el.setPointerCapture(event.pointerId);
  pickHour(momentAt(held.curve, stripX(el, event.clientX)));
});
document.addEventListener('pointermove', (event) => {
  const el = stage.querySelector<HTMLElement>('[data-strip]');
  if (finger === event.pointerId && el && held) pickHour(momentAt(held.curve, stripX(el, event.clientX)));
});
for (const end of ['pointerup', 'pointercancel']) document.addEventListener(end, () => { finger = null; });
document.addEventListener('keydown', (event) => {
  if (!(event.target as Element).matches('[data-strip]') || !held) return;
  const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
  if (!by && event.key !== 'Home' && event.key !== 'End') return;
  event.preventDefault();
  const at = state.pick?.kind === 'hour' ? state.pick.at : held.curve.from;
  pickHour(event.key === 'Home' ? held.curve.from : event.key === 'End' ? held.curve.to : Math.min(held.curve.to, Math.max(held.curve.from, by! > 0 ? Math.floor(at / HOUR + 1) * HOUR : Math.ceil(at / HOUR - 1) * HOUR)));
});

document.addEventListener('click', (event) => {
  const el = (event.target as Element).closest<HTMLElement>('[data-set],[data-day],[data-lamp],[data-toggle],[data-do]');
  if (!el || (event.target as Element).closest('[data-strip]') && state.screen !== 'rest') return;
  if (el.dataset.set) {
    const [key, value] = el.dataset.set.split(':') as [string, string];
    if (key === 'snow' || key === 'open') state[key] = value === '1'; else (state as Record<string, unknown>)[key] = value;
    if (key === 'sky') state.snow = !GREEN.has(value);
    if (key !== 'theme' && key !== 'snow' && key !== 'open') state.pick = null;
  } else if (el.dataset.day && state.screen !== 'rest') state.pick = el.dataset.day === houseDay(new Date(nowAt())) ? null : { kind: 'day', day: el.dataset.day };
  else if (el.dataset.lamp) state.lamps[el.dataset.lamp] = !state.lamps[el.dataset.lamp];
  else if (el.dataset.toggle !== undefined) { el.setAttribute('aria-pressed', String(el.getAttribute('aria-pressed') !== 'true')); return; }
  else if (el.dataset.do === 'now') state.pick = null;
  else if (el.dataset.do === 'swap') state.foot = state.foot === 'hours' ? 'lights' : 'hours';
  else if (el.dataset.do === 'board' || el.dataset.do === 'outside' || state.screen === 'rest') { state.screen = el.dataset.do === 'board' ? 'board' : 'outside'; state.pick = null; }
  else return;
  draw();
});

draw(true);
(window as unknown as { mock: unknown }).mock = { state, draw, sky, house };
