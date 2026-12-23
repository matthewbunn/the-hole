import { afterEach, describe, expect, test } from 'bun:test';
import { configureHomeAssistant, type HomeAssistantClient } from '../server/ha.ts';
import type { TogetherContext } from '../server/modules/map/together/core.ts';
import { act, detail, read, tick, validate } from '../server/modules/map/together/notes.ts';

function mailbox(config: Record<string, unknown> = {}) {
  let state: unknown;
  const people = ['alex', 'sam'].map((username) => ({
    id: username, name: username, username, glyph: '★', birthday: null,
  }));
  const ctx = (person: number | null): TogetherContext => ({
    db: null!, people, me: person === null ? null : people[person], now: 1700000000000, config, wall: person === null,
    load: <T>(fallback: T) => structuredClone(state ?? fallback) as T,
    save: (data: unknown) => {
      expect(validate(data)).toBe(true);
      state = structuredClone(data);
    },
  });
  return { sender: ctx(0), recipient: ctx(1), wall: ctx(null), state: () => state };
}

function listen(success = true) {
  const calls: unknown[] = [];
  configureHomeAssistant({
    fireEvent: async (name: string, data: unknown) => {
      calls.push([name, data]);
      return success;
    },
  } as unknown as HomeAssistantClient);
  return calls;
}

afterEach(() => configureHomeAssistant(null));

const strokes: ReturnType<typeof detail>['strokes'] = [{ p: [[25, 75], [54, 76], [0, 1000]] }];
const audio = Buffer.from('OggS and a voice recording').toString('base64');

describe('Together love notes', () => {
  test('uses the signed-in sender, private details and read receipts', async () => {
    const { sender, recipient, wall } = mailbox();
    await act(sender, 'send', { from: 'sam', to: 'unknown', text: ' Our secret ', strokes, audio });
    const view = read(recipient);
    expect(view.unread).toBe(1);
    expect(view.notes[0]).toMatchObject({ from: 'alex', to: 'sam', drawing: true, voice: true, seen: false });
    expect(JSON.stringify(view)).not.toContain('Our secret');
    expect(JSON.stringify(view)).not.toContain(audio);
    const { id } = view.notes[0];
    expect(detail(recipient, id)).toEqual({ text: 'Our secret', strokes, audio, mime: 'audio/ogg' });
    expect(read(wall)).toEqual({ unread: 1, notes: [], canPrint: false, canNotify: false });
    expect(() => detail(wall, id)).toThrow();
    await expect(act(wall, 'send', { text: 'hello' })).rejects.toThrow();
    await expect(act(sender, 'open', { id })).rejects.toThrow();
    await act(recipient, 'open', { id });
    expect(read(sender).notes[0].seen).toBe(true);
    expect(read(wall).unread).toBe(0);
    await act(recipient, 'delete', { id });
    expect(read(sender).notes).toEqual([]);
  });

  test('releases only to the recipient on the next detected arrival, once', async () => {
    const calls = listen();
    const { sender, recipient, wall } = mailbox({ notify: true });
    await act(sender, 'send', { text: 'Welcome home', when: 'arrival' });
    const { id } = read(sender).notes[0];
    tick(wall, ['alex']);
    expect(read(recipient).notes).toEqual([]);
    expect(read(wall).unread).toBe(0);
    expect(() => detail(recipient, id)).toThrow();
    await expect(act(recipient, 'delete', { id })).rejects.toThrow();
    expect(calls).toHaveLength(0);
    tick(wall, ['sam']);
    tick(wall, ['sam']);
    await Promise.resolve();
    expect(calls).toEqual([['burrow_love_note', { sender: 'alex', recipient: 'sam', heart: false }]]);
    expect(detail(recipient, id).text).toBe('Welcome home');
  });

  test('clock delivery survives restart and supports cancellation before release', async () => {
    const { sender, recipient, wall } = mailbox();
    const due = sender.now + 60_000;
    await act(sender, 'send', { text: 'Timed', when: 'time', due });
    await act(sender, 'send', { text: 'Oops', when: 'time', due });
    await act(sender, 'delete', { id: read(sender).notes[0].id });
    tick({ ...wall, now: due - 1 }, ['sam']);
    expect(read(recipient).notes).toHaveLength(0);
    tick({ ...wall, now: due }, []);
    expect(read(recipient).notes).toHaveLength(1);
    expect(detail(recipient, read(recipient).notes[0].id).text).toBe('Timed');
  });

  test('a change of configured partner hides previous mail and never announces old pending notes', async () => {
    const calls = listen();
    const { sender, recipient, wall } = mailbox({ notify: true });
    await act(sender, 'send', { text: 'Later', when: 'arrival' });
    const { id } = read(sender).notes[0];
    recipient.people[1].username = 'someoneelse';
    tick(wall, ['sam', 'someoneelse']);
    expect(read(recipient).notes).toEqual([]);
    expect(read(sender).notes).toEqual([]);
    expect(() => detail(recipient, id)).toThrow();
    expect(calls).toHaveLength(0);
  });

  test('a heart stays in the inbox even if the phone alert fails', async () => {
    const calls = listen(false);
    const { sender, recipient } = mailbox({ notify: true });
    await act(sender, 'heart', { text: 'unused', recipient: 'alex' });
    expect(calls).toEqual([['burrow_love_note', { sender: 'alex', recipient: 'sam', heart: true }]]);
    expect(read(recipient).notes[0].heart).toBe(true);
    expect(detail(recipient, read(recipient).notes[0].id).text).toBe('');
  });

  test('an explicit recipient print can send text and ink but never voice', async () => {
    const calls = listen();
    const { sender, recipient } = mailbox();
    await act(sender, 'send', { text: 'Ink', strokes, audio });
    const { id } = read(recipient).notes[0];
    await expect(act(recipient, 'print', { id })).rejects.toThrow();
    recipient.config.print = true;
    await expect(act(sender, 'print', { id })).rejects.toThrow();
    expect(calls).toHaveLength(0);
    await act(recipient, 'print', { id });
    expect(calls).toEqual([['burrow_print_note', { sender: 'alex', recipient: 'sam', text: 'Ink', strokes: JSON.stringify(strokes) }]]);
  });

  test('rejects malformed drawings, dates, recordings and oversized messages without writing', async () => {
    const { sender, state } = mailbox();
    for (const body of [
      {}, { text: ' ' }, { text: 'X'.repeat(1001) }, { text: 'a\x1bb' },
      { strokes: [{ p: [[-1, 0]] }] }, { strokes: [null] }, { strokes: [{ p: [] }] },
      { when: 'nowhere', text: 'x' }, { when: 'time', text: 'x', due: sender.now },
      { when: 'time', text: 'x', due: sender.now + 367 * 86_400_000 },
      { audio: audio + '!!' }, { audio: Buffer.from('GIF89a1234567890123').toString('base64') },
      { audio: Buffer.alloc(512 * 1024 + 1).toString('base64') },
    ]) await expect(act(sender, 'send', body)).rejects.toThrow();
    expect(state()).toBeUndefined();
  });

  test('edited backups cannot invent a delivery, duplicate a note or inject a recording', async () => {
    const { sender, state } = mailbox();
    await act(sender, 'send', { when: 'time', text: 'Later', due: sender.now + 5000 });
    const [note] = state() as Record<string, unknown>[];
    expect(validate([note])).toBe(true);
    expect(validate([note, note])).toBe(false);
    for (const edited of [{ delivered: sender.now }, { seen: true }, { audio: '<html>' }, { id: 'oops' }, { strokes: [{}] }]) {
      expect(validate([{ ...note, ...edited }])).toBe(false);
    }
  });
});
