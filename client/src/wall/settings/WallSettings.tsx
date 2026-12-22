import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type PetCareBlock, type WallSettings, type WallSettingsAnswer } from '../../api.ts';
import { petCareId } from '../../../../shared/pet-care.ts';
import { useWallHold } from '../hold.ts';
import { Keyboard } from '../kit/Keyboard.tsx';
import { NumberPad } from '../kit/NumberPad.tsx';
import '../wall-settings.css';

/**
 * The wall's settings menu: a faint gear in the stage's bottom-right corner
 * opens a PIN pad, then the menu. The menu locks itself after two minutes with
 * no taps (the server holds the same clock), or when closed.
 *
 * Text is typed on the wall's own keyboard: a field is a button showing its
 * value, and tapping it opens the keyboard with that value. Nothing is saved
 * until a section's Save.
 */

export const IDLE_MS = 2 * 60_000;
const PING_MS = 30_000;

type Section = 'name' | 'pets' | 'servers' | 'tonight' | 'cards' | 'outside';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'name', label: 'House name' },
  { id: 'pets', label: 'Pet care' },
  { id: 'servers', label: 'Servers' },
  { id: 'tonight', label: 'New tonight' },
  { id: 'cards', label: 'Wall cards' },
  { id: 'outside', label: 'Outside' },
];

export const CARE_ICONS = ['🍖', '🦮', '💊', '💧', '🛁', '🦴', '🎾', '🧹', '✂️', '🐾'] as const;
export const PET_ICONS = ['🐶', '🐱', '🐾', '🐰', '🐦', '🐟'] as const;

/** The next icon after this one in the list (tap to cycle). */
export function nextIcon(list: readonly string[], current: string | null): string {
  const i = current ? list.indexOf(current) : -1;
  return list[(i + 1) % list.length]!;
}

/** Hours on the stepper: 1, 2, 3, 4, 6, 8, 12, 24, 48, 72, 168. */
export const EVERY_STEPS = [1, 2, 3, 4, 6, 8, 12, 24, 48, 72, 168] as const;
export function stepEvery(hours: number, dir: 1 | -1): number {
  const i = EVERY_STEPS.findIndex((h) => h >= hours);
  const at = i === -1 ? EVERY_STEPS.length - 1 : i;
  return EVERY_STEPS[Math.min(EVERY_STEPS.length - 1, Math.max(0, at + dir))]!;
}
export function everyWords(hours: number): string {
  if (hours % 24 === 0 && hours >= 24) return hours === 24 ? 'daily' : hours === 168 ? 'weekly' : `${hours / 24} days`;
  return `${hours} h`;
}

type Editing = { label: string; value: string; max: number; done: (value: string) => void } | null;

