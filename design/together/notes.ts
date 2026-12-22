import { h, button, input, card, row, stack, type Props } from './ui.ts';

type View = ReturnType<typeof import('../../server/modules/map/together/notes').read>;
type Letter = ReturnType<typeof import('../../server/modules/map/together/notes').detail>;
type Note = View['notes'][number];
type Context = Props<View>;

function player(source: string) {
  const audio = h('audio', 'tg-notes-audio');
  audio.controls = true;
  audio.src = source;
  return audio;
}

function ink(strokes: Letter['strokes'], editable = false) {
  const sheet = h('div', 'tg-notes-sheet');
  const picture = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  picture.setAttribute('viewBox', '0 0 1000 500');
  picture.setAttribute('aria-hidden', 'true');
  sheet.append(picture);
  sheet.setAttribute('aria-label', editable ? 'Draw here with a finger or pen' : 'Handwritten note');
  sheet.setAttribute('role', 'img');
  function paint() {
    picture.replaceChildren(...strokes.map(({ p }) => {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      // A dot needs a zero-length segment to show its round line cap.
      line.setAttribute('points', [p[0], ...p].map(([x, y]) => x + ',' + y / 2).join(' '));
      return line;
    }));
  }
  paint();
  if (!editable) return sheet;
  sheet.classList.add('tg-notes-pad');
  const status = h('span', 'tg-muted', 'Draw a little something');
  let pointer: number | null = null;
  function add(event: PointerEvent) {
    if (pointer !== event.pointerId) return;
    const box = sheet.getBoundingClientRect();
    const unit = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 1000);
    const x = unit((event.clientX - box.left) / box.width);
    const y = unit((event.clientY - box.top) / box.height);
    const line = strokes.at(-1)!.p;
    const last = line.at(-1);
    if (last && last[0] === x && last[1] === y) return;
    line.push([x, y]);
    paint();
    if (strokes.reduce((n, s) => n + s.p.length, 0) >= 6500) {
      pointer = null;
      status.textContent = 'Drawing full. Undo to make space.';
    }
  }
  sheet.onpointerdown = e => {
    if (pointer !== null || e.button !== 0 || strokes.length >= 256 || strokes.reduce((n, s) => n + s.p.length, 0) >= 6500) return;
    pointer = e.pointerId;
    sheet.setPointerCapture(pointer);
    strokes.push({ p: [] });
    add(e);
  };
  sheet.onpointermove = add;
  sheet.onlostpointercapture = e => { if (pointer === e.pointerId) pointer = null; };
  return stack(row(status, button('Undo', () => {
    pointer = null;
    strokes.pop();
    status.textContent = 'Draw a little something';
    paint();
  })), sheet);
}

function voice(signal: AbortSignal, send: HTMLButtonElement) {
  const preview = stack();
  const label = h('span', 'tg-muted', 'Up to 20 seconds');
  const record = button('Record voice', start);
  const pane = stack(row(record, label), preview);
  let audio: string | null = null;
  let recorder: MediaRecorder | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    clearTimeout(timer);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder?.stream.getTracks().forEach(track => track.stop());
    recorder = null;
  }
  function ready(message: string) {
    record.textContent = 'Record voice';
    record.disabled = send.disabled = false;
    label.textContent = message;
  }
  async function start() {
    if (recorder) {
      record.disabled = true;
      stop();
      return;
    }
    record.disabled = send.disabled = true;
    label.textContent = 'Waiting for your microphone…';
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (signal.aborted) { stream.getTracks().forEach(track => track.stop()); return; }
      const mic = new MediaRecorder(stream, { audioBitsPerSecond: 64000 });
      const chunks: Blob[] = [];
      mic.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      mic.onerror = () => {
        mic.onstop = null;
        stop();
        ready('Recording failed. Please try again.');
      };
      mic.onstop = () => {
        stop();
        if (signal.aborted) return;
        const clip = new Blob(chunks, { type: mic.mimeType || chunks[0]?.type });
        if (!clip.size || clip.size > 512 * 1024) return ready('Try a shorter recording.');
        const reader = new FileReader();
        reader.onerror = () => ready('Please record again.');
        reader.onload = () => {
          if (signal.aborted) return;
          const url = String(reader.result);
          audio = url.split(',')[1];
          preview.replaceChildren(player(url), button('Remove recording', () => {
            audio = null;
            preview.replaceChildren();
            record.hidden = false;
            ready('Up to 20 seconds');
          }));
          record.hidden = true;
          ready('Recording attached');
        };
        reader.readAsDataURL(clip);
      };
      mic.start();
      recorder = mic;
      record.disabled = false;
      record.textContent = 'Stop recording';
      label.textContent = 'Recording for up to 20 seconds…';
      timer = setTimeout(stop, 20_000);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      ready('Allow microphone access to record.');
    }
  }
  signal.addEventListener('abort', stop, { once: true });
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    record.disabled = true;
    label.textContent = 'Recording needs HTTPS or localhost and a supported browser.';
  }
  return { pane, value: () => audio };
}

