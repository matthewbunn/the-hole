/**
 * Tonight together: each of them says yes or no on their own phone, and only a film they both said yes to is told to
 * the other. Jellyfin adds the family's own films and what is half watched; without it, titles are typed in by hand.
 * A swipe is a shortcut, never the only way: the two buttons do the same, and a short or cancelled drag does nothing.
 */
import { useRef, useState, type PointerEvent } from 'react';
import { Act, Ask, Card, Field, Fold, Paged, Send, type SectionProps } from './parts.tsx';
import { clock } from './words.ts';

type Props = SectionProps<'tonight'>;
type Film = Props['data']['picks'][number];
type Choice = 'yes' | 'pass';

const POSTER = '/api/m/map/together/tonight/poster/';
const JELLYFIN: Readonly<Record<Props['data']['jellyfin'], string>> = {
  online: 'Jellyfin is connected.',
  off: 'Add titles here, or connect a shared Jellyfin profile to see your own films.',
  loading: 'Asking Jellyfin for your films.',
  offline: 'Jellyfin is not answering.',
  stale: 'Jellyfin is not answering, so these are the last results.',
};
/** Films a shelf on the wall has room for. */
const WALL_ROWS = 6;
/** How far a finger goes, in px, before a drag counts as an answer, and how far the card follows it. */
const DECIDED = 55;
const FOLLOW = 70;

export function TonightSection(props: Props) {
  const { data, wall } = props;
  const matches = <Shelf {...props} title="You both said yes" films={data.matches} empty="When you both say yes on your phones, the film appears here." />;
  // On a phone a shelf with nothing behind it would only be one more thing to scroll past.
  const resume = wall || data.jellyfin !== 'off'
    ? <Shelf {...props} title="Keep watching" films={data.resume} empty={data.jellyfin === 'online' || data.jellyfin === 'stale' ? 'Nothing is half watched.' : data.jellyfin === 'off' ? 'Jellyfin is not connected.' : JELLYFIN[data.jellyfin]} /> : null;
  const latest = wall || data.latest.length ? <Latest rows={data.latest} wall={wall} /> : null;
  if (wall) return <div className="tg-grid is-three">{matches}{resume}{latest}</div>;
  return (
    <div className="tg-grid">
      <div className="tg-stack"><Chooser {...props} /><Answers {...props} /></div>
      <div className="tg-stack">{matches}{resume}{latest}</div>
    </div>
  );
}

const facts = (film: Film) => [film.year, film.minutes ? `${film.minutes} min` : null, film.progress != null ? `${film.progress}% watched` : null,
  film.local ? 'Added by hand' : null].filter(Boolean).join(' · ');

function Cover({ film }: { film: Film }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="tg-cover" aria-hidden="true">
      <b>{Array.from(film.title)[0]}</b>
      {film.poster && !broken ? <img src={POSTER + encodeURIComponent(film.id)} alt="" draggable={false} onError={() => setBroken(true)} /> : null}
    </div>
  );
}

/** The film to answer now. The page keeps scrolling under a finger that moves up or down. */
function Slide({ film, answer }: { film: Film; answer: (choice: Choice) => void }) {
  const from = useRef<{ id: number; x: number; y: number } | null>(null);
  const [lean, setLean] = useState(0);
  const end = () => { from.current = null; setLean(0); };
  return (
    <div className="tg-slide" style={lean ? { transform: `translateX(${lean / 3}px) rotate(${lean / 30}deg)` } : undefined}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        from.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }}
      onPointerMove={(event) => {
        if (from.current?.id !== event.pointerId) return;
        setLean(Math.max(-FOLLOW, Math.min(FOLLOW, event.clientX - from.current.x)));
      }}
      onPointerUp={(event) => {
        const start = from.current;
        if (start?.id !== event.pointerId) return;
        const across = event.clientX - start.x;
        const down = event.clientY - start.y;
        end();
        if (Math.abs(across) >= DECIDED && Math.abs(across) > Math.abs(down)) answer(across > 0 ? 'yes' : 'pass');
      }}
      onLostPointerCapture={end}>
      <Cover film={film} />
      <div className="tg-who">
        <h3 className="tg-big">{film.title}</h3>
        <span>{facts(film)}</span>
        {film.summary ? <p>{film.summary}</p> : null}
      </div>
    </div>
  );
}

