/**
 * Holiday decorations on the home board, on top of the season's colours
 * (server/modules/map/holidays.ts picks the season; schedule.ts says what each
 * one draws and when its visitors come by).
 *
 *   HolidaySky     drifting pieces on the ground, behind the cards
 *   HolidayOver    card trim, the greeting ribbon, the day's hidden find, visitors and bursts (z-index 30:
 *                  over the cards, under the health pill, the gear, the Daily Burrow, Pat and the timers)
 *   HolidayMotif   the picture beside the house name; tap it for a burst
 *
 * Everything here is a picture (pointer-events: none) except the motif and the
 * hidden find, which are 64x64 buttons. Motion is transform and opacity only,
 * and none of it runs under prefers-reduced-motion.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { SeasonName } from '../../../../shared/christmas.ts';
import { houseTimeZone } from '../home/header.ts';
import { WALL_CARDS } from '../home/places.ts';
import { MotifSvg } from './motifs.tsx';
import './wall-holidays.css';
import { LOOKS, findSpot, greetingFor, houseParts, pieceCount, seeded, visitorDue, type Motif, type Visitor } from './schedule.ts';

/* ---------- the little bus: the header, the dog card and the clock ask for visitors and bursts ---------- */

type DecorEvent = { kind: 'visit'; visitor: Visitor } | { kind: 'burst'; motif: Motif; x: number; y: number };
const bus = new EventTarget();

export function decorVisit(visitor: Visitor): void {
  bus.dispatchEvent(new CustomEvent<DecorEvent>('decor', { detail: { kind: 'visit', visitor } }));
}

export function decorBurst(motif: Motif, x: number, y: number): void {
  bus.dispatchEvent(new CustomEvent<DecorEvent>('decor', { detail: { kind: 'burst', motif, x, y } }));
}

/** Where an element's centre sits on the 1920x1080 stage, whatever the stage's scale. */
export function stagePoint(el: Element): { x: number; y: number } {
  const stage = el.closest('.wall');
  const r = el.getBoundingClientRect();
  if (!stage) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  const s = stage.getBoundingClientRect();
  const scale = s.width / 1920 || 1;
  return { x: (r.left + r.width / 2 - s.left) / scale, y: (r.top + r.height / 2 - s.top) / scale };
}

export const HolidaySeason = createContext<SeasonName>('base');

/** One-colour pieces that take a different season colour each (the rest keep their own colours). */
const TINTED = new Set<Motif>(['heart', 'sparkle', 'leaf', 'star', 'confetti', 'blossom']);
const tint = (m: Motif) => (TINTED.has(m) ? 'true' : undefined);

/* ---------- behind the cards ---------- */

export function HolidaySky({ season, now }: { season: SeasonName; now: Date }) {
  const look = LOOKS[season];
  const parts = houseParts(now, houseTimeZone());
  const count = pieceCount(season, parts);
  const pieces = useMemo(() => {
    if (!look) return [];
    const rnd = seeded(season.length * 977 + count);
    return Array.from({ length: count }, (_, i) => {
      const size = 16 + rnd() * 24;
      const dur = look.drift === 'cross' ? 22 + rnd() * 18 : look.drift === 'twinkle' ? 3 + rnd() * 4 : 16 + rnd() * 16;
      return {
        motif: look.pieces[i % look.pieces.length]!,
        style: {
          '--x': `${Math.round(rnd() * 1900)}px`,
          '--y': `${Math.round(rnd() * 1040)}px`,
          '--s': `${Math.round(size)}px`,
          '--o': (0.3 + rnd() * 0.45).toFixed(2),
          '--dur': `${dur.toFixed(1)}s`,
          '--delay': `${(-rnd() * dur).toFixed(1)}s`,
          '--sway': `${Math.round(-60 + rnd() * 120)}px`,
          '--spin': `${Math.round(-200 + rnd() * 400)}deg`,
          '--tint': `var(--deco-${1 + (i % 3)})`,
        } as CSSProperties,
      };
    });
  }, [look, season, count]);
  if (!look) return null;
  return (
    <div className="hol-sky" data-drift={look.drift} aria-hidden="true">
      {pieces.map((p, i) => (
        <i key={i} className="hol-piece" data-tint={tint(p.motif)} style={p.style}>
          {p.motif === 'confetti' ? <b className="hol-bit" /> : <MotifSvg motif={p.motif} />}
        </i>
      ))}
    </div>
  );
}

/* ---------- beside the house name ---------- */