function compose(ctx: Context, name: string, close: () => void) {
  const cleanup = new AbortController();
  ctx.signal.addEventListener('abort', () => cleanup.abort(), { once: true });
  const text = h('textarea', 'tg-notes-text');
  text.placeholder = 'Write a message…';
  text.setAttribute('aria-label', 'Message');
  text.maxLength = 1000;
  text.rows = 4;
  const strokes: Letter['strokes'] = [];
  const when = h('select', '');
  when.append(new Option('Now', 'now'), new Option('At a time', 'time'), new Option('Next arrival', 'arrival'));
  const at = input('Local time', '', 'datetime-local');
  const timing = h('div', 'tg-muted');
  when.onchange = () => {
    timing.replaceChildren();
    if (when.value === 'time') timing.append(h('label', '', 'Your local time', at));
    if (when.value === 'arrival') timing.append('Wait for ' + name + ' to come home. This requires a connected home tracker.');
  };
  const send = button('Send note', () => {
    const due = when.value === 'time' ? new Date(at.value).getTime() : null;
    if (due !== null && !(due > Date.now())) return ctx.notice('Choose a time in the future.');
    if (!text.value.trim() && !strokes.length && !clip.value()) return ctx.notice('Write, draw or record something first.');
    return ctx.act('send', { text: text.value, strokes, audio: clip.value(), when: when.value, due });
  }, true);
  const clip = voice(cleanup.signal, send);
  return h('div', 'tg-grid',
    card(h('h2', '', 'Dear ' + name + ','), text, ink(strokes, true)),
    card(h('h2', '', 'Seal the envelope'), clip.pane, h('label', '', 'Deliver ', when), timing,
      row(send, button('Discard', () => { cleanup.abort(); close(); }))));
}

function envelope() {
  const mark = h('span', 'tg-notes-envelope', h('b', '', '♥'));
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}

function details(ctx: Context, note: Note, letter: Letter, name: string, close: () => void) {
  const mine = note.from === ctx.me?.username;
  const actions = row(button('Back to notes', close));
  if (!mine && !note.seen) actions.append(button('Mark as read', () => ctx.act('open', { id: note.id }), true));
  if (!mine && ctx.data.canPrint && (note.heart || letter.text || letter.strokes.length)) {
    actions.append(button('Print', () => {
      if (confirm('Send this note’s text and drawing to Home Assistant for printing?')) return ctx.act('print', { id: note.id });
    }));
  }
  actions.append(button(note.delivered ? 'Delete' : 'Cancel delivery', () => {
    if (confirm(note.delivered ? 'Delete this note for both of you?' : 'Cancel this surprise and delete it?')) {
      return ctx.act('delete', { id: note.id });
    }
  }));
  return card(h('h2', '', (mine ? 'For ' : 'From ') + name),
    note.heart && h('p', 'tg-notes-heart', '♥ Thinking of you'),
    letter.text && h('p', 'tg-notes-copy', letter.text),
    !!letter.strokes.length && ink(letter.strokes),
    letter.audio && letter.mime && player('data:' + letter.mime + ';base64,' + letter.audio), actions);
}

export default function render(ctx: Context): HTMLElement {
  const { data, wall, people, me, get, signal } = ctx;
  const count = data.unread === 1 ? 'One sealed letter' : data.unread ? data.unread + ' sealed letters' : 'All caught up';
  const partner = people.find(p => p.username !== me?.username);
  if (wall || !me || !partner) {
    const paper = card(envelope(), h('h2', '', count), h('p', 'tg-muted', 'Open Love notes on your phone to read or send a letter.'));
    paper.classList.add('tg-notes-wall');
    return paper;
  }
  const root = h('div', 'tg-notes-root');
  const heart = button(partner.glyph + '  Send ' + partner.name + ' a heart', () => ctx.act('heart'));
  const write = button('Write a note', () => root.replaceChildren(compose(ctx, partner.name, close)), true);
  const summary = card(envelope(), h('h2', '', count), row(write, heart),
    h('p', 'tg-muted', data.canNotify ? 'Phone alerts are enabled through Home Assistant.' : 'Hearts arrive in the private inbox.'));
  const mailbox = card(h('h2', '', 'Our letters'));
  const home = h('div', 'tg-grid', summary, mailbox);
  function close() { root.replaceChildren(home); }
  if (!data.notes.length) mailbox.append(h('p', 'tg-muted', 'Your first envelope will appear here.'));
  const date = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  for (const note of data.notes) {
    const mine = note.from === me.username;
    const status = !note.delivered ? (note.due ? 'Scheduled for ' + date(note.due) : 'Waiting for arrival')
      : (note.seen ? 'Read' : mine ? 'Delivered' : 'New') + ' · ' + date(note.delivered);
    const label = [note.heart ? '♥' : '', (mine ? 'To ' : 'From ') + partner.name,
      note.drawing ? '· Drawing' : '', note.voice ? '· Voice' : ''].filter(Boolean).join(' ');
    const open = button('', async () => {
      try {
        const letter = await get<Letter>('/api/m/map/together/notes/' + encodeURIComponent(note.id));
        if (signal.aborted || !home.isConnected) return;
        root.replaceChildren(details(ctx, note, letter, partner.name, close));
      } catch {
        if (!signal.aborted) ctx.notice('Could not open that letter. Refresh and try again.');
      }
    });
    open.classList.add('tg-notes-letter');
    open.append(h('strong', '', label), h('span', '', status));
    mailbox.append(open);
  }
  close();
  return root;
}