function Chooser({ data, act, busy, say }: Props) {
  const [title, setTitle] = useState('');
  const film = data.picks.find((one) => !one.mine) ?? null;
  const vote = (choice: Choice) => { if (film && !busy) void act('vote', { id: film.id, choice }); };
  return (
    <Card title="Pick a film">
      {data.launch ? <p className="tg-kicker" role="status">{data.launch}</p> : null}
      {film ? (
        <>
          <Slide key={film.id} film={film} answer={vote} />
          <div className="tg-row is-even">
            <Act busy={busy} onPress={() => vote('pass')}>Not tonight</Act>
            <Act kind="main" busy={busy} onPress={() => vote('yes')}>Yes, let’s</Act>
          </div>
          <p className="tg-soft">{data.autoPlay && film.play ? 'If you both say yes, it starts on your TV.' : 'Swipe or tap. Only a film you both want is shared.'}</p>
        </>
      ) : (
        <p>{data.picks.length || data.matches.length ? 'You have answered them all. Add another film, or change an answer below.'
          : 'Add a film, then each of you answers on your own phone. Two yeses make a match.'}</p>
      )}
      <form className="tg-inline" onSubmit={(event) => {
        event.preventDefault();
        if (busy || !title.trim()) return;
        void act('add', { title: title.trim() }).then((added) => { if (added) { setTitle(''); say('Added for both of you.'); } });
      }}>
        <Field label="Suggest a film"><input required maxLength={180} value={title} onChange={(event) => { const value = event.currentTarget.value; setTitle(value); }} /></Field>
        <Send kind="plain" busy={busy}>Add</Send>
      </form>
      {data.jellyfin !== 'online' ? <p className="tg-soft">{JELLYFIN[data.jellyfin]}</p> : null}
    </Card>
  );
}

function Shelf({ title, films, empty, wall, act, busy }: Props & { title: string; films: readonly Film[]; empty: string }) {
  return (
    <Card title={title}>
      {films.length ? (
        <Paged fits={wall ? WALL_ROWS : 0} name={title.toLowerCase()} rows={films.map((film) => (
          <div className="tg-line is-visit" key={film.id}>
            <div className="tg-who"><b>{film.title}</b><span>{facts(film)}</span></div>
            {!wall && film.play ? <Act kind="main" busy={busy} label={`Play ${film.title} on the TV`} onPress={() => act('play', { id: film.id })}>Play on TV</Act> : null}
            {!wall && film.link ? <a className="tg-btn" href={film.link} target="_blank" rel="noreferrer">Open Jellyfin</a> : null}
          </div>
        ))} />
      ) : <p className="tg-soft">{empty}</p>}
    </Card>
  );
}

function Latest({ rows, wall }: { rows: Props['data']['latest']; wall: boolean }) {
  return (
    <Card title="New tonight">
      {rows.length ? (
        <Paged fits={wall ? WALL_ROWS : 0} name="new releases" rows={rows.map((one, index) => (
          <div className="tg-line" key={`${one.title}:${index}`}>
            <div className="tg-who"><b>{one.title}</b><span>{one.sub || 'Film'}</span></div>
            <span className="tg-value">{one.ready ? 'Ready' : one.at ? clock(one.at) : 'Expected'}</span>
          </div>
        ))} />
      ) : <p className="tg-soft">Nothing new from Sonarr or Radarr.</p>}
    </Card>
  );
}

/** Every film with this person's own answer. What the other one said stays theirs until it is a match. */
function Answers({ data, act, busy }: Props) {
  const films = [...data.matches, ...data.picks];
  if (!films.length) return null;
  return (
    <Card>
      <Fold title={`Your answers (${films.length})`}>
        <div className="tg-rows">
          {films.map((film) => (
            <div className="tg-line is-visit" key={film.id}>
              <div className="tg-who">
                <b>{film.title}</b>
                <span>{film.match ? 'You both said yes' : film.mine === 'yes' ? 'You said yes' : film.mine === 'pass' ? 'Not tonight' : 'Not answered yet'}</span>
              </div>
              {film.mine ? <Act busy={busy} label={`Change your answer for ${film.title}`} onPress={() => act('vote', { id: film.id, choice: 'undo' })}>Change</Act> : (
                <>
                  <Act busy={busy} label={`Not tonight for ${film.title}`} onPress={() => act('vote', { id: film.id, choice: 'pass' })}>No</Act>
                  <Act busy={busy} label={`Yes to ${film.title}`} onPress={() => act('vote', { id: film.id, choice: 'yes' })}>Yes</Act>
                </>
              )}
              {film.local ? <Ask busy={busy} question="Remove it for both of you?" yes="Remove" onYes={() => act('remove', { id: film.id })}>Remove</Ask> : null}
            </div>
          ))}
        </div>
      </Fold>
    </Card>
  );
}
