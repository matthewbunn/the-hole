import { button, card, h, row, stack, type Props } from './ui.ts';

type View = Awaited<ReturnType<typeof import('../../server/modules/map/together/home').read>>;
type Person = View['people'][number];
type Resident = Person | NonNullable<View['dog']>;

function whereabouts(person: Resident) {
  if (person.room) return person.room.label;
  if ('status' in person) {
    if (person.status === 'returning') return person.etaMinutes === null
      ? 'On the way home' : `Home in ${person.etaMinutes} min`;
    if (person.status === 'away') return 'Away';
    if (person.status === 'home') return 'At home';
  }
  return 'No reading';
}

function sky(weather: NonNullable<View['weather']>) {
  const { condition, temperature, unit } = weather;
  const word = condition.replaceAll('-', ' ');
  const symbol = /snow/.test(word) ? '❄' : /lightning/.test(word) ? 'ϟ'
    : /rain|pour/.test(word) ? '☂' : /sun/.test(word) ? '☀' : /night/.test(word) ? '☾' : '☁';
  const label = word.charAt(0).toUpperCase() + word.slice(1);
  const band = h('div', 'tg-home-sky', h('span', '', symbol), label,
    temperature !== null && h('strong', '', Math.round(temperature), unit ?? '°'));
  if (/rain|pour|snow/.test(word)) band.classList.add(/snow/.test(word) ? 'flakes' : 'drops');
  return band;
}

function recent(changes: NonNullable<View['changes']>) {
  const list = h('ol', 'tg-home-history');
  const time = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  let count = 0;
  const more = button('Show earlier changes', () => {
    for (const { at, label, from, to } of changes.slice(count, count + 10)) {
      const stamp = h('time', 'tg-muted', time.format(at));
      stamp.dateTime = new Date(at).toISOString();
      list.append(h('li', '', stamp, h('span', '', h('strong', '', label), ' · ', from, ' → ', to)));
      count++;
    }
    if (count >= changes.length) more.remove();
  });
  const panel = card(h('h3', '', 'The last 24 hours'),
    changes.length ? list : h('p', 'tg-muted', 'Room and device changes will appear here.'), more);
  more.click();
  return panel;
}

export default function render({ data, wall, act }: Props<View>): HTMLElement {
  const residents: Resident[] = [...data.people];
  if (data.dog) residents.push(data.dog);
  const plan = h('div', 'tg-home-plan');
  const label = h('p', 'tg-home-caption');
  label.setAttribute('aria-live', 'polite');
  const floors = [button('Downstairs', () => draw(1)), button('Upstairs', () => draw(2))];
  const floorMenu = row(...floors);
  floorMenu.classList.add('tg-home-floors');

  function draw(floor: number, selected?: Resident) {
    const rooms = new Map<string, HTMLElement>();
    const art = h('img', '');
    art.src = floor === 1 ? '/map/plan/f1.svg' : '/map/plan/f2.svg';
    art.alt = floor === 1 ? 'Ground floor plan' : 'Upper floor plan';
    plan.replaceChildren(art);
    for (const person of residents) {
      const room = person.room;
      if (room?.floor !== floor) continue;
      let pin = rooms.get(room.id);
      if (!pin) {
        pin = h('div', 'tg-home-pin');
        pin.style.left = room.cx + '%';
        pin.style.top = room.cy + '%';
        rooms.set(room.id, pin);
        plan.append(pin);
      }
      const badge = h('span', 'tg-home-badge', person.glyph);
      badge.title = person.name + ' · ' + room.label;
      if (person === selected) badge.classList.add('found');
      pin.append(badge);
    }
    floors.forEach((tab, i) => {
      tab.setAttribute('aria-pressed', String(i + 1 === floor));
      tab.classList.toggle('tg-primary', i + 1 === floor);
    });
    label.textContent = selected ? selected.name + ' · ' + whereabouts(selected)
      : !data.configured ? 'Room sensors are optional'
      : !data.connected ? 'Waiting for Home Assistant'
      : rooms.size ? 'Choose a name to locate them' : 'No room readings on this floor';
  }
  draw(residents.find(p => p.room)?.room?.floor ?? 1);

  const locations = card(h('h2', '', data.greeting ? `Hello, ${data.greeting}` : 'At a glance'));
  for (const person of residents) {
    const badge = h('span', 'tg-home-badge', person.glyph);
    const info = h('span', 'tg-home-info', h('strong', '', person.name), h('span', 'tg-muted', whereabouts(person)));
    const line = person.room ? button('', () => {
      if (person.room) draw(person.room.floor, person);
      if (!wall && plan.getBoundingClientRect().bottom < 0) plan.scrollIntoView({ block: 'center' });
    }) : h('div', '');
    line.classList.add('tg-home-place');
    line.append(badge, info);
    if (person.room) line.append(h('span', 'tg-home-find', 'Find'));
    locations.append(line);
  }
  const detail = stack(data.weather && sky(data.weather), locations);
  if (!data.configured || !data.connected) {
    detail.append(card(h('h3', '', data.configured ? 'Connection paused' : 'Your house, room by room'),
      h('p', '', data.configured ? 'Locations will return when the house reconnects.'
        : 'Connect Bluetooth room sensors and home trackers in your local Together settings.')));
  }
  if (!wall && data.welcome !== null) {
    const toggle = button(data.welcome ? 'Turn off' : 'Turn on', () => act('welcome', { enabled: !data.welcome }));
    toggle.setAttribute('aria-pressed', String(data.welcome));
    detail.append(card(h('h3', '', 'Welcome light'), h('p', '', data.welcome
      ? 'The light will come on when you arrive.' : 'Light the way when you get home.'), toggle));
  }
  const map = card(floorMenu, plan, label);
  map.classList.add('tg-home-map');
  const grid = h('div', 'tg-grid tg-home', map, detail);
  return stack(grid, !wall && data.changes && recent(data.changes));
}
