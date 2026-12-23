import { decorVisit } from '../holidays/HolidayDecor.tsx';
import { useState } from 'react';
import { api, type PetCareBlock, type PetCareItem, type TonightBlock, type TonightItem } from '../../api.ts';
import { houseClock } from './header.ts';

/**
 * The house card: the pet's care buttons (tap = done now; tap again within ten
 * minutes = take it back) and "New tonight" from Sonarr/Radarr. A house that set
 * up neither reads one line saying where to do so.
 */
const clock = (iso: string) => { const c = houseClock(new Date(iso)); return `${c.time} ${c.half}`; };

export type CareState = { state: 'done' | 'due' | 'never'; line: string };

/** What a care button says at `now`. */
export function careState(item: PetCareItem, now: Date): CareState {
  if (!item.last_at || !item.due_at) return { state: 'never', line: 'not yet' };
  const late = now.getTime() - Date.parse(item.due_at);
  if (late < 0) return { state: 'done', line: clock(item.last_at) };
  const hours = Math.floor(late / 3_600_000);
  return { state: 'due', line: hours < 1 ? 'due now' : `due ${hours} h ago` };
}

/** One "New tonight" row's left word: the air time, or "ready". */
export function tonightWhen(item: TonightItem): string {
  if (item.ready) return 'ready';
  return item.at ? clock(item.at).replace(':00 ', ' ') : 'today';
}

export function HouseCard({ care, tonight, now, reload }: {
  care: PetCareBlock | undefined;
  tonight: TonightBlock | undefined;
  now: Date;
  reload?: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const pet = care?.pets[0];
  const rows = tonight?.items.slice(0, pet ? 2 : 5) ?? [];
  const tap = async (item: PetCareItem) => {
    if (!pet || busy) return;
    const key = `${pet.id}/${item.id}`;
    setBusy(key);
    try {
      if (item.undo_id) await api.panelPetCareUndo(item.undo_id);
      else {
        // The dog trots across the foot of the wall when its walk is marked.
        if (/walk/i.test(item.label) || item.id === 'walk') decorVisit('dog');
        await api.panelPetCare(pet.id, item.id);
      }
    } catch { /* the next read shows the truth */ }
    setBusy(null);
    reload?.();
  };
  return (
    <section className="wall-card wall-house-card" data-wall-card="house" data-pet={pet ? 'true' : 'false'} aria-label={pet ? pet.name : tonight ? 'New tonight' : 'The house'}>
      {pet ? (
        <>
          <h2 className="wall-label">{pet.name} <em>today</em></h2>
          <div className="wall-care" style={{ gridTemplateColumns: `repeat(${pet.items.length}, 1fr)` }}>
            {pet.items.map((item) => {
              const s = careState(item, now);
              return (
                <button key={item.id} type="button" className="wall-care-btn" data-state={s.state}
                  data-busy={busy === `${pet.id}/${item.id}` ? 'true' : undefined}
                  onClick={() => { void tap(item); }}>
                  <span className="wall-care-label">{item.icon ? <span aria-hidden="true">{item.icon} </span> : null}{item.label}</span>
                  <small>{item.undo_id ? `${s.line} · tap to undo` : s.line}</small>
                </button>
              );
            })}
          </div>
        </>
      ) : null}
      {tonight ? (
        <div className="wall-tonight" data-alone={pet ? undefined : 'true'}>
          <h2 className="wall-label">New tonight</h2>
          {rows.length
            ? rows.map((item, i) => (
              <p key={i} className="wall-tonight-row">
                <b>{tonightWhen(item)}</b>
                <span>{item.title}{item.sub ? ` · ${item.sub}` : ''}</span>
              </p>
            ))
            : <p className="wall-tonight-row wall-tonight-none"><span>Nothing new today</span></p>}
        </div>
      ) : null}
      {!pet && !tonight ? (
        <>
          <h2 className="wall-label">The house</h2>
          <p className="wall-house-none">Add a pet or your TV shows, and they show here.</p>
        </>
      ) : null}
    </section>
  );
}
