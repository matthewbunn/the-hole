/**
 * The map builder: every device Home Assistant has, listed beside the floor map. Drag one onto a room and
 * press Save, and that is where it stays (docs/MAP-BUILDER.md). Nothing is sent before Save. The draft is
 * kept while the app is open, so a look at another page does not lose it.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { api, isRefusal, type MapBuilderPayload } from '../../api.ts';
import { MAP_PLAN } from '../../../../server/modules/map/plan.ts';
import { HousePlanArt } from '../HousePlanArt.tsx';
import { houseCanvasStyle } from '../map-house.ts';
import {
  OPEN_AT_FIRST, WHAT_IT_DOES, afterSave, builderBox, builderRooms, canvasPoint, groupsOf, marksOf, patchesOf, roomMiddle, spotAt, stepped,
  type Change, type Draft, type Floor, type GroupId, type Kind, type Mark, type Spot,
} from './draft.ts';
import { KindDot } from './glyph.tsx';
import './map-builder.css';

/** This tab's unsaved draft, by who made it. Memory only: gone with a reload, and the browser asks before one. */
let held: { person: string; draft: Draft } | null = null;

type Drag = { id: string; kind: Kind; name: string; pointer: number; fromMap: boolean; startX: number; startY: number; x: number; y: number; moved: boolean; spot: Spot | null };
/** A finger or a mouse that moved less than this pressed; it did not drag. */
const DRAG_FROM = 5;
const said = (error: unknown) => (error instanceof Error ? error.message : 'Hearth did not answer.');

