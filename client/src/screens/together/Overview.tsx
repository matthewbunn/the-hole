/**
 * The first page of Together, as approved (design/together/overview.html): who is here, how the evening looks, and nine
 * tiles that each say the one thing worth knowing. On the wall it is the same page in the wall's sizes, greeting nobody
 * by name unless one of them is plainly the one standing there.
 */
import { useState } from 'react';
import type { TogetherOverview, TogetherSection } from '../../api.ts';
import { Art, Glyph, Weather } from './parts.tsx';
import { falling, heading, longDate, tiles } from './words.ts';

export function Overview({ view, wall, house, open, heart, busy = false }: {
  view: TogetherOverview;
  wall: boolean;
  /** The house's own name, over the greeting; the wall's bar already says where this is. */
  house?: string;
  open: (section: TogetherSection) => void;
  /** Send the other one a heart. Not on the wall, which cannot know who is asking. */
  heart?: () => void;
  busy?: boolean;
}) {
  const party = view.celebration;
  const { title, line } = heading(view, wall);
  return (
    <>
      <Weather fall={falling(view.weather?.condition)} />
      {house ? <p className="tg-brow">{house} <span aria-hidden="true">✦</span> Together</p> : null}
      <header className="tg-head">
        <div>
          <h1>{wall && party ? party.title : title}</h1>
          <p>{wall && party ? party.message : line}</p>
        </div>
        <div className="tg-knot">
          {view.people.map((person, index) => (
            <span className="tg-knot-one" key={person.username}>
              {index ? <span aria-hidden="true">♡</span> : null}
              {heart && person.username !== view.me ? (
                <button type="button" className="tg-medal" aria-label={`Send ${person.name} a heart`} aria-disabled={busy || undefined} onClick={() => { if (!busy) heart(); }}>
                  <Glyph>{person.glyph}</Glyph><span aria-hidden="true">Send a heart</span>
                </button>
              ) : <span className="tg-medal"><Glyph>{person.glyph}</Glyph></span>}
            </span>
          ))}
        </div>
      </header>
      {party && !wall ? <Party title={party.title} message={party.message} photo={party.photo} /> : null}
      <nav className="tg-tiles" aria-label="Together">
        {tiles(view).map((tile) => (
          <button type="button" className="tg-tile" key={tile.id} data-warn={tile.warn || undefined} onClick={() => open(tile.id)}>
            <Art of={tile.id} />
            <span><b>{tile.title}</b><small>{tile.warn ? <i aria-hidden="true">!</i> : null}{tile.hint}</small></span>
          </button>
        ))}
      </nav>
      <p className="tg-foot"><span aria-hidden="true">✦</span> {longDate(view.now, view.zone)} <span aria-hidden="true">✦</span></p>
    </>
  );
}

/** A birthday, an anniversary or a round number of days, on the day itself. */
function Party({ title, message, photo }: { title: string; message: string; photo: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <section className="tg-party is-top">
      {photo && broken !== photo ? <img src={photo} alt="" draggable={false} onError={() => setBroken(photo)} /> : null}
      <div><h2>{title}</h2><p>{message}</p></div>
    </section>
  );
}
