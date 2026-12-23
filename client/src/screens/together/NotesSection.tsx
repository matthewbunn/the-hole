/**
 * Love notes: a private mailbox for two. A note is words, a drawing and a voice, together or alone, sent now, at a time,
 * or the next time the other one comes home. Opening an envelope is what marks it read. The wall shows a count and
 * nothing else.
 *
 * A note being written survives everything short of closing the page: a refresh behind it, a change on the other phone,
 * a failed send, and walking off to another page and back (`held`, this page's memory only).
 */
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { api, type InkStroke, type TogetherLetter } from '../../api.ts';
import { identityEpoch } from '../../kept.ts';
import { forgetOpened, initialOpened, useOpened } from '../../navigation.ts';
import { saysGone } from '../../read-failure.ts';
import { normalizeInkPoint } from '../owlery-ink.ts';
import { drawTo, inkPath, sheetFull, startLine } from './ink.ts';
import { Act, Art, Ask, Card, Field, Glyph, Send, type Partner, type SectionProps } from './parts.tsx';
import { createVoice, voiceData, type Voice, type VoiceState } from './voice.ts';
import { letters, moment } from './words.ts';

type Props = SectionProps<'notes'>;
type Note = Props['data']['notes'][number];
type When = 'now' | 'time' | 'arrival';
type Draft = { text: string; strokes: readonly InkStroke[]; when: When; at: string; voice: string | null };

const YEAR_MS = 366 * 86_400_000;
const EMPTY: Draft = { text: '', strokes: [], when: 'now', at: '', voice: null };
/**
 * The note being written, while its writer is on another page. In this page's memory only, and only for the person who
 * wrote it: when somebody else signs in on the same screen, the note is gone.
 */
let held: { readonly epoch: number; readonly draft: Draft } | null = null;
const kept = (): Draft | null => (held?.epoch === identityEpoch() ? held.draft : null);
const keep = (draft: Draft | null) => { held = draft && { epoch: identityEpoch(), draft }; };
const worth = (draft: Draft | null) => !!draft && (!!draft.text.trim() || draft.strokes.length > 0 || !!draft.voice);

export function NotesSection(props: Props) {
  const partner = props.people.find((person) => person.username !== props.me);
  if (props.wall || !props.me || !partner) return <NotesWall unread={props.data.unread} />;
  return <Mailbox {...props} partner={partner} />;
}

function NotesWall({ unread }: { unread: number }) {
  return (
    <div className="tg-letter-wall">
      <Art of="notes" />
      <h2>{letters(unread)}</h2>
      <p>Love notes are opened and written on your own phone.</p>
    </div>
  );
}

