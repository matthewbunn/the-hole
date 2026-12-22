import { h, button, input, card, row, stack, type Props } from './ui.ts';

type View = Awaited<ReturnType<typeof import('../../server/modules/map/together/dates').read>>;
type Idea = View['suggestions'][number];
type Plan = View['plans'][number];

const categories = { restaurant: 'Restaurant', activity: 'Activity', home: 'At home', movie: 'Movie' };

function categoryFilter(any = false) {
  const choice = h('select', 'tg-date-select');
  if (any) choice.add(new Option('Any kind of date', ''));
  for (const [key, label] of Object.entries(categories)) choice.add(new Option(label, key));
  return choice;
}

function dayLabel(day: string) {
  return new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
  });
}

function dateStamp(day: string, time: string) {
  return h('div', 'tg-date-stamp', h('strong', '', dayLabel(day)), h('span', '', time));
}

function field(label: string, element: HTMLElement) {
  return h('label', 'tg-date-field', label, element);
}

function numberField(label: string, value: number, min = 0, max = 100000) {
  const el = input(label, String(value), 'number');
  el.min = String(min);
  el.max = String(max);
  el.required = true;
  return el;
}

function favoriteEditor({ data, act }: Props<View>) {
  const title = input('Name your favorite');
  title.maxLength = 100;
  title.required = true;
  const kind = categoryFilter();
  const cost = numberField('Cost for two', 0);
  const length = numberField('Minutes', 90, 15, 240);
  const outdoors = input('Outdoors', '', 'checkbox');
  return card(
    h('h2', '', 'Our favorites'),
    ...data.favorites.map(f => h('div', 'tg-date-entry',
      h('h3', '', f.title),
      h('p', 'tg-muted', categories[f.kind], ' · $', f.cost, ' · ', f.minutes, ' min', f.outdoors ? ' · Outdoors' : ''),
      row(button('Remove favorite', () => act('remove', { id: f.id }))),
    )),
    !data.favorites.length && h('p', 'tg-muted', 'Give our favorite restaurant, film or walk a place in the rotation.'),
    h('details', 'tg-date-editor', h('summary', '', 'Add a favorite'), stack(
      field('Name', title), field('Kind of date', kind),
      row(field('Cost for two ($)', cost), field('Minutes', length)),
      h('label', 'tg-date-check', outdoors, ' Outdoors'),
      button('Save favorite', () => {
        if (!title.reportValidity() || !cost.reportValidity() || !length.reportValidity()) return;
        return act('favorite', { title: title.value, kind: kind.value, cost: cost.valueAsNumber,
          minutes: length.valueAsNumber, outdoors: outdoors.checked });
      }, true),
    )),
  );
}

function download(plan: Plan) {
  const link = h('a', '');
  link.href = URL.createObjectURL(new Blob([plan.ical], { type: 'text/calendar;charset=utf-8' }));
  link.download = 'date-' + plan.day + '.ics';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}

function schedule({ data, wall, act }: Props<View>) {
  const plans = wall ? (data.next ? [data.next] : []) : data.plans;
  return card(
    h('h2', '', 'In our date book'),
    !plans.length && h('p', 'tg-muted', wall ? 'Plan an evening together from either phone.' : 'Pick an idea to save it for both of us.'),
    ...plans.map((plan, i) => h('div', 'tg-date-entry',
      dateStamp(plan.day, plan.time), h('h3', '', plan.title),
      !wall && row(button('Download calendar file', () => download(data.plans[i])),
        button('Cancel date', () => act('cancel', { id: plan.id }))),
    )),
    !wall && !!plans.length && h('p', 'tg-muted', 'Downloaded calendar copies stay separate if you cancel a date here.'),
  );
}

function weather(idea: Idea, slot: Idea['slots'][number]) {
  const sky = slot.condition?.replaceAll('-', ' ');
  return h('p', 'tg-muted', categories[idea.kind], ' · $', idea.cost, ' for two · ', idea.minutes, ' min',
    sky ? ' · ' + sky : idea.outdoors ? ' · Check the weather' : '');
}

function picker({ data, act, open }: Props<View>) {
  const kind = categoryFilter(true);
  const budget = numberField('Budget for two', data.budget);
  const current = stack();
  current.setAttribute('aria-live', 'polite');
  const show = (index: number) => {
    const ideas = data.suggestions.filter(s => !kind.value || s.kind === kind.value);
    const idea = ideas[index % ideas.length];
    if (!idea) {
      current.replaceChildren(h('p', '', 'No matching evenings this week. Try another kind of date or a different budget.'));
      return;
    }
    const slots = h('select', 'tg-date-select');
    idea.slots.forEach(s => slots.add(new Option(dayLabel(s.day) + ' · ' + s.time, String(s.start))));
    const details = h('div', '', weather(idea, idea.slots[0]));
    slots.onchange = () => details.replaceChildren(weather(idea, idea.slots[slots.selectedIndex]));
    current.replaceChildren(
      h('div', 'tg-date-entry',
        h('strong', 'tg-date-caption', idea.favorite ? 'A favorite' : 'An idea for us'),
        h('h2', '', idea.title), details, field('Open evenings', slots),
        row(button('Save our date', () => act('plan', { id: idea.id, start: Number(slots.value) }), true),
          ideas.length > 1 && button('Another idea', () => show(index + 1)),
          idea.kind === 'movie' && button('See movie matches', () => open('tonight'))),
      ),
    );
  };
  kind.onchange = () => show(0);
  show(0);
  return card(
    row(field('Budget for two ($)', budget), button('Set budget', () => {
      if (budget.reportValidity()) return act('budget', { budget: budget.valueAsNumber });
    })),
    field('Show me', kind), current,
    h('p', 'tg-muted', data.calendar === 'connected' ? 'Checked against our connected calendars.'
      : data.calendar === 'stale' ? 'A calendar is out of date. Double-check the time before saving.'
      : 'Using local plans. Connect calendars to check other commitments.'),
  );
}

export default function render(props: Props<View>): HTMLElement {
  const { data, wall } = props;
  const idea = data.suggestion;
  if (wall) return h('div', 'tg-grid tg-dates',
    schedule(props),
    card(h('h2', '', 'An idea for us'), idea
      ? stack(dateStamp(idea.day, idea.time), h('h3', '', idea.title), weather(idea, idea.slots[0]))
      : h('p', '', 'Try another budget or check back for more open evenings.')),
  );
  return h('div', 'tg-grid tg-dates', picker(props), stack(schedule(props), favoriteEditor(props)));
}
