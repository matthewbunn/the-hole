/**
 * Date night: one idea at a time for an evening that both calendars leave free, inside the two people's own budget.
 * The idea on screen stays put while the list behind it refreshes. A saved date lives in Hearth for both of them; the
 * calendar file is made on this device, because the house never writes to anybody's calendar by itself.
 */
import { useState, type FormEvent } from 'react';
import { skyWord } from '../../wall/weather/sky.ts';
import { Act, Ask, Card, Check, Field, Fold, Pick, Send, type SectionProps } from './parts.tsx';
import { dayWords } from './words.ts';

type Props = SectionProps<'dates'>;
type Idea = Props['data']['suggestions'][number];
type Plan = Props['data']['plans'][number];
type Kind = Idea['kind'];

const KINDS: Readonly<Record<Kind, string>> = { restaurant: 'Restaurant', activity: 'Activity', home: 'At home', movie: 'Movie' };
const KIND_PAIRS = Object.entries(KINDS) as [Kind, string][];
const CALENDARS: Readonly<Record<Props['data']['calendar'], string>> = {
  connected: 'Checked against your connected calendars.',
  stale: 'A calendar is out of date, so check the time before you save it.',
  local: 'Checked against the dates saved here. Connect calendars to check the rest.',
};
/** How long the made-up address of a calendar file stays good: long enough for a slow phone to open it. */
const FILE_MS = 60_000;

export function DatesSection(props: Props) {
  if (props.wall) {
    const idea = props.data.suggestion;
    return (
      <div className="tg-grid">
        <Card title="In our date book">
          {props.data.next
            ? <div className="tg-entry is-big"><Stamp day={props.data.next.day} time={props.data.next.time} /><h3>{props.data.next.title}</h3></div>
            : <p className="tg-soft">Plan an evening together from either phone.</p>}
        </Card>
        <Card title="An idea for us">
          {idea
            ? <div className="tg-entry is-big"><Stamp day={idea.day} time={idea.time} /><h3>{idea.title}</h3><p className="tg-soft">{facts(idea, idea.condition)}</p></div>
            : <p className="tg-soft">No open evenings this week. New ones show up here by themselves.</p>}
        </Card>
      </div>
    );
  }
  return (
    <div className="tg-grid">
      <Picker {...props} />
      <div className="tg-stack"><Book {...props} /><Favorites {...props} /></div>
    </div>
  );
}

function Stamp({ day, time }: { day: string; time: string }) {
  return <p className="tg-stamp"><b>{dayWords(day, 'short')}</b><span>{time}</span></p>;
}

function facts(idea: Pick<Idea, 'kind' | 'cost' | 'minutes' | 'outdoors'>, condition?: string | null): string {
  const sky = condition ? skyWord(condition) : null;
  return [KINDS[idea.kind], idea.cost ? `$${idea.cost.toLocaleString('en-US')} for two` : 'Free', `${idea.minutes} min`,
    sky ?? (idea.outdoors ? 'Check the weather' : null)].filter(Boolean).join(' · ');
}

function Picker({ data, act, busy, open, say }: Props) {
  const [kind, setKind] = useState<Kind | ''>('');
  const [picked, setPicked] = useState<string | null>(() => data.suggestions[0]?.id ?? null);
  const [start, setStart] = useState<number | null>(null);
  const [budget, setBudget] = useState<string | null>(null);
  const ideas = data.suggestions.filter((one) => !kind || one.kind === kind);
  const at = Math.max(0, ideas.findIndex((one) => one.id === picked));
  const idea = ideas[at] ?? null;
  const slot = idea?.slots.find((one) => one.start === start) ?? idea?.slots[0] ?? null;

  function choose(id: string | null) {
    setPicked(id);
    setStart(null);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || budget === null) return;
    if (await act('budget', { budget: Number(budget) })) setBudget(null);
  }

  return (
    <Card className="tg-date-pick" title="An idea for us">
      <Field label="Show me">
        <Pick value={kind} options={[['', 'Any kind of date'], ...KIND_PAIRS]}
          change={(next) => { setKind(next); choose(data.suggestions.find((one) => !next || one.kind === next)?.id ?? null); }} />
      </Field>
      <div className="tg-entry" aria-live="polite">
        {idea && slot ? (
          <>
            <p className="tg-kicker">{idea.favorite ? 'One of your favorites' : 'Something to try'}</p>
            <h3 className="tg-big">{idea.title}</h3>
            <p className="tg-soft">{facts(idea, slot.condition)}</p>
          </>
        ) : <p>No matching evenings this week. Try another kind of date or a different budget.</p>}
      </div>
      {idea && slot ? (
        <>
          <Field label="Open evenings">
            <Pick value={String(slot.start)} options={idea.slots.map((one) => [String(one.start), `${dayWords(one.day, 'short')} · ${one.time}`])}
              change={(next) => setStart(Number(next))} />
          </Field>
          <div className="tg-row">
            <Act kind="main" busy={busy} onPress={async () => { if (await act('plan', { id: idea.id, start: slot.start })) say(`Saved for both of you: ${dayWords(slot.day, 'short')}.`); }}>Save our date</Act>
            {ideas.length > 1 ? <Act onPress={() => choose(ideas[(at + 1) % ideas.length]!.id)}>Another idea</Act> : null}
            {idea.kind === 'movie' ? <Act onPress={() => open('tonight')}>See movie matches</Act> : null}
          </div>
        </>
      ) : null}
      <p className="tg-soft">{CALENDARS[data.calendar]}</p>
      <form className="tg-inline" onSubmit={(event) => { void save(event); }}>
        <Field label="Budget for two ($)">
          <input type="number" inputMode="numeric" min={0} max={100_000} step={1} required value={budget ?? String(data.budget)}
            onChange={(event) => { const value = event.currentTarget.value; setBudget(value); }} />
        </Field>
        <Send kind="plain" busy={busy || budget === null}>Set budget</Send>
      </form>
    </Card>
  );
}

