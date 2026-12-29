/**
 * The utility room: the house's own machines (backups, storage, containers, the internet) and what is drawing power
 * while nobody uses it. It reads and never switches anything. A meter that stopped answering is left out of the total
 * and said so; it is never counted as zero.
 */
import { useState, type ReactNode } from 'react';
import { Card, Paged, Turn, type SectionProps } from './parts.tsx';
import { HousePlanSheet } from '../HousePlanArt.tsx';
import { counted } from './words.ts';

type View = SectionProps<'utility'>['data'];
type Monitor = View['monitors'][number];

/** Lines of systems (two side by side) and of meters that the wall has room for. */
const WALL_SYSTEMS = 4;
const WALL_METERS = 4;
/** What wants a look comes first, then what cannot be read. */
const RANK: Readonly<Record<Monitor['health'], number>> = { attention: 0, unknown: 1, ok: 2 };
const MARK: Readonly<Record<Monitor['health'], string>> = { ok: '✓', attention: '!', unknown: '?' };
const TONE: Readonly<Record<Monitor['health'], string>> = { ok: 'is-ok', attention: 'is-warn', unknown: 'is-unknown' };
/** A sensor's own word, written like the rest of the page: ONLINE and running become Online and Running. */
const reading = (value: string) => (/^[A-Z]+$|^[a-z]+$/.test(value) ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : value);
const watts = (value: number | null) => (value === null ? 'No reading' : `${value.toLocaleString('en-US')} W`);

export function UtilitySection({ data, wall }: SectionProps<'utility'>) {
  const systems = [...data.monitors].sort((a, b) => RANK[a.health] - RANK[b.health]);
  return (
    <div className="tg-grid">
      <Card title={data.location?.label ?? 'House systems'} aside={<span className={data.attention ? 'tg-flag is-warn' : 'tg-flag'}>{summary(data)}</span>}>
        <Cabinet monitors={systems} />
        {systems.length ? (
          <Paged fits={wall ? WALL_SYSTEMS : 0} across={wall ? 2 : 1} name="systems" rows={systems.map((one, index) => (
            <div className="tg-line" key={`${one.label}:${index}`}>
              <span className={`tg-mark ${TONE[one.health]}`} aria-hidden="true">{MARK[one.health]}</span>
              <div className="tg-who">
                <b>{one.label}</b><span>{one.kind}</span>
                {one.percent !== undefined ? <progress max={100} value={one.percent} aria-label={`${one.label}, ${one.percent}% used`} /> : null}
              </div>
              <span className="tg-value">{reading(one.value)}</span>
            </div>
          ))} />
        ) : <p className="tg-soft">Add monitors to your private Together settings to see storage, backups, containers and the internet here.</p>}
        {!data.connected ? <p className="tg-soft">Home Assistant is not connected, so nothing here can be read right now.</p> : null}
      </Card>
      <Energy data={data} wall={wall} />
    </div>
  );
}

function summary(data: View): string {
  if (data.attention) return `${counted(data.attention, 'thing')} to look at`;
  if (!data.monitors.length) return 'Not set up';
  return data.monitors.some((one) => one.health === 'unknown') ? 'Some readings missing' : 'All running';
}

function Energy({ data, wall }: { data: View; wall: boolean }) {
  const [picked, setPicked] = useState(0);
  const at = Math.min(picked, Math.max(0, data.rooms.length - 1));
  const room = data.rooms[at];
  const sparks = data.rooms.filter((one) => one.floor === room?.floor).map((one) => (
    <span key={one.label} className={`tg-spark${one === room ? ' is-found' : ''}`} style={{ left: `${one.x}%`, top: `${one.y}%` }} aria-hidden="true" />
  ));
  const cost = data.dailyCost === null ? null : new Intl.NumberFormat('en-US', { style: 'currency', currency: data.currency }).format(data.dailyCost);
  return (
    <Card title="What is drawing power" aside={data.ghosts ? <span className="tg-flag is-warn">{counted(data.ghosts, 'device')} above standby</span> : null}>
      <p className="tg-total"><b>{watts(data.watts)}</b>{cost ? <span>{cost} a day at this rate</span> : null}</p>
      {data.missingMeters ? <p className="tg-soft">{counted(data.missingMeters, 'meter')} not answering, so not counted.</p> : null}
      {room ? (
        <>
          {data.rooms.length > 1
            ? <Turn name="room" at={at} of={data.rooms.length} turn={setPicked}><b>{room.label} · {watts(room.watts)}</b></Turn>
            : <p><b>{room.label} · {watts(room.watts)}</b></p>}
          <div className="tg-meter">
            {room.floor ? (
              <div className="tg-plan">
                {data.plan
                  ? <HousePlanSheet plan={data.plan}>{sparks}</HousePlanSheet>
                  : <><img src={`/map/plan/f${room.floor}.svg`} alt="" draggable={false} />{sparks}</>}
              </div>
            ) : null}
            <div className="tg-stack">
              <Paged key={room.label} fits={wall ? WALL_METERS : 0} name="meters" rows={room.devices.map((device, index) => (
                <div className="tg-line" key={`${device.label}:${index}`}>
                  <div className="tg-who"><b>{device.label}</b>{device.overStandby ? <span className="tg-warn">Above its standby</span> : null}</div>
                  <span className="tg-value">{watts(device.watts)}</span>
                </div>
              ))} />
            </div>
          </div>
          {data.ghosts && !wall ? <p className="tg-soft">Look again when nobody is using them.</p> : null}
        </>
      ) : <p className="tg-soft">Add power meters by room, with what they draw on standby, to spot the ones that never sleep.</p>}
    </Card>
  );
}

/** The cabinet in the corner: its six lamps are the first six systems in the list below it. */
function Cabinet({ monitors }: { monitors: readonly Monitor[] }) {
  const lamps: ReactNode[] = [];
  for (let index = 0; index < 6; index += 1) {
    const x = 111 + (index % 2) * 55;
    const y = 26 + Math.floor(index / 2) * 22;
    lamps.push(
      <g key={index} className={`tg-lamp ${TONE[monitors[index]?.health ?? 'unknown']}`}>
        <rect x={x} y={y} rx="2" width="51" height="17" />
        <circle cx={x + 9} cy={y + 8.5} r="4" />
        <path d={`M${x + 21} ${y + 6}h23m-23 5h23`} />
      </g>,
    );
  }
  return (
    <svg className="tg-cabinet" viewBox="0 0 420 112" aria-hidden="true" focusable="false">
      <path d="M20 97H400M27 102H72M307 103H383M73 91V77H86V62H107M59 88H35V53H46V36H58M27 36Q43 15 59 36M19 29Q43 -1 67 29M35 43Q43 33 51 43M98 91V14H230V91M106 91V21H222V91M230 26H247V48H258M230 76H254V65H262M352 90V65H386V91ZM368 64Q343 52 350 31Q370 36 368 64M369 64Q378 29 398 38Q394 58 369 64ZM369 64Q359 26 379 15Q389 24 369 64" />
      {lamps}
      <circle className="tg-dial" cx="292" cy="54" r="34" />
      <path d="M265 54A27 27 0 0 1 319 54M267 50H272M292 28V34M317 50H312M292 54L306 40M281 69H303M292 88V96" />
    </svg>
  );
}
