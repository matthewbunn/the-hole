/**
 * Our memories: the day count, the trips and milestones in a small scrapbook, packing lists, and a birthday card for
 * the other one. Photos stay in Immich: a page keeps which ones it shows, and the house checks each time that both of
 * them may still see it. The wall shows a photo only when the two of them allowed that.
 */
import { useEffect, useRef, useState } from 'react';
import { api, type PensieveSearch } from '../../api.ts';
import { Act, Ask, Card, Field, Fold, Pick, Send, Turn, type SectionProps } from './parts.tsx';
import { dayWords, daysAway, plural } from './words.ts';

type Props = SectionProps<'memories'>;
type Entry = Props['data']['entries'][number];
type Photo = Entry['photos'][number];

const KIND_PAIRS = [['trip', 'Trip'], ['milestone', 'Milestone']] as const;
/** The album that belongs to the birthday card instead of a scrapbook page. */
const BIRTHDAY = 'birthday';

export function MemoriesSection(props: Props) {
  const { data, wall } = props;
  const [picked, setPicked] = useState<string | null>(() => data.entries[0]?.id ?? null);
  const entry = data.entries.find((one) => one.id === picked) ?? data.entries[0] ?? null;
  return (
    <div className="tg-grid">
      <Page {...props} entry={entry} pick={setPicked} />
      <div className="tg-stack">
        <Together {...props} shown={entry} />
        {entry?.kind === 'trip' ? <Packing key={entry.id} {...props} entry={entry} /> : null}
        {!wall ? (
          <Card>
            <Fold title="Add a trip or milestone" open={!data.entries.length}><EntryForm {...props} /></Fold>
            <Since {...props} />
            <BirthdayCard {...props} />
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function Page({ entry, pick, ...props }: Props & { entry: Entry | null; pick: (id: string) => void }) {
  const { data, wall, act, busy } = props;
  const party = wall && data.birthdayPhotos.length > 0;
  if (!entry) {
    return (
      <Card title="Your scrapbook">
        <Reel photos={party ? data.birthdayPhotos : []} name="Birthday" hidden={!data.photosEnabled} />
        <p>{wall ? 'Save a trip or a milestone on your phone and it shows up here.' : 'Every story starts somewhere. Add a trip you are looking forward to, or a day worth keeping.'}</p>
      </Card>
    );
  }
  const at = data.entries.indexOf(entry);
  return (
    <Card className="tg-scrap">
      {data.entries.length < 2 ? null : wall ? (
        <Turn name="page" at={at} of={data.entries.length} turn={(next) => pick(data.entries[next]!.id)}>Page {at + 1} of {data.entries.length}</Turn>
      ) : (
        <Field label="Scrapbook page">
          <Pick value={entry.id} options={data.entries.map((one) => [one.id, `${one.title} · ${one.day.slice(0, 4)}`])} change={pick} />
        </Field>
      )}
      <div className="tg-entry">
        <p className="tg-stamp"><b>{daysAway(entry.days)}</b><span>{dayWords(entry.day)}</span></p>
        <h2 className="tg-big">{entry.title}</h2>
      </div>
      <Reel key={party ? BIRTHDAY : entry.id} photos={party ? data.birthdayPhotos : entry.photos} name={entry.title} hidden={!data.photosEnabled}
        unpin={wall ? undefined : (photo) => act('unpin', { id: entry.id, photo: photo.id })} busy={busy} />
      {!wall ? (
        <>
          <PinPhoto {...props} id={entry.id} pinned={entry.photos} />
          <Fold title="Change this page">
            <EntryForm key={`${entry.id}:${entry.title}:${entry.day}`} {...props} entry={entry} />
            <div className="tg-row"><Ask busy={busy} question="Remove the page and its lists?" yes="Remove" onYes={() => act('remove', { id: entry.id })}>Remove this page</Ask></div>
          </Fold>
        </>
      ) : null}
    </Card>
  );
}

function Together({ data, wall, shown }: Props & { shown: Entry | null }) {
  return (
    <Card className="tg-count">
      <p className="tg-big">{data.days === null ? 'Our story' : `${plural(data.days, 'day')} together`}</p>
      {data.anniversary ? <p className="tg-soft">Anniversary: {dayWords(data.anniversary)}</p> : null}
      {data.celebration ? (
        <div className="tg-party">
          <h2>{data.celebration.title}</h2>
          <p>{data.celebration.message}</p>
          {!wall && data.birthdayPhotos.length ? <Reel photos={data.birthdayPhotos} name={data.celebration.title} hidden={false} /> : null}
        </div>
      ) : null}
      {data.trip && data.trip.days > 0 && data.trip.title !== shown?.title ? <p>{plural(data.trip.days, 'day')} until {data.trip.title}</p> : null}
    </Card>
  );
}

/** One photo at a time. A Live Photo moves by itself, unless motion is unwelcome on this device. */
function Reel({ photos, name, hidden, unpin, busy = false }: { photos: readonly Photo[]; name: string; hidden: boolean; unpin?: (photo: Photo) => unknown; busy?: boolean }) {
  const [index, setIndex] = useState(0);
  if (!photos.length) {
    return <div className="tg-reel is-empty"><p>{hidden ? 'Photos stay off the wall until you both allow them.' : 'A place for your photos'}</p></div>;
  }
  const at = Math.min(index, photos.length - 1);
  const photo = photos[at]!;
  return (
    <div className="tg-reel">
      <Frame key={photo.id} photo={photo} label={photos.length > 1 ? `${name}, photo ${at + 1} of ${photos.length}` : name} />
      {photos.length > 1 ? <Turn name="photo" at={at} of={photos.length} turn={setIndex}>{at + 1} of {photos.length}</Turn> : null}
      {unpin ? <div className="tg-row"><Ask busy={busy} question="Take it off this page?" yes="Take it off" onYes={() => unpin(photo)}>Unpin this photo</Ask></div> : null}
    </div>
  );
}

function Frame({ photo, label }: { photo: Photo; label: string }) {
  const [broken, setBroken] = useState(false);
  const [clip, setClip] = useState<'still' | 'moving' | 'none'>(photo.motion ? 'still' : 'none');
  const video = useRef<HTMLVideoElement | null>(null);
  const play = () => {
    const element = video.current;
    if (!element) return;
    // The property, not only the attribute: a browser that thinks a clip has sound will not start it by itself.
    element.muted = true;
    element.play().catch(() => undefined);
  };
  useEffect(() => {
    if (photo.motion && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) play();
  }, [photo.motion]);
  if (broken) return <div className="tg-frame is-empty"><p>This photo is not available.</p></div>;
  return (
    <div className="tg-frame">
      <img src={photo.src} alt={label} draggable={false} onError={() => setBroken(true)} />
      {photo.motion && clip !== 'none' ? (
        <>
          <video ref={video} src={photo.motion} data-moving={clip === 'moving' || undefined} aria-hidden="true" muted loop playsInline preload="metadata"
            onPlaying={() => setClip('moving')} onPause={() => setClip('still')} onError={() => setClip('none')} />
          <button type="button" className="tg-live" onClick={() => { if (video.current?.paused) play(); else video.current?.pause(); }}>{clip === 'moving' ? 'Pause' : 'Play'}</button>
        </>
      ) : null}
    </div>
  );
}

function PinPhoto({ data, act, busy, id, pinned }: Props & { id: string; pinned: readonly Photo[] }) {
  const [words, setWords] = useState('');
  const [found, setFound] = useState<PensieveSearch | 'looking' | 'failed' | null>(null);
  const asking = useRef<AbortController | null>(null);
  useEffect(() => () => asking.current?.abort(), []);
  if (!data.connected) return <p className="tg-soft">Connect Immich in the Pensieve to pin photos here.</p>;
  async function search() {
    asking.current?.abort();
    const asked = new AbortController();
    asking.current = asked;
    setFound('looking');
    try {
      const answer = await api.pensieveSearch(words.trim(), asked.signal);
      if (!asked.signal.aborted) setFound(answer);
    } catch {
      if (!asked.signal.aborted) setFound('failed');
    }
  }
  const items = found && typeof found === 'object' ? found.items.filter((item) => item.kind === 'image' && !pinned.some((photo) => photo.id === item.id)) : [];
  return (
    <Fold title="Pin a photo">
      <form className="tg-inline" onSubmit={(event) => { event.preventDefault(); if (words.trim()) void search(); }}>
        <Field label="Find in Immich"><input type="search" required maxLength={200} placeholder="A place or a person" value={words} onChange={(event) => { const value = event.currentTarget.value; setWords(value); }} /></Field>
        <Send kind="plain" busy={found === 'looking'}>Search</Send>
      </form>
      <div aria-live="polite">
        {found === 'looking' ? <p className="tg-soft">Looking</p> : null}
        {found === 'failed' ? <p role="alert">The search did not work. Try again.</p> : null}
        {found && typeof found === 'object' && !items.length ? <p className="tg-soft">{found.status === 'ok' ? 'Nothing new found. Try other words.' : 'Immich is not answering.'}</p> : null}
        {items.length ? (
          <ul className="tg-finds">
            {items.map((item) => {
              const label = [item.place, item.year].filter(Boolean).join(', ') || 'Photo';
              return (
                <li key={item.id}>
                  <button type="button" aria-label={`Pin ${label}`} aria-disabled={busy || undefined} onClick={() => { if (!busy) void act('pin', { id, photo: item.id }); }}>
                    <img src={item.thumb} alt="" loading="lazy" draggable={false} />
                    <span>Pin</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </Fold>
  );
}

function EntryForm({ entry, data, act, busy, say }: Props & { entry?: Entry }) {
  const [kind, setKind] = useState<'trip' | 'milestone'>(entry?.kind ?? 'trip');
  const [title, setTitle] = useState(entry?.title ?? '');
  const [day, setDay] = useState(entry?.day ?? data.today);
  return (
    <form className="tg-stack" onSubmit={(event) => {
      event.preventDefault();
      if (busy) return;
      void act('entry', { ...(entry ? { id: entry.id } : {}), kind: entry?.kind ?? kind, title: title.trim(), day }).then((ok) => {
        if (!ok) return;
        if (!entry) setTitle('');
        say(entry ? 'Saved.' : 'It is in your scrapbook.');
      });
    }}>
      {!entry ? <Field label="What is it"><Pick value={kind} options={KIND_PAIRS} change={setKind} /></Field> : null}
      <div className="tg-pair">
        <Field label="Name"><input required maxLength={60} value={title} onChange={(event) => { const value = event.currentTarget.value; setTitle(value); }} /></Field>
        <Field label="Date"><input type="date" required value={day} onChange={(event) => { const value = event.currentTarget.value; setDay(value); }} /></Field>
      </div>
      <Send busy={busy}>{entry ? 'Save changes' : 'Add to scrapbook'}</Send>
    </form>
  );
}

function Packing({ entry, people, wall, act, busy }: Props & { entry: Entry }) {
  const [label, setLabel] = useState('');
  return (
    <Card title="Packing list" aside={entry.total ? <span className="tg-flag">{entry.packed} of {entry.total} packed</span> : null}>
      {entry.total ? <progress max={entry.total} value={entry.packed} aria-label="Packed" /> : <p className="tg-soft">{wall ? 'Nothing on the list yet.' : 'Add the first thing to bring.'}</p>}
      {!wall ? (
        <>
          <div className="tg-rows">
            {entry.items.map((item) => {
              const who = people.find((person) => person.username === item.packedBy)?.name;
              return (
                <div className="tg-line is-visit" key={item.id}>
                  <button type="button" className="tg-pack" aria-pressed={!!item.packedBy} aria-disabled={busy || undefined}
                    onClick={() => { if (!busy) void act('pack', { id: entry.id, item: item.id, packed: !item.packedBy }); }}>
                    <span className={`tg-mark ${item.packedBy ? 'is-ok' : ''}`} aria-hidden="true">{item.packedBy ? '✓' : ''}</span>
                    <span className="tg-who"><b>{item.label}</b><span>{item.packedBy ? `Packed${who ? ` by ${who}` : ''}` : 'Not packed'}</span></span>
                  </button>
                  <Act busy={busy} label={`Take ${item.label} off the list`} onPress={() => act('drop', { id: entry.id, item: item.id })}>Remove</Act>
                </div>
              );
            })}
          </div>
          <form className="tg-inline" onSubmit={(event) => {
            event.preventDefault();
            if (busy || !label.trim()) return;
            void act('item', { id: entry.id, label: label.trim() }).then((ok) => { if (ok) setLabel(''); });
          }}>
            <Field label="Something to bring"><input required maxLength={60} value={label} onChange={(event) => { const value = event.currentTarget.value; setLabel(value); }} /></Field>
            <Send kind="plain" busy={busy}>Add</Send>
          </form>
        </>
      ) : null}
    </Card>
  );
}

function Since({ data, act, busy }: Props) {
  const [day, setDay] = useState<string | null>(null);
  return (
    <Fold title="Count the days">
      <form className="tg-inline" onSubmit={(event) => {
        event.preventDefault();
        if (!busy && day) void act('since', { day }).then((ok) => { if (ok) setDay(null); });
      }}>
        <Field label="Together since"><input type="date" required max={data.today} value={day ?? data.since ?? ''} onChange={(event) => { const value = event.currentTarget.value; setDay(value); }} /></Field>
        <Send kind="plain" busy={busy || day === null}>Save</Send>
      </form>
      {data.since ? <div className="tg-row"><Ask busy={busy} question="Stop counting?" yes="Clear the date" onYes={() => act('since', { day: null })}>Clear the date</Ask></div> : null}
    </Fold>
  );
}

function BirthdayCard(props: Props) {
  const { data, act, busy, say } = props;
  const [words, setWords] = useState<string | null>(null);
  const card = data.birthday;
  if (!card) return <p className="tg-soft">Add your partner’s birthday to the family profile to write them a card.</p>;
  return (
    <Fold title={`A birthday card for ${card.name}`}>
      <p className="tg-soft">It opens by itself on {dayWords(card.next)}, for {card.name} and on the wall if you turned the wall on.</p>
      <form className="tg-stack" onSubmit={(event) => {
        event.preventDefault();
        if (busy || !words?.trim()) return;
        void act('birthday', { message: words.trim() }).then((ok) => { if (ok) { setWords(null); say('Your card is ready.'); } });
      }}>
        <Field label="Your message"><textarea rows={3} required maxLength={160} value={words ?? card.message} onChange={(event) => { const value = event.currentTarget.value; setWords(value); }} /></Field>
        <Send busy={busy || words === null}>Save the card</Send>
      </form>
      {card.message ? (
        <>
          {card.photos.length ? <Reel photos={card.photos} name={`Card for ${card.name}`} hidden={false} busy={busy} unpin={(photo) => act('unpin', { id: BIRTHDAY, photo: photo.id })} /> : null}
          <PinPhoto {...props} id={BIRTHDAY} pinned={card.photos} />
          <div className="tg-row"><Ask busy={busy} question="Throw the card away?" yes="Throw it away" onYes={() => act('birthday', { message: null })}>Throw the card away</Ask></div>
        </>
      ) : null}
    </Fold>
  );
}
