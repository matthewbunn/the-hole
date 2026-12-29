/**
 * Where's everyone? and Coming Home. Room sensors place each person and the dog on the house's own plan; an away
 * tracker with a direction says who is on the way back and how long they have left. Nothing here guesses: a sensor
 * that stopped reading draws no mark and says "No reading".
 */
import { useRef, useState } from 'react';
import { Act, Card, Glyph, Paw, type SectionProps } from './parts.tsx';
import { HousePlanSheet } from '../HousePlanArt.tsx';
import { moment, sentence, whereabouts } from './words.ts';

type Room = { id: string; label: string; floor: 1 | 2; cx: number; cy: number };
type Resident = { key: string; name: string; glyph: string | null; room: Room | null; words: string };

const FLOORS = [{ id: 1, name: 'Downstairs', art: '/map/plan/f1.svg' }, { id: 2, name: 'Upstairs', art: '/map/plan/f2.svg' }] as const;
/** How many changes the timeline shows before it is asked for more. */
const EARLIER = 10;

export function HomeSection({ data, wall, act, busy }: SectionProps<'home'>) {
  const residents: Resident[] = [
    ...data.people.map((person) => ({
      key: person.username, name: person.name, glyph: person.glyph, room: person.room,
      words: whereabouts({ status: person.status, room: person.room?.label, etaMinutes: person.etaMinutes }),
    })),
    ...(data.dog ? [{ key: 'dog', name: data.dog.name, glyph: null, room: data.dog.room, words: data.dog.room?.label ?? 'No reading' }] : []),
  ];
  const [chosen, setChosen] = useState<string | null>(null);
  const [floorPick, setFloorPick] = useState<1 | 2 | null>(null);
  const plan = useRef<HTMLDivElement | null>(null);
  const found = residents.find((one) => one.key === chosen && one.room) ?? null;
  // Follow the person who was picked, then the floor that was picked, then wherever somebody is.
  const floor = found?.room?.floor ?? floorPick ?? residents.find((one) => one.room)?.room?.floor ?? 1;
  const here = residents.filter((one) => one.room?.floor === floor);
  const rooms = [...new Set(here.map((one) => one.room!.id))].map((id) => here.filter((one) => one.room!.id === id));
  const pins = rooms.map((group) => (
    <span className="tg-pin" key={group[0]!.room!.id} style={{ left: `${group[0]!.room!.cx}%`, top: `${group[0]!.room!.cy}%` }}>
      {group.map((one) => <Glyph key={one.key} found={one.key === found?.key}>{one.glyph ?? <Paw />}</Glyph>)}
    </span>
  ));
  const caption = found ? `${found.name} · ${found.words}`
    : !data.configured ? 'Room sensors are optional'
    : !data.connected ? 'Waiting for Home Assistant'
    : rooms.length ? 'Pick a name to find them' : 'Nobody has a reading on this floor';

  function find(one: Resident) {
    setChosen(one.key);
    setFloorPick(null);
    const box = plan.current?.getBoundingClientRect();
    if (box && !wall && (box.bottom < 80 || box.top > window.innerHeight - 80)) plan.current?.scrollIntoView({ block: 'center' });
  }

  return (
    <div className="tg-grid tg-home">
      <Card className="tg-home-map">
        {data.plan ? null : <div className="tg-seg" role="group" aria-label="Floor">
          {FLOORS.map((one) => (
            <Act key={one.id} kind={floor === one.id ? 'main' : 'plain'} pressed={floor === one.id}
              onPress={() => { setChosen(null); setFloorPick(one.id); }}>{one.name}</Act>
          ))}
        </div>}
        <div className="tg-plan" ref={plan}>
          {data.plan
            ? <HousePlanSheet plan={data.plan} label="Floor plan">{pins}</HousePlanSheet>
            : <><img src={FLOORS[floor - 1]!.art} alt={`${FLOORS[floor - 1]!.name} floor plan`} draggable={false} />{pins}</>}
        </div>
        <p className="tg-caption" aria-live="polite">{caption}</p>
      </Card>
      <div className="tg-stack">
        <Card title={data.greeting ? `Hello, ${data.greeting}` : 'At a glance'}>
          <ul className="tg-places">
            {residents.map((one) => {
              const inside = <><Glyph>{one.glyph ?? <Paw />}</Glyph><span className="tg-who"><b>{one.name}</b><span>{one.words}</span></span></>;
              return (
                <li key={one.key}>
                  {one.room
                    ? <button type="button" className="tg-place" aria-pressed={found?.key === one.key} onClick={() => find(one)}>{inside}<span className="tg-find">{found?.key === one.key ? 'Shown' : 'Find'}</span></button>
                    : <div className="tg-place">{inside}</div>}
                </li>
              );
            })}
          </ul>
        </Card>
        {!data.configured || !data.connected ? (
          <Card title={data.configured ? 'Connection paused' : 'Your house, room by room'}>
            <p>{data.configured ? 'Everyone’s place comes back when the house reconnects. Old positions are never shown.'
              : 'Add Bluetooth room sensors and home trackers to your private Together settings to see each other here.'}</p>
          </Card>
        ) : null}
        {!wall && data.welcome !== null ? (
          <Card title="Welcome light">
            <p>{data.welcome ? 'The light comes on when you get home.' : 'Have a light come on when you get home. This is your own switch.'}</p>
            <div className="tg-row"><Act busy={busy} kind={data.welcome ? 'plain' : 'main'} onPress={() => act('welcome', { enabled: !data.welcome })}>{data.welcome ? 'Turn it off' : 'Turn it on'}</Act></div>
          </Card>
        ) : null}
        {!wall && data.changes ? <Recent changes={data.changes} /> : null}
      </div>
    </div>
  );
}

function Recent({ changes }: { changes: readonly { at: number; label: string; from: string; to: string }[] }) {
  const [shown, setShown] = useState(EARLIER);
  return (
    <Card title="The last 24 hours">
      {changes.length ? (
        <ol className="tg-history">
          {changes.slice(0, shown).map((change) => (
            <li key={`${change.at}:${change.label}:${change.to}`}>
              <time dateTime={new Date(change.at).toISOString()}>{sentence(moment(change.at))}</time>
              <span><b>{change.label}</b> {change.from} to {change.to}</span>
            </li>
          ))}
        </ol>
      ) : <p className="tg-soft">Room and device changes will appear here.</p>}
      {changes.length > shown ? <Act onPress={() => setShown((count) => count + EARLIER)}>Show earlier</Act> : null}
    </Card>
  );
}
