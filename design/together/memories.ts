import { h, button, input, card, row, stack, type Props } from './ui.ts';

type View = Awaited<ReturnType<typeof import('../../server/modules/map/together/memories').read>>;
type Page = Props<View>;
type Entry = View['entries'][number];
type Album = Entry['photos'];
type Search = { status: string; items: { id: string; kind: string; thumb: string; place: string | null; year: number }[] };

const heading = (text: string) => h('h2', 'tg-mem-title', text);
const note = (text: string) => h('p', 'tg-muted', text);
const label = (text: string, control: HTMLElement) => h('label', 'tg-mem-field', text, control);
const panel = (title: string, ...body: HTMLElement[]) => h('details', 'tg-mem-panel', h('summary', '', title), stack(...body));
const date = (day: string) => new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', {
  month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});
function countdown(days: number) {
  if (!days) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return days > 0 ? `In ${days} days` : `${-days} days ago`;
}

function form(text: string, submit: () => unknown, ...fields: HTMLElement[]) {
  const send = button(text, () => {}, true);
  send.type = 'submit';
  const el = h('form', 'tg-stack', ...fields, send);
  el.onsubmit = event => { event.preventDefault(); submit(); };
  return el;
}

function confirmButton(title: string, run: () => unknown) {
  const box = row();
  const reset = () => box.replaceChildren(button(title, () =>
    box.replaceChildren(h('span', '', title + '?'), button('Yes, remove', run), button('Cancel', reset))));
  reset();
  return box;
}

function reel(page: Page, photos: Album, title: string, id?: string) {
  const frame = h('div', 'tg-mem-frame');
  if (!photos.length) {
    return h('div', 'tg-mem-empty', h('span', '', '✧  ♡  ✧'), !page.data.photosEnabled ? 'Photos are private' : 'A place for your photos');
  }
  let index = 0;
  const controls = row();
  const show = (step: number) => {
    index = (index + step + photos.length) % photos.length;
    const current = photos[index]!;
    const still = h('img', '');
    still.src = current.src;
    still.alt = title + ', photo ' + (index + 1);
    still.onerror = () => still.replaceWith(note('Photo unavailable'));
    frame.replaceChildren(still);
    controls.replaceChildren();
    if (photos.length > 1) {
      controls.append(button('Previous', () => show(-1)), h('span', '', `${index + 1} / ${photos.length}`), button('Next', () => show(1)));
    }
    if (current.motion) {
      const clip = h('video', '');
      clip.src = current.motion;
      clip.playsInline = clip.muted = clip.loop = true;
      clip.setAttribute('aria-label', title + ' Live Photo');
      const play = button('Play', () => clip.paused ? clip.play().catch(() => clip.remove()) : clip.pause());
      clip.onplay = () => { play.textContent = 'Pause'; };
      clip.onpause = () => { play.textContent = 'Play'; };
      clip.onerror = () => { clip.remove(); play.remove(); };
      clip.autoplay = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      frame.append(clip);
      controls.append(play);
    }
    if (id && !page.wall) controls.append(button('Unpin', () => page.act('unpin', { id, photo: current.id })));
  };
  show(0);
  return stack(frame, controls);
}

function picker(page: Page, id: string) {
  if (!page.data.connected) return note('Connect Immich in Pensieve to pin photos here.');
  const term = input('Try a place or a person');
  term.required = true;
  term.maxLength = 200;
  const results = h('div', 'tg-mem-picks');
  results.setAttribute('aria-live', 'polite');
  let generation = 0;
  const search = async () => {
    const request = ++generation;
    results.replaceChildren(note('Searching…'));
    try {
      const response = await page.get<Search>('/api/m/pensieve/search?q=' + encodeURIComponent(term.value.trim()));
      if (page.signal.aborted || generation !== request) return;
      results.replaceChildren();
      for (const item of response.items.filter(item => item.kind === 'image')) {
        const picture = h('img', '');
        picture.alt = [item.place, item.year].filter(Boolean).join(' · ');
        picture.src = item.thumb;
        picture.loading = 'lazy';
        const pin = button('Pin', () => page.act('pin', { id, photo: item.id }));
        pin.prepend(picture);
        results.append(pin);
      }
      if (!results.childElementCount) results.append(note(response.status === 'ok' ? 'No matches. Try another search.' : 'Immich is offline.'));
    } catch {
      if (!page.signal.aborted && generation === request) results.replaceChildren(note('Search unavailable. Please try again.'));
    }
  };
  return panel('Pin a photo', form('Search', search, label('Find in Immich', term)), results);
}

function entryForm(page: Page, entry?: Entry) {
  const kind = h('select', '');
  for (const [value, title] of [['trip', 'Trip'], ['milestone', 'Milestone']]) {
    const option = h('option', '', title);
    option.value = value;
    kind.append(option);
  }
  const name = input('Trip or milestone', entry?.title);
  name.maxLength = 60;
  const day = input('Date', entry?.day ?? page.data.today, 'date');
  name.required = day.required = true;
  const save = form(entry ? 'Save changes' : 'Add to scrapbook', () => page.act('entry', {
    ...(entry ? { id: entry.id } : {}), kind: entry?.kind ?? kind.value, title: name.value, day: day.value,
  }), ...(!entry ? [label('Type', kind)] : []), label('Name', name), label('Date', day));
  return entry
    ? panel('Edit this page', save, confirmButton('Remove this page and its lists', () => page.act('remove', { id: entry.id })))
    : panel('Add a trip or milestone', save);
}