function Book({ data, act, busy, say }: Props) {
  function download(plan: Plan) {
    const url = URL.createObjectURL(new Blob([plan.ical], { type: 'text/calendar;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `date-${plan.day}.ics`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), FILE_MS);
    say('That is your own copy. It stays in your calendar if you cancel the date here.');
  }
  return (
    <Card title="In our date book">
      {data.plans.length ? data.plans.map((plan) => (
        <div className="tg-entry" key={plan.id}>
          <Stamp day={plan.day} time={plan.time} />
          <h3>{plan.title}</h3>
          <div className="tg-row">
            <Act label={`Add ${plan.title} to your calendar`} onPress={() => download(plan)}>Add to my calendar</Act>
            <Ask busy={busy} question="Cancel it for both of you?" yes="Cancel the date" onYes={() => act('cancel', { id: plan.id })}>Cancel</Ask>
          </div>
        </div>
      )) : <p className="tg-soft">Pick an idea to save it for both of you.</p>}
    </Card>
  );
}

function Favorites({ data, act, busy }: Props) {
  const [saved, setSaved] = useState(0);
  return (
    <Card title="Our favorites">
      {data.favorites.length ? data.favorites.map((one) => (
        <div className="tg-entry" key={one.id}>
          <h3>{one.title}</h3>
          <p className="tg-soft">{facts(one)}</p>
          <div className="tg-row"><Ask busy={busy} question="Take it out of the rotation?" yes="Remove" onYes={() => act('remove', { id: one.id })}>Remove</Ask></div>
        </div>
      )) : <p className="tg-soft">A restaurant, a film or a walk you both like gets a place in the rotation.</p>}
      <Fold title="Add a favorite">
        <FavoriteForm key={saved} busy={busy} save={async (fields) => { if (await act('favorite', fields)) setSaved((count) => count + 1); }} />
      </Fold>
    </Card>
  );
}

function FavoriteForm({ busy, save }: { busy: boolean; save: (fields: Record<string, unknown>) => unknown }) {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<Kind>('restaurant');
  const [cost, setCost] = useState('0');
  const [minutes, setMinutes] = useState('90');
  const [outdoors, setOutdoors] = useState(false);
  return (
    <form className="tg-stack" onSubmit={(event) => {
      event.preventDefault();
      if (!busy) void save({ title: title.trim(), kind, cost: Number(cost), minutes: Number(minutes), outdoors });
    }}>
      <Field label="Name"><input required maxLength={100} value={title} onChange={(event) => { const value = event.currentTarget.value; setTitle(value); }} /></Field>
      <Field label="Kind of date"><Pick value={kind} options={KIND_PAIRS} change={setKind} /></Field>
      <div className="tg-pair">
        <Field label="Cost for two ($)"><input type="number" inputMode="numeric" min={0} max={100_000} step={1} required value={cost} onChange={(event) => { const value = event.currentTarget.value; setCost(value); }} /></Field>
        <Field label="Minutes"><input type="number" inputMode="numeric" min={15} max={240} step={1} required value={minutes} onChange={(event) => { const value = event.currentTarget.value; setMinutes(value); }} /></Field>
      </div>
      <Check on={outdoors} change={setOutdoors}>It is outdoors</Check>
      <Send busy={busy}>Save favorite</Send>
    </form>
  );
}