export function HolidayMotif() {
  const season = useContext(HolidaySeason);
  const look = LOOKS[season];
  if (!look) return null;
  return (
    <button type="button" className="hol-motif" aria-label="Holiday decoration"
      onClick={(e) => { e.stopPropagation(); const at = stagePoint(e.currentTarget); decorBurst(look.burst, at.x, at.y); }}>
      <MotifSvg motif={look.motif} />
    </button>
  );
}

/* ---------- over the cards ---------- */

type Live = { id: number; ev: DecorEvent; until: number };
const VISIT_MS: Record<Visitor, number> = {
  sleigh: 15_000, ghost: 11_000, turkey: 18_000, bunny: 14_000, dog: 12_000,
  rainbow: 12_000, fireworks: 6_000, confetti: 6_500, hearts: 7_000,
};

function dayKey(p: { y: number; m: number; d: number }): string {
  return `hearth-found-${p.y}-${p.m}-${p.d}`;
}

function foundToday(key: string): boolean {
  try { return window.localStorage.getItem(key) === '1'; } catch { return false; }
}

export function HolidayOver({ season, now }: { season: SeasonName; now: Date }) {
  const look = LOOKS[season];
  const parts = houseParts(now, houseTimeZone());
  const greeting = greetingFor(season, parts);
  const [live, setLive] = useState<Live[]>([]);
  const next = useRef(1);
  const [cheer, setCheer] = useState<string | null>(null);
  const key = dayKey(parts);
  const [found, setFound] = useState(() => foundToday(key));
  useEffect(() => { setFound(foundToday(key)); }, [key]);

  // Visitors and bursts asked for by the header, the dog card or the clock below.
  useEffect(() => {
    const on = (e: Event) => {
      const ev = (e as CustomEvent<DecorEvent>).detail;
      const ms = ev.kind === 'visit' ? VISIT_MS[ev.visitor] : 2_600;
      const id = next.current++;
      setLive((all) => [...all.filter((l) => l.until > Date.now()).slice(-6), { id, ev, until: Date.now() + ms }]);
      window.setTimeout(() => setLive((all) => all.filter((l) => l.id !== id)), ms);
    };
    bus.addEventListener('decor', on);
    return () => bus.removeEventListener('decor', on);
  }, []);

  // The clock: once a minute, ask the schedule who is due.
  const minute = `${parts.y}-${parts.m}-${parts.d}-${parts.h}-${parts.min}`;
  const lastMinute = useRef(minute);
  useEffect(() => {
    if (lastMinute.current === minute) return;
    lastMinute.current = minute;
    for (const v of visitorDue(season, parts)) decorVisit(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minute, season]);

  useEffect(() => {
    if (!cheer) return;
    const t = window.setTimeout(() => setCheer(null), 4_000);
    return () => window.clearTimeout(t);
  }, [cheer]);

  const spot = findSpot(parts);
  const ribbon = cheer ?? greeting;
  return (
    <div className="hol-over" data-season={season} aria-hidden={look ? undefined : 'true'}>
      {look?.trim === 'corner' && look.corner ? <Corners motif={look.corner} /> : null}
      {look?.trim === 'bunting' ? <div className="hol-bunting">{Array.from({ length: 48 }, (_, i) => <b key={i} />)}</div> : null}
      {look?.trim === 'streamers' ? <div className="hol-streamers">{Array.from({ length: 24 }, (_, i) => <b key={i} />)}</div> : null}
      {ribbon ? <div className="hol-ribbon" data-cheer={cheer ? 'true' : undefined}>{ribbon}</div> : null}
      {look && !found ? (
        <button type="button" className="hol-find" aria-label="Something hidden"
          style={{ left: spot.left, top: spot.top, '--tilt': `${spot.tilt}deg` } as CSSProperties}
          onClick={(e) => {
            const at = stagePoint(e.currentTarget);
            try { window.localStorage.setItem(key, '1'); } catch { /* found for this visit only */ }
            setFound(true);
            setCheer('You found it');
            decorBurst(look.burst, at.x, at.y);
            decorVisit(look.found);
          }}>
          <MotifSvg motif={look.find} />
        </button>
      ) : null}
      {live.map((l) => (l.ev.kind === 'burst'
        ? <Burst key={l.id} motif={l.ev.motif} x={l.ev.x} y={l.ev.y} seed={l.id} />
        : <VisitorView key={l.id} visitor={l.ev.visitor} seed={l.id} />))}
    </div>
  );
}

function Corners({ motif }: { motif: Motif }) {
  if (motif === 'web') {
    // Cobwebs hang in each card's top right corner, inside its frame.
    const cards = [WALL_CARDS.today, WALL_CARDS.music, WALL_CARDS.tasks, WALL_CARDS.verse];
    return <>{cards.map((c, i) => <i key={i} className="hol-corner hol-web" style={{ left: c.left + c.width - 86, top: c.top }}><MotifSvg motif="web" /></i>)}</>;
  }
  const spots = [
    { left: WALL_CARDS.today.left + WALL_CARDS.today.width - 34, top: WALL_CARDS.today.top - 18, r: 18 },
    { left: WALL_CARDS.tasks.left - 20, top: WALL_CARDS.tasks.top - 18, r: -16 },
    { left: WALL_CARDS.music.left - 18, top: WALL_CARDS.music.top + WALL_CARDS.music.height - 34, r: -24 },
    { left: WALL_CARDS.verse.left + WALL_CARDS.verse.width - 34, top: WALL_CARDS.verse.top - 18, r: 14 },
  ];
  return (
    <>
      {spots.map((s, i) => (
        <i key={i} className="hol-corner" style={{ left: s.left, top: s.top, transform: `rotate(${s.r}deg)` }}><MotifSvg motif={motif} /></i>
      ))}
    </>
  );
}

function Burst({ motif, x, y, seed }: { motif: Motif; x: number; y: number; seed: number }) {
  const rnd = seeded(seed * 131 + 7);
  return (
    <div className="hol-burst" style={{ left: x, top: y }}>
      {Array.from({ length: 18 }, (_, i) => {
        const a = (i / 18) * Math.PI * 2 + rnd() * 0.3;
        const dist = 120 + rnd() * 220;
        return (
          <i key={i} className="hol-burst-bit" data-tint={tint(motif)} style={{
            '--dx': `${Math.round(Math.cos(a) * dist)}px`, '--dy': `${Math.round(Math.sin(a) * dist + 120)}px`,
            '--spin': `${Math.round(-300 + rnd() * 600)}deg`, '--s': `${Math.round(20 + rnd() * 18)}px`, '--tint': `var(--deco-${1 + (i % 3)})`,
          } as CSSProperties}>
            {motif === 'confetti' ? <b className="hol-bit" /> : <MotifSvg motif={motif} />}
          </i>
        );
      })}
    </div>
  );
}

function VisitorView({ visitor, seed }: { visitor: Visitor; seed: number }) {
  const rnd = seeded(seed * 71 + 3);
  switch (visitor) {
    case 'sleigh': return <div className="hol-visit hol-sleigh"><MotifSvg motif="sleigh" /></div>;
    case 'dog': return <div className="hol-visit hol-walker hol-dog"><MotifSvg motif="dog" /></div>;
    case 'turkey': return <div className="hol-visit hol-walker hol-turkey"><MotifSvg motif="turkey" /></div>;
    case 'bunny': return <div className="hol-visit hol-walker hol-bunny"><MotifSvg motif="bunny" /></div>;
    case 'ghost': return <div className="hol-visit hol-ghost" style={{ top: 200 + Math.round(rnd() * 500) }}><MotifSvg motif="ghost" /></div>;
    case 'rainbow': return <div className="hol-visit hol-rainbow"><MotifSvg motif="rainbow" /><i className="hol-pot"><MotifSvg motif="clover" /></i></div>;
    case 'fireworks':
      return (
        <div className="hol-visit hol-fireworks">
          {Array.from({ length: 5 }, (_, b) => (
            <div key={b} className="hol-fw" style={{ left: 200 + Math.round(rnd() * 1500), top: 160 + Math.round(rnd() * 360), animationDelay: `${(b * 0.9).toFixed(1)}s`, '--tint': `var(--deco-${1 + (b % 3)})` } as CSSProperties}>
              {Array.from({ length: 18 }, (_, r) => <i key={r} style={{ transform: `rotate(${Math.round((r / 18) * 360)}deg)`, animationDelay: `${(b * 0.9).toFixed(1)}s` }} />)}
            </div>
          ))}
        </div>
      );
    case 'confetti':
    case 'hearts':
      return (
        <div className="hol-visit hol-shower" data-kind={visitor}>
          {Array.from({ length: visitor === 'confetti' ? 70 : 34 }, (_, i) => (
            <i key={i} className="hol-shower-bit" data-tint="true" style={{
              left: Math.round(rnd() * 1900), animationDelay: `${(rnd() * 2.4).toFixed(2)}s`, animationDuration: `${(3 + rnd() * 2).toFixed(2)}s`,
              '--spin': `${Math.round(-500 + rnd() * 1000)}deg`, '--tint': `var(--deco-${1 + (i % 3)})`,
            } as CSSProperties}>
              {visitor === 'confetti' ? <b className="hol-bit" /> : <MotifSvg motif="heart" />}
            </i>
          ))}
        </div>
      );
    default: return null;
  }
}
