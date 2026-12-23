/**
 * Dog care: who fed the dog, what is due, the vet, and the dog's own button at the back door. A second person who taps
 * the same thing is stopped by the house, which only takes a tap for something that is due and that nobody recorded
 * since this page was drawn. The kitchen wall's own care card and this page keep one list between them.
 */
import { useState } from 'react';
import { Act, Ask, Card, Field, Fold, Paged, Paw, Pick, Send, type SectionProps } from './parts.tsx';
import { clock, counted, dayWords, houseTime, moment, sentence } from './words.ts';

type Props = SectionProps<'care'>;
type Pet = Props['data']['pets'][number];
type Item = Pet['items'][number];
type Visit = Props['data']['visits'][number];

/** Lines of care the wall has room for. The dog's request takes two of them, a second pet's name buttons one. */
const WALL_ROWS = 6;

export function CareSection(props: Props) {
  const { data, wall, act, busy } = props;
  const names = new Map(data.pets.map((pet) => [pet.id, pet.name]));
  const pending = data.visits.filter((visit) => !visit.doneBy);
  const past = data.visits.filter((visit) => visit.doneBy);
  const [chosen, setChosen] = useState<string | null>(null);
  // The wall shows one pet at a time; a phone has room for them all.
  const several = wall && data.pets.length > 1;
  const pets = several ? [data.pets.find((pet) => pet.id === chosen) ?? data.pets.find((pet) => pet.items.some((item) => item.due)) ?? data.pets[0]!] : data.pets;
  const fits = wall ? WALL_ROWS - (data.request ? 2 : 0) - (several ? 1 : 0) : 0;
  const row = (visit: Visit) => <VisitRow key={visit.id} {...props} visit={visit} pet={data.pets.length > 1 ? names.get(visit.pet) ?? null : null} />;

  return (
    <div className="tg-stack">
      {data.request ? (
        <Card className="tg-call">
          <Paw />
          <div className="tg-who"><b>{data.pets.length === 1 ? data.pets[0]!.name : 'Someone'} wants to go out</b><span>Asked at {clock(data.request)}</span></div>
          {!wall ? <Act kind="main" busy={busy} onPress={() => act('ack', { at: data.request })}>I’m on it</Act> : null}
        </Card>
      ) : null}
      <div className="tg-grid">
        <div className="tg-stack">
          {several ? (
            <div className="tg-seg" role="group" aria-label="Pet">
              {data.pets.map((pet) => <Act key={pet.id} kind={pet === pets[0] ? 'main' : 'plain'} pressed={pet === pets[0]} onPress={() => setChosen(pet.id)}>{pet.name}</Act>)}
            </div>
          ) : null}
          {pets.length ? pets.map((pet) => <PetCard key={pet.id} {...props} pet={pet} fits={fits} />) : (
            <Card title="A care plan for your pet">
              <p>Add your pet and what they need each day to the house’s own pet list, then it shows up here and on the kitchen wall.</p>
            </Card>
          )}
        </div>
        <Card title="Appointments">
          {pending.length ? <div className="tg-rows">{pending.map(row)}</div> : <p className="tg-soft">Nothing booked.</p>}
          {!wall && data.pets.length ? <VisitForm {...props} /> : null}
          {!wall && past.length ? <Fold title={`Done before (${past.length})`}><div className="tg-rows">{past.map(row)}</div></Fold> : null}
        </Card>
      </div>
    </div>
  );
}

function PetCard({ pet, fits, wall, act, busy }: Props & { pet: Pet; fits: number }) {
  const due = pet.items.filter((item) => item.due).length;
  return (
    <Card title={<><Paw /> {pet.name}</>} aside={<span className={due ? 'tg-flag is-warn' : 'tg-flag'}>{due ? `${counted(due, 'thing')} due` : 'All set'}</span>}>
      <Paged fits={fits} name={`care for ${pet.name}`} rows={pet.items.map((item) => (
        <div className="tg-line" key={item.id}>
          <span className={`tg-mark ${item.due ? 'is-warn' : 'is-ok'}`} aria-hidden="true">{item.due ? '!' : '✓'}</span>
          <div className="tg-who"><b>{item.label}</b><span>{told(item)}</span></div>
          {!wall && item.due ? <Act kind="main" busy={busy} label={`${item.label} is done for ${pet.name}`} onPress={() => act('mark', { pet: pet.id, item: item.id, last: item.last_at })}>Done</Act> : null}
          {!wall && item.undo_id ? <Act busy={busy} label={`Undo ${item.label} for ${pet.name}`} onPress={() => act('undo', { pet: pet.id, item: item.id, id: item.undo_id })}>Undo</Act> : null}
        </div>
      ))} />
    </Card>
  );
}

function told(item: Item): string {
  if (!item.last_at) return 'Not recorded yet';
  const last = `${moment(item.last_at)}${item.by ? ` by ${item.by}` : ''}`;
  if (item.due) return `Due now. Last time ${last}`;
  return item.due_at ? `${sentence(last)}. Due again ${moment(item.due_at)}` : sentence(last);
}

function VisitRow({ visit, pet, wall, act, busy }: Props & { visit: Visit; pet: string | null }) {
  return (
    <div className="tg-line is-visit">
      <div className="tg-who">
        <b>{visit.label}</b>
        <span>{[dayWords(visit.date, 'short'), houseTime(visit.time), pet, visit.doneBy ? `done by ${visit.doneBy}` : null].filter(Boolean).join(' · ')}</span>
      </div>
      {!wall ? (
        <>
          {!visit.doneBy ? <Act busy={busy} label={`${visit.label} is done`} onPress={() => act('done', { id: visit.id })}>Done</Act> : null}
          <Ask busy={busy} question="Remove it?" yes="Remove" onYes={() => act('remove', { id: visit.id })}>Remove</Ask>
        </>
      ) : null}
    </div>
  );
}

function VisitForm({ data, act, busy, say }: Props) {
  const [pet, setPet] = useState(data.pets[0]!.id);
  const [label, setLabel] = useState('');
  const [date, setDate] = useState(data.today);
  const [time, setTime] = useState('09:00');
  const chosen = data.pets.some((one) => one.id === pet) ? pet : data.pets[0]!.id;
  return (
    <Fold title="Add an appointment">
      <form className="tg-stack" onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        void act('visit', { pet: chosen, label: label.trim(), date, time }).then((saved) => {
          if (!saved) return;
          setLabel('');
          say('The appointment is saved for both of you.');
        });
      }}>
        {data.pets.length > 1 ? <Field label="Pet"><Pick value={chosen} options={data.pets.map((one) => [one.id, one.name])} change={setPet} /></Field> : null}
        <Field label="What for"><input required maxLength={64} value={label} placeholder="Vet checkup" onChange={(event) => { const value = event.currentTarget.value; setLabel(value); }} /></Field>
        <div className="tg-pair">
          <Field label="Day"><input type="date" required min={data.today} value={date} onChange={(event) => { const value = event.currentTarget.value; setDate(value); }} /></Field>
          <Field label="House time"><input type="time" required value={time} onChange={(event) => { const value = event.currentTarget.value; setTime(value); }} /></Field>
        </div>
        <Send busy={busy}>Save appointment</Send>
      </form>
    </Fold>
  );
}