function packing(page: Page, entry: Entry) {
  const { id } = entry;
  const count = heading(`Packed · ${entry.packed} of ${entry.total}`);
  const progress = h('progress', '');
  progress.max = Math.max(1, entry.total);
  progress.value = entry.packed;
  progress.setAttribute('aria-label', 'Packed items');
  if (page.wall) return stack(count, progress);
  const items = entry.items.map(item => {
    const name = page.people.find(person => person.username === item.packedBy)?.name;
    const toggle = button((item.packedBy ? '✓ ' : '○ ') + item.label + (name ? ' · ' + name : ''),
      () => page.act('pack', { id, item: item.id, packed: !item.packedBy }));
    toggle.setAttribute('aria-pressed', String(!!item.packedBy));
    const remove = button('×', () => page.act('drop', { id, item: item.id }));
    remove.setAttribute('aria-label', 'Remove ' + item.label);
    return h('div', 'tg-mem-item', toggle, remove);
  });
  const add = input('Add a packing item');
  add.required = true;
  add.maxLength = 60;
  return stack(count, progress, ...items, form('Add item', () => page.act('item', { id, label: add.value }), add));
}

function personal(page: Page) {
  const { birthday, since, today } = page.data;
  const day = input('Together since', since ?? '', 'date');
  day.max = today;
  day.required = true;
  const setting = card(panel('Relationship counter',
    form('Save date', () => page.act('since', { day: day.value }), label('Together since', day)),
    ...(since ? [button('Clear date', () => page.act('since', { day: null }))] : [])));
  if (!birthday) return h('div', 'tg-grid', setting, card(note('Add a birthday to your partner’s family profile to write a card.')));
  const message = input('Birthday message', birthday.message);
  message.maxLength = 160;
  message.required = true;
  const draft = panel(`Birthday card for ${birthday.name}`,
    note(`Appears each birthday, starting ${date(birthday.next)}. The enabled wall will show your message, too.`),
    form('Save message', () => page.act('birthday', { message: message.value }), label('Your message', message)));
  if (birthday.message) draft.append(reel(page, birthday.photos, birthday.name, 'birthday'), picker(page, 'birthday'),
    confirmButton('Clear the card', () => page.act('birthday', { message: null })));
  return h('div', 'tg-grid', setting, card(draft));
}

let selected = '';
export default function render(page: Page): HTMLElement {
  const { data, wall } = page;
  const shell = h('section', 'tg-stack tg-mem' + (wall ? ' tg-mem-wall' : ''));
  const entries = data.entries;
  const chooser = h('select', '');
  for (const entry of entries) {
    const option = h('option', '', entry.title + ' · ' + entry.day.slice(0, 4));
    option.value = entry.id;
    chooser.append(option);
  }
  chooser.value = entries.find(e => e.id === selected)?.id ?? entries[0]?.id ?? '';
  const preview = card();
  const info = card();
  const show = () => {
    selected = chooser.value;
    const entry = entries.find(e => e.id === selected);
    const couple = stack(
      h('p', 'tg-mem-counter', data.days === null ? 'Our story' : `${data.days.toLocaleString('en-US')} days together`),
      data.anniversary && note('Anniversary · ' + date(data.anniversary)));
    const party = data.celebration;
    const celebration = party && h('div', 'tg-mem-party', heading('✦ ' + party.title + ' ✦'), h('p', '', party.message));
    if (celebration && data.birthdayPhotos.length && !wall) celebration.append(reel(page, data.birthdayPhotos, party!.title));
    const photos = wall && data.birthdayPhotos.length ? data.birthdayPhotos : entry?.photos ?? [];
    preview.replaceChildren(
      row(h('strong', 'tg-mem-date', entry ? countdown(entry.days) : 'Your scrapbook'), entry && note(date(entry.day))),
      heading(entry?.title ?? 'Every story starts somewhere'),
      reel(page, photos, entry?.title ?? 'Our memories', entry?.id));
    if (entry && !wall) preview.append(picker(page, entry.id), entryForm(page, entry));
    info.replaceChildren(couple);
    if (celebration) info.append(celebration);
    if (entry) {
      info.append(label('Scrapbook page', chooser));
      if (entry.kind === 'trip') info.append(packing(page, entry));
    }
    if (!wall) {
      const create = entryForm(page);
      create.open = !entry;
      info.append(create);
    } else if (!entry) info.append(note('Open Our memories on your phone to save a trip or milestone.'));
  };
  chooser.onchange = show;
  show();
  shell.append(h('div', 'tg-grid', preview, info));
  if (!wall) shell.append(personal(page));
  return shell;
}