export function SettingsGear({ pin, house, care }: { pin: boolean | undefined; house?: string; care?: PetCareBlock }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="wall-settings-gear" aria-label="Settings" onClick={() => setOpen(true)}>
        <GearMark />
      </button>
      {open ? <SettingsLayer pin={pin} house={house} care={care} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** A gear: a toothed wheel with a hole, not rays. */
export function GearMark() {
  return (
    <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M10.3 2h3.4l.5 2.6c.6.2 1.2.5 1.7.9l2.5-.9 1.7 2.9-2 1.7c.1.6.1 1.3 0 1.9l2 1.7-1.7 2.9-2.5-.9c-.5.4-1.1.7-1.7.9L13.7 22h-3.4l-.5-2.6c-.6-.2-1.2-.5-1.7-.9l-2.5.9-1.7-2.9 2-1.7a6 6 0 0 1 0-1.9l-2-1.7 1.7-2.9 2.5.9c.5-.4 1.1-.7 1.7-.9L10.3 2ZM12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8Z"
      />
    </svg>
  );
}

/** The settings PIN has a variable length. Only an explicit tap submits an attempt. */
export function SettingsPinPad({ value, onChange, unlock, busy, note }: {
  value: string; onChange: (value: string) => void; unlock: () => void; busy: boolean; note: string;
}) {
  return (
    <>
      <NumberPad value={value} length={8} onChange={onChange} disabled={busy}
        heading="Settings PIN" note={note || 'Enter 4 to 8 digits, then tap Unlock.'} />
      <button type="button" className="wall-settings-btn is-go" disabled={busy || value.length < 4}
        onClick={unlock}>Unlock</button>
    </>
  );
}

function SettingsLayer({ pin, house, care, onClose }: { pin: boolean | undefined; house?: string; care?: PetCareBlock; onClose: () => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState<WallSettings>({});
  const [secrets, setSecrets] = useState<WallSettingsAnswer['secrets']>();
  const [section, setSection] = useState<Section>('name');
  const [editing, setEditing] = useState<Editing>(null);
  const [touched, setTouched] = useState(() => Date.now());
  const lastPing = useRef(0);
  useWallHold(true, 'settings', touched);

  const close = useCallback(() => {
    if (token) void api.panelSettings('lock', { token }).catch(() => {});
    onClose();
  }, [token, onClose]);

  // The idle lock: two minutes with no tap closes the menu.
  useEffect(() => {
    const timer = window.setTimeout(close, IDLE_MS - (Date.now() - touched));
    return () => window.clearTimeout(timer);
  }, [touched, close]);

  const activity = () => {
    const at = Date.now();
    setTouched(at);
    if (token && at - lastPing.current > PING_MS) {
      lastPing.current = at;
      void api.panelSettings('ping', { token }).catch(() => close());
    }
  };

  const unlock = async (value: string) => {
    setUnlocking(true);
    try {
      const answer = await api.panelSettings('unlock', { pin: value });
      if (answer.ok && answer.token) {
        lastPing.current = Date.now();
        const read = await api.panelSettings('read', { token: answer.token });
        setSaved(read.settings ?? {});
        setSecrets(read.secrets);
        setToken(answer.token);
        return;
      }
      setTyped('');
      setNote(answer.reason === 'resting' ? 'Too many wrong PINs. Try again in 5 minutes.' : 'That PIN is not right.');
    } catch {
      setTyped('');
      setNote('The house did not answer. Try again.');
    } finally {
      setUnlocking(false);
    }
  };

  const save = async (patch: WallSettings | Record<string, null>) => {
    if (!token) return;
    try {
      const answer = await api.panelSettings('save', { token, patch });
      setSaved(answer.settings ?? {});
      setNote('Saved');
    } catch {
      setNote('Not saved. The menu may have locked; open it again.');
    }
  };

  return (
    <div className="wall-settings-layer" onPointerDownCapture={activity}>
      <div className="wall-settings-scrim" onClick={close} />
      {!token ? (
        <div className="wall-settings-pin">
          {pin === false ? (
            <div className="wall-settings-nopin">
              <h2>Settings are not set up</h2>
              <p>Add BURROW_SETTINGS_PIN to .env (4 to 8 digits), then restart.</p>
              <button type="button" className="wall-settings-btn" onClick={close}>Close</button>
            </div>
          ) : (
            <SettingsPinPad value={typed} onChange={(v) => { setTyped(v); setNote(''); }}
              unlock={() => void unlock(typed)} busy={unlocking} note={note} />
          )}
        </div>
      ) : (
        <div className="wall-settings-sheet" role="dialog" aria-label="Settings">
          <nav className="wall-settings-nav">
            <h1>Settings</h1>
            {SECTIONS.map((s) => (
              <button key={s.id} type="button" aria-current={section === s.id ? 'page' : undefined}
                onClick={() => { setSection(s.id); setNote(''); setEditing(null); }}>{s.label}</button>
            ))}
            <span className="wall-settings-lockline">Locks after 2 min with no taps</span>
          </nav>
          <main className="wall-settings-main">
            <button type="button" className="wall-settings-close" aria-label="Close settings" onClick={close}><svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg></button>
            {section === 'name' ? <NameSection saved={saved} house={house} save={save} edit={setEditing} />
              : section === 'pets' ? <PetSection saved={saved} care={care} save={save} edit={setEditing} />
              : section === 'servers' ? <ServerSection saved={saved} save={save} edit={setEditing} />
              : section === 'tonight' ? <TonightSection saved={saved} secrets={secrets} save={save} edit={setEditing} />
              : section === 'outside' ? <OutsideSection saved={saved} save={save} />
              : <CardsSection saved={saved} save={save} />}
            {note ? <p className="wall-settings-note" role="status">{note}</p> : null}
          </main>
        </div>
      )}
      {editing ? <TypeOver editing={editing} close={() => setEditing(null)} /> : null}
    </div>
  );
}

/** The keyboard over the sheet's foot, with the field's name and its value above it. */
function TypeOver({ editing, close }: { editing: NonNullable<Editing>; close: () => void }) {
  const [value, setValue] = useState(editing.value);
  return (
    <div className="wall-settings-type">
      <div className="wall-settings-typed">
        <span>{editing.label}</span>
        <b>{value || ' '}</b>
        <button type="button" className="wall-settings-btn" onClick={close}>Cancel</button>
        <button type="button" className="wall-settings-btn is-go" onClick={() => { editing.done(value); close(); }}>Done</button>
      </div>
      <Keyboard value={value} onChange={setValue} max={editing.max} label={`Keyboard for ${editing.label}`} />
    </div>
  );
}

type SectionProps = { saved: WallSettings; save: (patch: WallSettings | Record<string, null>) => Promise<void>; edit: (e: Editing) => void };

function Field({ label, value, placeholder, max, edit, onDone }: { label: string; value: string; placeholder?: string; max: number; edit: SectionProps['edit']; onDone: (v: string) => void }) {
  return (
    <button type="button" className="wall-settings-field" data-empty={value ? undefined : 'true'}
      onClick={() => edit({ label, value, max, done: onDone })}>
      {value || placeholder || 'Tap to type'}
    </button>
  );
}

function Head({ title, sub }: { title: string; sub: string }) {
  return <><h2>{title}</h2><p className="wall-settings-sub">{sub}</p></>;
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="wall-settings-actions">{children}</div>;
}

function NameSection({ saved, house, save, edit }: SectionProps & { house?: string }) {
  const [name, setName] = useState(saved.house_name ?? house ?? '');
  return (
    <section>
      <Head title="House name" sub="The name at the top of the wall. FAMILY PORTAL stays under it." />
      <Field label="House name" value={name} max={24} edit={edit} onDone={setName} />
      <Actions>
        {saved.house_name ? <button type="button" className="wall-settings-btn" onClick={() => void save({ house_name: null })}>Use the config file's name</button> : null}
        <button type="button" className="wall-settings-btn is-go" disabled={!name.trim()} onClick={() => void save({ house_name: name.trim() })}>Save</button>
      </Actions>
    </section>
  );
}

type PetDraft = NonNullable<WallSettings['pets']>[number];

export function PetSection({ saved, care, save, edit }: SectionProps & { care?: PetCareBlock }) {
  // The card edits the first pet. Keep the other pets intact when replacing the setting.
  const pets = saved.pets ?? care?.pets.map((p) => ({
    id: p.id, name: p.name, icon: p.icon, care: p.items.map(({ id, label, icon, every_hours }) => ({ id, label, icon, every_hours })),
  })) ?? [];
  const [pet, setPet] = useState<PetDraft>(pets[0] ??
    { name: 'Buddy', icon: '🐶', care: [{ label: 'Fed', icon: '🍖', every_hours: 12 }, { label: 'Walk', icon: '🦮', every_hours: 6 }] });
  // Use the server-assigned IDs on subsequent edits in the same open menu.
  useEffect(() => { if (saved.pets?.[0]) setPet(saved.pets[0]); }, [saved.pets]);
  const ids = pet.care.map((item) => petCareId(item.id ?? item.label));
  const problem = !petCareId(pet.id ?? pet.name) || ids.includes('') ? 'Use a letter or number in each new name.'
    : new Set(ids).size !== ids.length ? 'Give each new button a different name.' : null;
  const setItem = (i: number, patch: Partial<PetDraft['care'][number]>) =>
    setPet({ ...pet, care: pet.care.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  return (
    <section>
      <Head title="Pet care" sub={problem ?? 'The buttons on the pet card. Each one turns red when it is due again.'} />
      <div className="wall-settings-row is-pet">
        <button type="button" className="wall-settings-icon" aria-label="Change the pet's icon" onClick={() => setPet({ ...pet, icon: nextIcon(PET_ICONS, pet.icon) })}>{pet.icon ?? '🐾'}</button>
        <Field label="Pet's name" value={pet.name} max={30} edit={edit} onDone={(name) => setPet({ ...pet, name })} />
      </div>
      <div className="wall-settings-colhead"><span>Icon</span><span>Button</span><span>Due every</span><span /></div>
      {pet.care.map((item, i) => (
        <div key={i} className="wall-settings-row">
          <button type="button" className="wall-settings-icon" aria-label={`Change ${item.label}'s icon`} onClick={() => setItem(i, { icon: nextIcon(CARE_ICONS, item.icon) })}>{item.icon ?? '•'}</button>
          <Field label="Button name" value={item.label} max={16} edit={edit} onDone={(label) => setItem(i, { label })} />
          <div className="wall-settings-step">
            <button type="button" aria-label="Less often" onClick={() => setItem(i, { every_hours: stepEvery(item.every_hours, -1) })}>−</button>
            <span>{everyWords(item.every_hours)}</span>
            <button type="button" aria-label="More often" onClick={() => setItem(i, { every_hours: stepEvery(item.every_hours, 1) })}>+</button>
          </div>
          <button type="button" className="wall-settings-del" onClick={() => setPet({ ...pet, care: pet.care.filter((_, j) => j !== i) })}>Delete</button>
        </div>
      ))}
      {pet.care.length < 4 ? (
        <button type="button" className="wall-settings-add" onClick={() => setPet({ ...pet, care: [...pet.care, { label: 'Meds', icon: '💊', every_hours: 24 }] })}>+ Add a button</button>
      ) : null}
      <Actions>
        <button type="button" className="wall-settings-btn is-go" disabled={!!problem || !pet.name.trim() || pet.care.length === 0 || pet.care.some((c) => !c.label.trim())}
          onClick={() => void save({ pets: [pet, ...pets.slice(1)] })}>Save</button>
      </Actions>
    </section>
  );
}

function ServerSection({ saved, save, edit }: SectionProps) {
  const [list, setList] = useState(saved.health_checks ?? []);
  const set = (i: number, patch: Partial<{ name: string; url: string }>) => setList(list.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <section>
      <Head title="Servers" sub="A red pill shows at the top of the wall while one of these stops answering." />
      <div className="wall-settings-colhead is-servers"><span>Name</span><span>Address</span><span /></div>
      {list.map((c, i) => (
        <div key={i} className="wall-settings-row is-server">
          <Field label="Server name" value={c.name} max={20} edit={edit} onDone={(name) => set(i, { name })} />
          <Field label="Server address" value={c.url} placeholder="Tap to type the address" max={120} edit={edit} onDone={(url) => set(i, { url })} />
          <button type="button" className="wall-settings-del" onClick={() => setList(list.filter((_, j) => j !== i))}>Delete</button>
        </div>
      ))}
      {list.length < 8 ? <button type="button" className="wall-settings-add" onClick={() => setList([...list, { name: '', url: '' }])}>+ Add a server</button> : null}
      <Actions>
        {saved.health_checks ? <button type="button" className="wall-settings-btn" onClick={() => void save({ health_checks: null })}>Use .env</button> : null}
        <button type="button" className="wall-settings-btn is-go" disabled={list.some((c) => !c.name.trim() || !/^https?:\/\/.+/i.test(c.url))}
          onClick={() => void save({ health_checks: list })}>Save</button>
      </Actions>
    </section>
  );
}

function TonightSection({ saved, secrets, save, edit }: SectionProps & { secrets: WallSettingsAnswer['secrets'] }) {
  const [sonarr, setSonarr] = useState(saved.sonarr_url ?? '');
  const [radarr, setRadarr] = useState(saved.radarr_url ?? '');
  const key = (on: boolean | undefined) => <span className="wall-settings-key" data-on={on ? 'true' : 'false'}>{on ? 'API key set in .env' : 'No API key in .env'}</span>;
  return (
    <section>
      <Head title="New tonight" sub="Sonarr and Radarr addresses. The API keys stay in .env and are never shown here." />
      <div className="wall-settings-row is-arr"><b>Sonarr</b><Field label="Sonarr address" value={sonarr} placeholder="Sonarr address and port" max={120} edit={edit} onDone={setSonarr} />{key(secrets?.sonarr_key)}</div>
      <div className="wall-settings-row is-arr"><b>Radarr</b><Field label="Radarr address" value={radarr} placeholder="Radarr address and port" max={120} edit={edit} onDone={setRadarr} />{key(secrets?.radarr_key)}</div>
      <Actions>
        <button type="button" className="wall-settings-btn is-go"
          onClick={() => void save({ sonarr_url: sonarr.trim() ? sonarr.trim() : null, radarr_url: radarr.trim() ? radarr.trim() : null } as Record<string, null>)}>Save</button>
      </Actions>
    </section>
  );
}

function Toggle({ on, label, sub, flip }: { on: boolean; label: string; sub: string; flip: () => void }) {
  return (
    <button type="button" className="wall-settings-toggle" aria-pressed={on} onClick={flip}>
      <span className="wall-settings-switch" aria-hidden="true"><span /></span>
      <span><b>{label}</b><small>{sub}</small></span>
    </button>
  );
}

function CardsSection({ saved, save }: Omit<SectionProps, 'edit'>) {
  return (
    <section>
      <Head title="Wall cards" sub="What the home wall shows. Changes show on the next refresh, within a minute." />
      <Toggle on={saved.wall_adult_tasks === true} label="Grown-ups on the Tasks card" sub="Grown-ups show up when they have a task today."
        flip={() => void save({ wall_adult_tasks: !(saved.wall_adult_tasks === true) })} />
      <Toggle on={saved.wall_verse === true} label="Verse card instead of pet care" sub="Hides the pet and New tonight card."
        flip={() => void save({ wall_verse: !(saved.wall_verse === true) })} />
      <Toggle on={saved.holiday_looks !== false} label="Holiday looks" sub="Christmas, Halloween, Fourth of July and more change the colors on their dates."
        flip={() => void save({ holiday_looks: saved.holiday_looks === false })} />
    </section>
  );
}

/** How finely the sky is drawn (docs/LIVE-HOUSE.md). */
const QUALITIES = [{ id: 'auto', label: 'Auto' }, { id: 'low', label: 'Low' }, { id: 'medium', label: 'Medium' }] as const;

export function OutsideSection({ saved, save }: Omit<SectionProps, 'edit'>) {
  const { outside_page: page = false, outside_board: board = false, outside_rest: rest = false, outside_motion: motion = true, outside_quality: quality = 'auto' } = saved;
  return (
    <section>
      <Head title="Outside" sub="The house in the real weather. All of it starts off." />
      <Toggle on={page} label="Outside page" sub="A second page in THE HOUSE. Touching the weather at the top opens it too."
        flip={() => void save({ outside_page: !page })} />
      <Toggle on={board} label="Weather behind the home board" sub="A quiet sky behind the cards."
        flip={() => void save({ outside_board: !board })} />
      <Toggle on={rest} label="Outside as the resting screen" sub="The house, a big clock and the forecast, in place of the newspaper."
        flip={() => void save({ outside_rest: !rest })} />
      <Toggle on={motion} label="Moving weather" sub="Off draws a still picture. The wall also stops by itself when it runs slow."
        flip={() => void save({ outside_motion: !motion })} />
      <div className="wall-settings-choice" role="group" aria-label="Picture quality">
        <span><b>Picture quality</b><small>Auto starts low and steps down if the wall falls behind.</small></span>
        {QUALITIES.map(({ id, label }) => (
          <button key={id} type="button" className="wall-settings-btn" aria-pressed={quality === id} onClick={() => void save({ outside_quality: id })}>{label}</button>
        ))}
      </div>
    </section>
  );
}