export function MapBuilder({ person, go }: { person: string; go: (path: string) => void }) {
  const [data, setData] = useState<MapBuilderPayload | null>(null);
  const [draft, setDraft] = useState<Draft>(() => (held?.person === person ? held.draft : {}));
  const [undo, setUndo] = useState<Draft[]>([]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ReadonlySet<GroupId>>(() => new Set(OPEN_AT_FIRST));
  const [picked, setPicked] = useState<string | null>(null);
  const [floor, setFloor] = useState<Floor>(1);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [notice, setNotice] = useState('');
  const plan = useRef<HTMLDivElement>(null);
  const tray = useRef<HTMLElement>(null);
  const dragging = useRef<Drag | null>(null);
  const dropped = useRef(false);
  /** Saves so far: a read of the house sent before the last one is old news. */
  const saves = useRef(0);

  useEffect(() => {
    let live = true;
    const read = async () => {
      const since = saves.current;
      const next = await api.mapBuilder();
      if (live && since === saves.current) setData(next);
      return next;
    };
    void (async () => {
      try {
        const first = await read();
        if (!first.house.connected) return;
        // devices added to Home Assistant since the last visit
        try {
          await api.refreshMapMapping();
          if (live) await read();
        } catch { if (live) setNotice('Home Assistant did not answer, so this list may be old.'); }
      } catch (error) {
        if (live) setNotice(said(error));
        if (live && isRefusal(error)) setData(null);
      }
    })();
    return () => { live = false; };
  }, []);

  const marks = useMemo(() => (data ? marksOf(data.devices, draft) : []), [data, draft]);
  const patches = useMemo(() => (data ? patchesOf(data.devices, draft) : []), [data, draft]);
  const minor = useMemo(() => new Set(data?.house.minor), [data]);
  const rooms = useMemo(() => (data ? builderRooms(data) : {}), [data]);
  const roomNames = useMemo(() => new Map(data?.floors.flatMap((one) => one.rooms.map((room) => [room.id, room.label] as const))), [data]);
  const changed = patches.length;
  const sample = data?.house.sample === true;

  useEffect(() => {
    held = Object.keys(draft).length ? { person, draft } : null;
  }, [draft, person]);
  useEffect(() => {
    if (!changed) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [changed]);

  const change = useCallback((id: string, next: Change) => {
    setUndo((past) => [...past.slice(-99), draft]);
    setDraft({ ...draft, [id]: { ...draft[id], ...next } });
    setNotice('');
  }, [draft]);

  function pointed(x: number, y: number): Spot | null {
    const bounds = plan.current?.getBoundingClientRect();
    if (!bounds || !data) return null;
    // the list lies over nothing of the plan, but a drop on it is never a drop on the map
    if (overTray(x, y)) return null;
    return spotAt(rooms, floor, canvasPoint(bounds, builderBox(data), x, y));
  }
  function overTray(x: number, y: number): boolean {
    const box = tray.current?.getBoundingClientRect();
    return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  }

  function begin(event: ReactPointerEvent<HTMLElement>, mark: Mark, fromMap: boolean) {
    if (event.button !== 0 || dragging.current) return;
    // on a touch screen a row scrolls the list; its icon is the handle
    if (!fromMap && event.pointerType !== 'mouse' && !(event.target as Element).closest('.mb-dot')) return;
    const { clientX: x, clientY: y, pointerId } = event;
    dragging.current = { id: mark.device.entity_id, kind: mark.device.kind, name: mark.name, pointer: pointerId, fromMap, startX: x, startY: y, x, y, moved: false, spot: mark.spot };
    dropped.current = false;
    try { event.currentTarget.setPointerCapture(pointerId); } catch { /* moves still arrive while the pointer is over the page */ }
  }
  function move(event: ReactPointerEvent<HTMLElement>) {
    const now = dragging.current;
    if (!now || now.pointer !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    if (!now.moved && Math.hypot(x - now.startX, y - now.startY) < DRAG_FROM) return;
    event.preventDefault();
    dragging.current = { ...now, x, y, moved: true, spot: pointed(x, y) };
    setDrag(dragging.current);
  }
  function end(event: ReactPointerEvent<HTMLElement>, keep: boolean) {
    const now = dragging.current;
    if (!now || now.pointer !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    dragging.current = null;
    setDrag(null);
    if (!now.moved) return;
    dropped.current = true; // the click that follows is this drag's, not a press
    setTimeout(() => { dropped.current = false; }, 0);
    if (!keep) return;
    const spot = pointed(x, y);
    if (spot) { change(now.id, { spot }); setPicked(now.id); }
    else if (now.fromMap && overTray(x, y)) change(now.id, { spot: null });
    else setNotice(`Let go of ${now.name} inside a room to put it there.`);
  }
  const grip = (mark: Mark, fromMap: boolean) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => begin(event, mark, fromMap),
    onPointerMove: move,
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => end(event, true),
    onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => end(event, false),
    onLostPointerCapture: (event: ReactPointerEvent<HTMLElement>) => end(event, false),
  });

  function pick(mark: Mark) {
    if (dropped.current) { dropped.current = false; return; }
    const id = mark.device.entity_id;
    setPicked((now) => (now === id ? null : id));
    if (mark.spot) setFloor(mark.spot.floor);
  }
  function keyed(event: KeyboardEvent<HTMLElement>, mark: Mark) {
    if (!mark.spot) return;
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); change(mark.device.entity_id, { spot: null }); return; }
    if (!event.key.startsWith('Arrow')) return;
    event.preventDefault();
    const next = stepped(rooms, mark.spot, event.key, event.shiftKey);
    if (next) { change(mark.device.entity_id, { spot: next }); setPicked(mark.device.entity_id); }
  }
  function pressPlan(x: number, y: number) {
    if (dropped.current) { dropped.current = false; return; }
    const spot = chosen && !chosen.spot ? pointed(x, y) : null;
    if (chosen && spot) change(chosen.device.entity_id, { spot });
    else setPicked(null);
  }
  function takeBack() {
    const last = undo.at(-1);
    if (!last) return;
    setDraft(last);
    setUndo(undo.slice(0, -1));
  }

  async function save(): Promise<boolean> {
    if (!changed || saving || sample) return false;
    const sent = draft;
    setSaving(true);
    setNotice('');
    try {
      const { devices } = await api.saveMapBuilder(patches);
      saves.current += 1;
      const fresh = new Map(devices.map((device) => [device.entity_id, device]));
      setData((now) => now && { ...now, devices: now.devices.map((device) => fresh.get(device.entity_id) ?? device) });
      setDraft((now) => afterSave(now, sent));
      setUndo([]);
      setPicked(null);
      setNotice('Saved. This is your map now.');
      return true;
    } catch (error) {
      setNotice(`Not saved. ${said(error)}`);
      return false;
    } finally { setSaving(false); }
  }
  function leave() {
    held = null;
    setDraft({});
    go('/map');
  }

  const chosen = marks.find(({ device }) => device.entity_id === picked) ?? null;
  const groups = data ? groupsOf(marks, minor, data.house.areas, query) : [];
  const status = saving ? 'Saving…' : changed ? `${changed} change${changed === 1 ? '' : 's'} not saved` : '';

  return (
    <main className="mb" data-dragging={drag ? 'true' : undefined}>
      <header className="mb-bar">
        <button type="button" className="mb-button" onClick={() => (changed && !sample ? setLeaving(true) : leave())}>Back</button>
        <h1>Map builder</h1>
        <p className="mb-status" role="status">{status}</p>
        <button type="button" className="mb-button" disabled={!undo.length || saving} onClick={takeBack}>Undo</button>
        <button type="button" className="mb-button is-main" disabled={!changed || saving || sample} onClick={() => void save()}>Save</button>
      </header>

      <section className="mb-tray" ref={tray} aria-label="Devices">
        <div className="mb-find">
          <input type="search" aria-label="Find a device" placeholder="Find a device" value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
        </div>
        <div className="mb-list">
          {sample ? <p className="mb-word">These are sample devices. Connect Home Assistant and yours are listed here.</p> : null}
          {data && !sample && !data.house.connected ? <p className="mb-word">Home Assistant is not connected, so this list may be old.</p> : null}
          {groups.map((group) => {
            const shown = query.trim() !== '' || open.has(group.id);
            return (
              <div key={group.id}>
                <button type="button" className="mb-group" aria-expanded={shown} onClick={() => setOpen((now) => {
                  const next = new Set(now);
                  if (!next.delete(group.id)) next.add(group.id);
                  return next;
                })}>{group.title}<span>{group.marks.length}</span></button>
                {shown ? group.marks.map((mark) => {
                  const id = mark.device.entity_id;
                  const where = mark.spot ? roomNames.get(mark.spot.room) : data?.house.areas[id];
                  return (
                    <button key={id} type="button" className="mb-row" data-device={id} data-placed={mark.spot ? 'true' : undefined} aria-pressed={picked === id}
                      title={id} onClick={() => pick(mark)} {...grip(mark, false)}>
                      <KindDot kind={mark.device.kind} />
                      <span className="mb-names"><b>{mark.name}</b><small>{where ?? 'No room yet'}</small></span>
                      {mark.spot ? <em>On the map</em> : null}
                    </button>
                  );
                }) : null}
              </div>
            );
          })}
          {data && !groups.length ? <p className="mb-word">{query ? 'Nothing has that name.' : 'Home Assistant has no devices for the map yet.'}</p> : null}
        </div>
      </section>

      <section className="mb-map" aria-label="Floor map">
        {data ? (
          <div className="mb-fit" style={{ '--mb-ratio': builderBox(data).w / builderBox(data).h } as React.CSSProperties}>
            <div className="mb-plan" ref={plan} data-placing={chosen && !chosen.spot ? 'true' : undefined} onClick={(event) => { if (!(event.target as Element).closest('.mb-mark')) pressPlan(event.clientX, event.clientY); }}>
              <div className="mb-canvas" style={houseCanvasStyle(MAP_PLAN.canvas, builderBox(data))}>
                {data.plan ? <HousePlanArt plan={data.plan} label="Your floor map" /> : <img src={MAP_PLAN.floors[floor].image} alt={floor === 1 ? 'First floor' : 'Second floor'} draggable={false} />}
                <svg className="mb-rooms" viewBox={`0 0 ${MAP_PLAN.canvas.width} ${MAP_PLAN.canvas.height}`} aria-hidden="true">
                  {Object.entries(rooms).filter(([, room]) => room.floor === floor).map(([id, room]) => (
                    <g key={id}>
                      <polygon data-over={drag?.spot?.room === id ? 'true' : undefined} points={room.polygon.map((p) => `${p.x},${p.y}`).join(' ')} />
                      <text x={room.center.x} y={room.center.y}>{roomNames.get(id)}</text>
                    </g>
                  ))}
                </svg>
                {marks.filter(({ spot }) => spot?.floor === floor).map((mark) => {
                  const id = mark.device.entity_id;
                  return (
                    <button key={id} type="button" className="mb-mark" data-mark={id} data-new={mark.moved ? 'true' : undefined} data-lifted={drag?.id === id ? 'true' : undefined} aria-pressed={picked === id}
                      aria-label={`${mark.name}, ${roomNames.get(mark.spot!.room) ?? ''}. Arrow keys move it, Delete takes it off the map.`}
                      style={{ left: `${mark.spot!.x}%`, top: `${mark.spot!.y}%` }} onClick={() => pick(mark)} onKeyDown={(event) => keyed(event, mark)} {...grip(mark, true)}>
                      <KindDot kind={mark.device.kind} /><span className="mb-tag">{mark.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : <p className="mb-word">{notice || 'Opening your map…'}</p>}
        {data && !data.plan ? (
          <div className="mb-floors" role="group" aria-label="Floor">
            {([1, 2] as const).map((one) => <button key={one} type="button" className="mb-button is-card" aria-pressed={floor === one} onClick={() => setFloor(one)}>{one === 1 ? 'First floor' : 'Second floor'}</button>)}
          </div>
        ) : null}
        {chosen && !drag ? <Picked key={chosen.device.entity_id} mark={chosen} rooms={[...roomNames]} onName={(name) => change(chosen.device.entity_id, { name })}
          onRoom={(id) => { const spot = roomMiddle(rooms, id); if (spot) { change(chosen.device.entity_id, { spot }); setFloor(spot.floor); } }}
          onOff={() => change(chosen.device.entity_id, { spot: null })} onClose={() => setPicked(null)} /> : null}
        {data && notice ? <p className="mb-notice" role="status">{notice}</p> : null}
      </section>

      {drag ? (
        <div className="mb-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          <KindDot kind={drag.kind} /><span>{drag.spot ? roomNames.get(drag.spot.room) : drag.name}</span>
        </div>
      ) : null}
      {leaving ? (
        <div className="mb-ask" role="dialog" aria-modal="true" aria-label="Save before you go?" onKeyDown={(event) => { if (event.key === 'Escape') setLeaving(false); }}>
          <div>
            <h2>Save before you go?</h2>
            <p>{status}.</p>
            <button type="button" className="mb-button is-main" autoFocus disabled={saving} onClick={() => void save().then((ok) => (ok ? leave() : setLeaving(false)))}>Save</button>
            <button type="button" className="mb-button is-card" disabled={saving} onClick={leave}>Leave without saving</button>
            <button type="button" className="mb-button is-card" disabled={saving} onClick={() => setLeaving(false)}>Keep building</button>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function Picked({ mark, rooms, onName, onRoom, onOff, onClose }: {
  mark: Mark; rooms: readonly (readonly [string, string])[];
  onName: (name: string) => void; onRoom: (id: string) => void; onOff: () => void; onClose: () => void;
}) {
  const [name, setName] = useState(mark.name);
  const keep = () => { const next = name.trim(); if (next && next !== mark.name) onName(next); else setName(mark.name); };
  return (
    <form className="mb-picked" aria-label={mark.name} onSubmit={(event) => { event.preventDefault(); keep(); }}>
      <button type="button" className="mb-close" aria-label="Close" onClick={onClose}>×</button>
      <label>Name<input value={name} maxLength={60} onChange={(event) => setName(event.currentTarget.value)} onBlur={keep} /></label>
      <label>Room
        <select value={mark.spot?.room ?? ''} onChange={(event) => { const id = event.currentTarget.value; if (id) onRoom(id); }}>
          {mark.spot ? null : <option value="">Tap the map, or pick</option>}
          {rooms.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <p>{WHAT_IT_DOES[mark.device.kind]}</p>
      {mark.spot ? <button type="button" className="mb-button is-card" onClick={onOff}>Take off the map</button> : null}
    </form>
  );
}
