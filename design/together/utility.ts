import { MAP_PLAN } from '../../server/modules/map/plan.ts';
import { button, card, h, row, stack, type Props } from './ui.ts';

type View = Awaited<ReturnType<typeof import('../../server/modules/map/together/utility').read>>;
type Room = View['rooms'][number];

export function pages(lines: HTMLElement[], count: number, title: string) {
  const list = h('div', 'tg-meter-list');
  if (!count || lines.length <= count) {
    list.append(...lines);
    return list;
  }
  const max = Math.ceil(lines.length / count);
  let index = 0;
  const label = h('span', 'tg-muted');
  label.setAttribute('aria-live', 'polite');
  function show(i: number) {
    index = (i + max) % max;
    list.replaceChildren(...lines.slice(index * count, (index + 1) * count));
    label.textContent = (index + 1) + ' of ' + max;
  }
  const prev = button('Previous', () => show(index - 1));
  const next = button('Next', () => show(index + 1));
  prev.setAttribute('aria-label', 'Previous ' + title);
  next.setAttribute('aria-label', 'Next ' + title);
  show(0);
  return stack(list, row(prev, label, next));
}

export function shape(tag: string, attrs: Record<string, string | number>) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  return el;
}

/** A little rack, its six indicator lamps driven by the same rows as the list. */
function cabinet(data: View) {
  const art = shape('svg', { viewBox: '0 0 420 112', class: 'tg-meter-art', 'aria-hidden': 'true' });
  art.append(shape('path', {
    d: 'M20 97H400M27 102H72M307 103H383M73 91V77H86V62H107M59 88H35V53H46V36H58' +
      'M27 36Q43 15 59 36M19 29Q43 -1 67 29M35 43Q43 33 51 43M98 91V14H230V91' +
      'M106 91V21H222V91M230 26H247V48H258M230 76H254V65H262M352 90V65H386V91Z' +
      'M368 64Q343 52 350 31Q370 36 368 64M369 64Q378 29 398 38Q394 58 369 64Z' +
      'M369 64Q359 26 379 15Q389 24 369 64',
  }));
  for (let i = 0; i < 6; i++) {
    const x = 111 + (i % 2) * 55;
    const y = 26 + Math.floor(i / 2) * 22;
    art.append(
      shape('rect', { x, y, rx: 2, width: 51, height: 17, fill: 'var(--surface-2)' }),
      shape('circle', { cx: x + 9, cy: y + 8.5, r: 4, class: 'tg-meter-' + (data.monitors[i]?.health ?? 'unknown'), fill: 'currentColor' }),
      shape('path', { d: 'M' + (x + 21) + ' ' + (y + 6) + 'h23m-23 5h23' }),
    );
  }
  art.append(
    shape('circle', { cx: 292, cy: 54, r: 34, fill: 'var(--surface-2)' }),
    shape('path', { d: 'M265 54A27 27 0 0 1 319 54M267 50H272M292 28V34M317 50H312M292 54L306 40M281 69H303M292 88V96' }),
    shape('circle', { cx: 292, cy: 54, r: 4, fill: 'var(--accent)' }),
  );
  return art;
}

function floorPlan(data: View, selected: Room) {
  const { width, height } = MAP_PLAN.canvas;
  const map = shape('svg', { viewBox: '0 0 ' + width + ' ' + height, class: 'tg-meter-plan', 'aria-hidden': 'true' });
  for (const room of Object.values(MAP_PLAN.rooms)) {
    if (room.floor !== selected.floor) continue;
    map.append(shape('polygon', {
      points: room.polygon.map(p => p.x + ',' + p.y).join(' '),
      fill: 'var(--surface-2)', stroke: 'var(--ink-2)', 'stroke-width': 6,
    }));
  }
  for (const room of data.rooms.filter(r => r.floor === selected.floor)) {
    const x = width * room.x / 100;
    const y = height * room.y / 100;
    const large = room === selected;
    map.append(shape('circle', { cx: x, cy: y, r: large ? 65 : 25,
      fill: large ? 'var(--accent)' : 'var(--gold-ink)' }));
    if (large) map.append(shape('path', {
      d: 'M6 -43L-28 8H-3L-10 43L29 -9H5Z', transform: 'translate(' + x + ' ' + y + ')', fill: 'var(--surface)',
    }));
  }
  return map;
}

const watts = (value: number | null) => value === null ? 'No reading' : value + ' W';

function energy(data: View, wall: boolean) {
  const source = h('div', 'tg-meter-focus');
  const devices = h('div', '');
  const prev = button('‹', () => show(index - 1));
  const next = button('›', () => show(index + 1));
  prev.setAttribute('aria-label', 'Previous room');
  next.setAttribute('aria-label', 'Next room');
  const heading = h('b', 'tg-meter-title');
  heading.setAttribute('aria-live', 'polite');
  const rooms = data.rooms;
  let index = 0;
  function show(i: number) {
    index = (i + rooms.length) % rooms.length;
    const room = rooms[index];
    heading.textContent = room.label + ' · ' + watts(room.watts);
    const lines = room.devices.map(device => h('div', 'tg-meter-line',
      h('span', '', device.label, device.overStandby && h('b', 'tg-meter-attention', ' · Above standby')),
      h('b', '', watts(device.watts))));
    devices.replaceChildren(pages(lines, wall ? 3 : 0, 'meters'));
    source.replaceChildren(floorPlan(data, room), devices);
  }
  show(0);
  return stack(
    h('div', 'tg-meter-picker', rooms.length > 1 && prev, heading, rooms.length > 1 && next),
    source,
  );
}

export default function render({ data, wall }: Props<View>): HTMLElement {
  const monitors = data.monitors.map(item => {
    const line = h('div', 'tg-meter-line',
      h('span', '', h('b', '', item.label), ' · ', h('span', 'tg-muted', item.kind)),
      h('b', 'tg-meter-' + item.health, item.health === 'attention' ? '! ' : item.health === 'ok' ? '✓ ' : '? ', item.value));
    if (item.percent !== undefined) {
      const used = h('span', 'tg-meter-used');
      used.style.width = item.percent + '%';
      line.append(h('span', 'tg-meter-track', used));
    }
    return line;
  });
  const cost = data.dailyCost === null ? null :
    new Intl.NumberFormat('en-US', { style: 'currency', currency: data.currency }).format(data.dailyCost);
  return h('div', 'tg-grid tg-meter',
    card(
      h('h2', '', data.location?.label ?? 'House systems'),
      cabinet(data),
      h('p', 'tg-muted', !data.connected ? 'Home Assistant offline' : 'Home Assistant connected',
        data.attention > 0 && ' · ' + data.attention + ' need attention',
        data.unknown > 0 && ' · ' + data.unknown + ' unknown'),
      monitors.length ? pages(monitors, wall ? 6 : 0, 'monitors')
        : h('p', '', 'Add monitors in your private utility settings to see storage, backups, containers and connectivity.'),
    ),
    card(
      h('h2', '', 'Energy ghost hunt'),
      h('div', 'tg-meter-total', h('strong', '', watts(data.watts)),
        cost && h('span', '', cost + ' in 24 hours at this rate')),
      data.missingMeters > 0 && h('p', 'tg-meter-attention', 'Missing meters excluded · ', data.missingMeters),
      data.rooms.length ? energy(data, wall)
        : h('p', '', 'Connect power meters by room and set standby limits to spot appliances drawing more than expected.'),
      data.rooms.length > 0 && h('p', 'tg-muted', 'Above standby · ', data.ghosts,
        data.ghosts > 0 && ' · Check again when appliances are idle.'),
    ),
  );
}