function Mailbox({ data, me, partner, act, busy, say }: Props & { partner: Partner }) {
  const [writing, setWriting] = useState(() => initialOpened<string>('together:compose') !== null);
  const [reading, setReading] = useState<string | null>(() => initialOpened<string>('together:letter'));
  useOpened<string>('together:compose', writing ? 'new' : null, (value) => { setWriting(value !== null); });
  useOpened<string>('together:letter', reading, (value) => { setReading(value); });
  const note = data.notes.find((one) => one.id === reading) ?? null;

  if (writing) {
    return <Compose partner={partner} busy={busy} act={act} say={say} close={() => setWriting(false)} />;
  }
  if (reading) {
    return (
      <Opened key={reading} id={reading} note={note} mine={note?.from === me} partner={partner} canPrint={data.canPrint} act={act} busy={busy}
        close={() => setReading(null)} forget={() => { forgetOpened('together:letter'); setReading(null); }} />
    );
  }
  return (
    <div className="tg-grid">
      <Card className="tg-letter-send">
        <button type="button" className="tg-portrait" aria-label={`Send ${partner.name} a heart`} aria-disabled={busy || undefined}
          onClick={() => { if (!busy) void act('heart').then((sent) => { if (sent) say(`A heart is on its way to ${partner.name}.`); }); }}>
          <Glyph>{partner.glyph}</Glyph>
          <span aria-hidden="true">♥</span>
        </button>
        <p>Tap {partner.name}’s portrait to send a heart.</p>
        <Act kind="main" onPress={() => setWriting(true)}>{worth(kept()) ? 'Go on with your note' : 'Write a note'}</Act>
        <p className="tg-soft">{data.canNotify ? `${partner.name}’s phone is told through Home Assistant. It never sees the words.` : 'Notes and hearts wait here. Phone alerts are off.'}</p>
      </Card>
      <Card title={letters(data.unread)}>
        {data.notes.length ? (
          <ul className="tg-letters">
            {data.notes.map((one) => {
              const mine = one.from === me;
              const sealed = !mine && !one.seen;
              return (
                <li key={one.id}>
                  <button type="button" className={`tg-letter${sealed ? ' is-sealed' : ''}`} onClick={() => setReading(one.id)}>
                    <span className="tg-seal" aria-hidden="true">{one.heart ? '♥' : sealed ? '●' : '○'}</span>
                    <span className="tg-who">
                      <b>{mine ? `To ${partner.name}` : `From ${partner.name}`}</b>
                      <span>{[one.heart && 'A heart', one.drawing && 'Drawing', one.voice && 'Voice'].filter(Boolean).join(' · ')}</span>
                    </span>
                    <small>{statusWords(one, mine)}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="tg-soft">Your first envelope will appear here.</p>}
      </Card>
    </div>
  );
}

function statusWords(note: Note, mine: boolean): string {
  if (note.delivered === null) return note.due ? `Opens ${moment(note.due)}` : 'Waits for them to come home';
  return `${note.seen ? 'Opened' : mine ? 'Delivered' : 'New'} · ${moment(note.delivered)}`;
}

function Opened({ id, note, mine, partner, canPrint, act, busy, close, forget }: {
  id: string; note: Note | null; mine: boolean; partner: Partner; canPrint: boolean; act: Props['act']; busy: boolean; close: () => void; forget: () => void;
}) {
  const [letter, setLetter] = useState<TogetherLetter | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const leave = useRef(forget);
  leave.current = forget;
  const open = useRef(act);
  open.current = act;
  const unread = !!note && !mine && !note.seen;
  useEffect(() => {
    let current = true;
    setFailed(false);
    api.togetherLetter(id).then((found) => { if (current) setLetter(found); }, (error) => {
      if (!current) return;
      if (saysGone(error)) leave.current();       // deleted on the other phone: back to the letters
      else setFailed(true);
    });
    return () => { current = false; };
  }, [id, tries]);
  // Breaking the seal is what tells the sender it was read, so it waits until the letter is really on screen.
  useEffect(() => { if (letter && unread) void open.current('open', { id }); }, [letter, unread, id]);

  return (
    <Card title={mine ? `For ${partner.name}` : `From ${partner.name}`} className="tg-letter-open" aside={<Act onPress={close}>Back to letters</Act>}>
      {failed ? <p role="alert">That letter would not open. <Act kind="link" onPress={() => setTries((n) => n + 1)}>Try again</Act></p> : null}
      {note?.heart ? <p className="tg-heart">♥ Thinking of you</p> : null}
      {letter?.text ? <p className="tg-letter-words">{letter.text}</p> : null}
      {letter?.strokes.length ? <Sheet strokes={letter.strokes} /> : null}
      {letter?.audio && letter.mime ? <audio controls src={`data:${letter.mime};base64,${letter.audio}`} aria-label="Voice message" /> : null}
      {letter && note ? (
        <>
          <p className="tg-soft">{statusWords(note, mine)}</p>
          <div className="tg-row">
            {!mine && canPrint && (note.heart || letter.text || letter.strokes.length > 0)
              ? <Ask busy={busy} question="Send the words and drawing to your printer?" yes="Print it" onYes={() => act('print', { id })}>Print</Ask> : null}
            <Ask busy={busy} question={note.delivered === null ? 'Take this surprise back?' : 'Delete it for both of you?'} yes={note.delivered === null ? 'Take it back' : 'Delete'}
              onYes={async () => { if (await act('delete', { id })) forget(); }}>
              {note.delivered === null ? 'Take it back' : 'Delete'}
            </Ask>
          </div>
        </>
      ) : null}
    </Card>
  );
}

/** A drawing as it was made: strokes on a sheet twice as wide as it is tall. */
function Sheet({ strokes }: { strokes: readonly InkStroke[] }) {
  return (
    <div className="tg-sheet" role="img" aria-label="A drawing">
      <svg viewBox="0 0 1000 500" aria-hidden="true" focusable="false">{strokes.map((stroke, index) => <polyline key={index} points={inkPath(stroke)} />)}</svg>
    </div>
  );
}

function Pad({ strokes, change }: { strokes: readonly InkStroke[]; change: (update: (was: readonly InkStroke[]) => readonly InkStroke[]) => void }) {
  const pointer = useRef<number | null>(null);
  const place = (event: PointerEvent<HTMLDivElement>) => normalizeInkPoint(event.currentTarget.getBoundingClientRect(), { clientX: event.clientX, clientY: event.clientY });
  const full = sheetFull(strokes);
  return (
    <div className="tg-field">
      <div className="tg-pad-head">
        <span id="tg-pad-label">{full ? 'The sheet is full. Undo to make room.' : 'Draw something'}</span>
        <Act label="Undo the last line" off={strokes.length === 0} onPress={() => { pointer.current = null; change((was) => was.slice(0, -1)); }}>Undo</Act>
      </div>
      <div className="tg-sheet is-pad" role="img" aria-labelledby="tg-pad-label"
        onPointerDown={(event) => {
          if (pointer.current !== null || event.button !== 0) return;
          const id = event.pointerId;
          const point = place(event);
          pointer.current = id;
          event.currentTarget.setPointerCapture(id);
          change((was) => startLine(was, point));
        }}
        onPointerMove={(event) => {
          if (pointer.current !== event.pointerId) return;
          const point = place(event);
          change((was) => drawTo(was, point));
        }}
        onLostPointerCapture={(event) => { if (pointer.current === event.pointerId) pointer.current = null; }}>
        <svg viewBox="0 0 1000 500" aria-hidden="true" focusable="false">{strokes.map((stroke, index) => <polyline key={index} points={inkPath(stroke)} />)}</svg>
      </div>
    </div>
  );
}

function Compose({ partner, act, busy, say, close }: { partner: Partner; act: Props['act']; busy: boolean; say: Props['say']; close: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => kept() ?? EMPTY);
  const [voice, setVoice] = useState<VoiceState>({ at: 'idle', note: '' });
  const recorder = useRef<Voice | null>(null);
  useEffect(() => {
    const made = createVoice((state) => {
      setVoice(state);
      setDraft((was) => ({ ...was, voice: state.at === 'ready' ? state.url : null }));
    }, kept()?.voice ?? null);
    recorder.current = made;
    setVoice(made.state());
    const hidden = () => { if (document.visibilityState === 'hidden') made.stop(); };
    document.addEventListener('visibilitychange', hidden);
    return () => { document.removeEventListener('visibilitychange', hidden); made.close(); recorder.current = null; };
  }, []);
  useEffect(() => { keep(worth(draft) ? draft : null); }, [draft]);
  const change = (part: Partial<Draft>) => setDraft((was) => ({ ...was, ...part }));
  const recording = voice.at === 'recording' || voice.at === 'asking';

  async function send(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (recording) { say('Stop the recording first.'); return; }
    const due = draft.when === 'time' ? new Date(draft.at).getTime() : null;
    if (due !== null && !(due > Date.now() && due <= Date.now() + YEAR_MS)) { say('Pick a time in the coming year.'); return; }
    if (!worth(draft)) { say('Write, draw or record something first.'); return; }
    if (!await act('send', { text: draft.text, strokes: draft.strokes, audio: voiceData(voice), when: draft.when, due })) return;
    keep(null);
    setDraft(EMPTY);
    say(draft.when === 'now' ? `Your note is in ${partner.name}’s mailbox.`
      : draft.when === 'time' ? `It opens ${moment(due!)}.` : `It waits for ${partner.name} to come home.`);
    close();
  }
  function discard() {
    keep(null);
    recorder.current?.remove();
    setDraft(EMPTY);
    close();
  }

  return (
    <form className="tg-grid" onSubmit={(event) => { void send(event); }}>
      <Card title={`Dear ${partner.name},`} className="tg-write">
        <Field label="Your words">
          <textarea rows={4} maxLength={1000} value={draft.text} placeholder="Write a message" onChange={(event) => { const text = event.currentTarget.value; change({ text }); }} />
        </Field>
        <Pad strokes={draft.strokes} change={(update) => setDraft((was) => ({ ...was, strokes: update(was.strokes) }))} />
      </Card>
      <Card title="Seal the envelope">
        <div className="tg-field">
          <span>Your voice</span>
          {voice.at === 'ready' ? (
            <div className="tg-stack">
              <audio controls src={voice.url} aria-label="Your recording" />
              <Act onPress={() => recorder.current?.remove()}>Remove the recording</Act>
            </div>
          ) : (
            <div className="tg-row">
              <Act off={voice.at === 'unsupported' || voice.at === 'asking'} pressed={voice.at === 'recording'}
                onPress={() => { if (voice.at === 'recording') recorder.current?.stop(); else void recorder.current?.start(); }}>
                {voice.at === 'recording' ? 'Stop recording' : 'Record your voice'}
              </Act>
              <span className="tg-soft" role="status">{voice.at === 'recording' ? 'Recording. It stops by itself after 20 seconds.'
                : voice.at === 'asking' ? 'Waiting for your microphone' : voice.note}</span>
            </div>
          )}
        </div>
        <Field label="Deliver it">
          <select value={draft.when} onChange={(event) => { const when = event.currentTarget.value as When; change({ when }); }}>
            <option value="now">Now</option>
            <option value="time">At a time</option>
            <option value="arrival">When {partner.name} next comes home</option>
          </select>
        </Field>
        {draft.when === 'time' ? (
          <Field label="Your local time">
            <input type="datetime-local" required value={draft.at} onChange={(event) => { const at = event.currentTarget.value; change({ at }); }} />
          </Field>
        ) : null}
        {draft.when === 'arrival' ? <p className="tg-soft">This needs {partner.name}’s home tracker. Without one, the note waits until you take it back.</p> : null}
        <div className="tg-row">
          <Send busy={busy}>Send note</Send>
          {worth(draft)
            ? <Ask question="Throw this note away?" yes="Throw it away" onYes={discard}>Throw it away</Ask>
            : <Act onPress={discard}>Back to letters</Act>}
        </div>
      </Card>
    </form>
  );
}
