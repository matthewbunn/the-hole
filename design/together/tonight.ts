import { h, button, input, card, row, stack, type Props } from './ui.ts';

type View = ReturnType<typeof import('../../server/modules/map/together/tonight').read>;
type Movie = View['picks'][number];

const label = (text: string) => h('p', 'tg-muted', text);
const title = (text: string) => h('h2', '', text);
const facts = (film: Movie) => [
  film.year, film.minutes && film.minutes + ' min',
  film.progress != null && film.progress + '% watched', film.local && 'Shared suggestion',
].filter(Boolean).join(' · ');

function cover(film: Movie) {
  const frame = h('div', 'tg-film-cover', h('span', '', '✦'), h('b', '', Array.from(film.title)[0]), h('span', '', '✦'));
  frame.setAttribute('aria-hidden', 'true');
  if (film.poster) {
    const image = h('img', '');
    image.alt = '';
    image.draggable = false;
    image.src = '/api/m/map/together/tonight/poster/' + encodeURIComponent(film.id);
    image.onerror = () => image.remove();
    frame.append(image);
  }
  return frame;
}

/** Keep a vertical page scroll available. A short or cancelled drag never votes. */
function swipe(target: HTMLElement, vote: (answer: 'pass' | 'yes') => unknown) {
  let start: PointerEvent | undefined;
  target.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    target.setPointerCapture(e.pointerId);
    start = e;
  };
  target.onpointermove = e => {
    if (start?.pointerId !== e.pointerId) return;
    const x = Math.max(-70, Math.min(70, e.clientX - start.clientX));
    target.style.transform = 'translateX(' + x / 4 + 'px) rotate(' + x / 30 + 'deg)';
  };
  target.onlostpointercapture = () => { start = undefined; target.style.transform = ''; };
  target.onpointerup = e => {
    if (start?.pointerId !== e.pointerId) return;
    const dx = e.clientX - start.clientX;
    if (Math.abs(dx) >= 55 && Math.abs(dx) > Math.abs(e.clientY - start.clientY)) vote(dx > 0 ? 'yes' : 'pass');
  };
}

export default function render({ data, wall, act }: Props<View>): HTMLElement {
  const status = {
    online: 'Jellyfin connected', off: 'Add titles here or connect a shared Jellyfin profile.',
    loading: 'Checking Jellyfin…', offline: 'Jellyfin is offline.', stale: 'Jellyfin is offline. Showing saved results.',
  }[data.jellyfin];
  const vote = (film: Movie, choice: 'yes' | 'pass' | 'undo') => act('vote', { id: film.id, choice });

  function controls(film: Movie) {
    const link = h('a', 'tg-film-link', 'Open Jellyfin');
    if (film.link) {
      link.href = film.link;
      link.target = '_blank';
      link.rel = 'noreferrer';
    }
    return row(film.play && button('Play on TV', () => act('play', { id: film.id }), true), film.link && link);
  }
  function entry(name: string, detail: string) {
    return h('div', 'tg-film-line', h('h3', '', name), detail && label(detail));
  }
  const latest = card(title('New tonight'));
  if (!data.latest.length) latest.append(label('No new releases from Sonarr or Radarr.'));
  for (const item of data.latest) {
    const airing = item.at ? new Date(item.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'Expected';
    latest.append(entry(item.title, [item.sub || 'Movie', item.ready ? 'Ready' : airing].join(' · ')));
  }

  function shelf(name: string, films: Movie[], empty: string) {
    const panel = card(title(name));
    if (!films.length) panel.append(label(empty));
    for (const film of films.slice(0, wall ? 4 : films.length)) {
      const line = entry(film.title, facts(film));
      if (!wall && (film.play || film.link)) line.append(controls(film));
      panel.append(line);
    }
    if (wall && films.length > 4) panel.append(label('Plus ' + (films.length - 4) + ' more on your phones'));
    return panel;
  }
  const matches = shelf('Our matches', data.matches, 'When you both say yes on your phones, your pick appears here.');
  const resume = shelf('Keep watching', data.resume, 'No movies in progress.');
  if (wall) {
    if (data.jellyfin !== 'online') resume.append(label(data.jellyfin === 'off' ? 'Jellyfin is not connected.' : status));
    return h('div', 'tg-film tg-film-wall', matches, resume, latest);
  }

  const deck = data.picks.filter(film => !film.mine);
  const current = deck[0];
  const choice = card(title('Pick a movie'));
  if (data.launch) {
    const result = h('strong', '', data.launch);
    result.setAttribute('role', 'status');
    choice.append(result);
  }
  if (current) {
    const slide = h('div', 'tg-film-slide', cover(current),
      h('div', '', h('h3', '', current.title), label(facts(current)),
        current.summary && h('p', '', current.summary)));
    swipe(slide, answer => vote(current, answer));
    const buttons = row(button('← Pass', () => vote(current, 'pass')),
      button('Yes ♥ →', () => vote(current, 'yes'), true));
    buttons.classList.add('tg-film-vote');
    choice.append(slide, label('Swipe or tap. Only matches are shared.'),
      ...(data.autoPlay && current.play ? [h('strong', '', 'A match starts playback on your TV.')] : []), buttons);
  } else {
    choice.append(label(data.picks.length || data.matches.length
      ? 'You’ve reached the end. Review your choices or suggest another film.'
      : 'Add a movie and vote separately on your phones. Two yeses make a match.'));
  }
  const field = input('Movie title');
  field.required = true;
  field.maxLength = 180;
  const submit = button('Add', () => {});
  submit.type = 'submit';
  const form = h('form', 'tg-row tg-film-add', field, submit);
  form.onsubmit = event => { event.preventDefault(); void act('add', { title: field.value }); };
  choice.append(h('strong', '', 'Suggest a movie'), form, label(status));

  const library = h('details', 'tg-card tg-film-list', h('summary', '', 'Review suggestions and votes'));
  for (const film of [...data.matches, ...data.picks]) {
    const line = entry(film.title, [facts(film), film.match ? 'Matched' : film.mine === 'yes' ? 'Your yes' :
      film.mine === 'pass' ? 'Passed' : 'Undecided'].filter(Boolean).join(' · '));
    const actions = film.mine ? row(button('Undo vote', () => vote(film, 'undo')))
      : row(button('Pass', () => vote(film, 'pass')),
        button(data.autoPlay && film.play ? 'Yes · TV on match' : 'Yes', () => vote(film, 'yes')));
    if (film.local) {
      const remove = button('Remove', () => {
        const original = Array.from(actions.childNodes);
        actions.replaceChildren(h('span', '', 'Remove for both of you?'),
          button('Remove', () => act('remove', { id: film.id }), true),
          button('Cancel', () => actions.replaceChildren(...original)));
      });
      actions.append(remove);
    }
    line.append(actions);
    library.append(line);
  }
  const left = stack(choice);
  if (data.picks.length || data.matches.length) left.append(library);
  return h('div', 'tg-grid tg-film', left, stack(matches, resume, latest));
}
