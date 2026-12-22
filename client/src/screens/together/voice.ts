/**
 * The love note's voice recording: up to 20 seconds, kept in this page until the note is sent. The one rule that
 * matters most is that the microphone is let go the moment it is not needed: when the recording stops, when it fails,
 * when the page is hidden, when the note is put away, and when permission arrives after the person has already left.
 */
export const VOICE_MS = 20_000;
/** The server's limit for one recording. */
export const VOICE_BYTES = 512 * 1024;

export type VoiceState =
  | { readonly at: 'idle'; readonly note: string }
  | { readonly at: 'asking' }
  | { readonly at: 'recording' }
  | { readonly at: 'ready'; readonly url: string }
  | { readonly at: 'unsupported'; readonly note: string };

export type VoiceEnv = {
  readonly supported: boolean;
  readonly microphone: () => Promise<MediaStream>;
  readonly recorder: (stream: MediaStream) => MediaRecorder;
  readonly toUrl: (clip: Blob) => Promise<string>;
  readonly schedule: (run: () => void, ms: number) => ReturnType<typeof setTimeout>;
  readonly cancel: (timer: ReturnType<typeof setTimeout>) => void;
};

export const HINT = 'Up to 20 seconds';

function browserVoice(): VoiceEnv {
  return {
    supported: typeof MediaRecorder !== 'undefined' && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia,
    microphone: () => navigator.mediaDevices.getUserMedia({ audio: true }),
    recorder: (stream) => new MediaRecorder(stream, { audioBitsPerSecond: 64_000 }),
    toUrl: (clip) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(clip);
    }),
    schedule: (run, ms) => setTimeout(run, ms),
    cancel: (timer) => clearTimeout(timer),
  };
}

export type Voice = {
  readonly state: () => VoiceState;
  readonly start: () => Promise<void>;
  readonly stop: () => void;
  readonly remove: () => void;
  /** Lets the microphone go and forgets the recording; nothing that lands later changes anything. */
  readonly close: () => void;
};

const letGo = (stream: MediaStream | null) => stream?.getTracks().forEach((track) => track.stop());

export function createVoice(show: (state: VoiceState) => void, kept: string | null = null, env: VoiceEnv = browserVoice()): Voice {
  let state: VoiceState = kept ? { at: 'ready', url: kept }
    : env.supported ? { at: 'idle', note: HINT }
    : { at: 'unsupported', note: 'Recording needs HTTPS (or this computer itself) and a browser that can record.' };
  let run = 0;                                 // the recording now going on; anything older is over
  let live: { recorder: MediaRecorder; stream: MediaStream; timer: ReturnType<typeof setTimeout> } | null = null;
  const set = (next: VoiceState) => { state = next; show(next); };

  function release() {
    if (!live) return;
    env.cancel(live.timer);
    letGo(live.stream);
    live = null;
  }

  async function start() {
    if (state.at !== 'idle') return;
    const mine = ++run;
    set({ at: 'asking' });
    let stream: MediaStream | null = null;
    try {
      stream = await env.microphone();
      if (run !== mine) { letGo(stream); return; }
      const recorder = env.recorder(stream);
      const parts: Blob[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size > 0) parts.push(event.data); };
      recorder.onerror = () => {
        if (run !== mine) return;
        run += 1;
        release();
        set({ at: 'idle', note: 'That recording did not work. Please try again.' });
      };
      recorder.onstop = () => {
        if (run !== mine) return;
        release();
        const clip = new Blob(parts, { type: recorder.mimeType || parts[0]?.type || 'audio/webm' });
        if (clip.size === 0) { set({ at: 'idle', note: 'Nothing was recorded. Please try again.' }); return; }
        if (clip.size > VOICE_BYTES) { set({ at: 'idle', note: 'That was too long to send. Try a shorter one.' }); return; }
        env.toUrl(clip).then(
          (url) => { if (run === mine) set({ at: 'ready', url }); },
          () => { if (run === mine) set({ at: 'idle', note: 'That recording did not work. Please try again.' }); },
        );
      };
      recorder.start();
      live = { recorder, stream, timer: env.schedule(stop, VOICE_MS) };
      set({ at: 'recording' });
    } catch {
      letGo(stream);
      if (run === mine) set({ at: 'idle', note: 'The microphone did not open. Allow it for this page and try again.' });
    }
  }

  function stop() {
    if (!live) return;
    const { recorder } = live;
    if (recorder.state !== 'inactive') recorder.stop();
    // The recorder hands over its last part and then says it stopped; the microphone is let go now, not then.
    release();
  }

  return {
    state: () => state,
    start,
    stop,
    remove() {
      run += 1;
      release();
      if (state.at !== 'unsupported') set({ at: 'idle', note: HINT });
    },
    close() {
      run += 1;
      const recorder = live?.recorder;
      release();
      if (recorder && recorder.state !== 'inactive') recorder.stop();
    },
  };
}

/** The bytes the server takes, from the recording as this page plays it. */
export function voiceData(state: VoiceState): string | null {
  return state.at === 'ready' ? state.url.slice(state.url.indexOf(',') + 1) : null;
}
