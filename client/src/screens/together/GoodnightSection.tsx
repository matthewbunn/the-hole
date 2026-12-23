/**
 * Goodnight: what is open, on or forgotten, before the house goes to sleep. Anything that wants a look comes first,
 * anything the house cannot read is a check to make by hand (never "fine"), and what is fine is one line. The routine
 * itself is one Home Assistant script the two people chose; Hearth says it was asked for, and never claims it worked.
 */
import { Act, Card, Fold, Paged, type SectionProps } from './parts.tsx';
import { counted, weekday } from './words.ts';

type Props = SectionProps<'goodnight'>;
type Check = Props['data']['checks'][number];
type Group = Check['group'];

const GROUP: Readonly<Record<Group, string>> = { doors: 'Doors', windows: 'Windows', lights: 'Lights', alarms: 'Alarms', care: 'Dog care' };
/** What to do about a part of the house that nothing watches. */
const BY_HAND: Readonly<Record<Group, string>> = {
  doors: 'Check the doors', windows: 'Check the windows', lights: 'Look for lights left on', alarms: 'Set your alarm', care: 'Check on the pets',
};
/** Lines the wall has room for: checks (one fewer when two notes stand under them), and events. */
const WALL_CHECKS = 5;
const WALL_EVENTS = 6;

export function GoodnightSection({ data, wall, act, busy, say }: Props) {
  const wants = data.checks.filter((check) => check.status === 'attention');
  const unread = data.checks.filter((check) => check.status === 'unknown');
  const fine = data.checks.filter((check) => check.status === 'ok');
  const rows = [
    ...wants.map((check) => <Row key={`a:${check.group}:${check.label}`} mark="!" tone="warn" name={check.label} value={check.value} group={check.group} />),
    ...unread.map((check) => <Row key={`u:${check.group}:${check.label}`} mark="?" tone="unknown" name={check.label} value={check.value} group={check.group} />),
    ...data.unmonitored.map((group) => <Row key={`h:${group}`} mark="?" tone="unknown" name={BY_HAND[group]} value="By hand" group={null} />),
  ];
  return (
    <div className="tg-grid">
      <Card className="tg-night">
        <p className="tg-kicker">Before bed</p>
        <h2 className="tg-big">{headline(data)}</h2>
        {rows.length ? <Paged rows={rows} fits={!wall ? 0 : fine.length && !data.connected ? WALL_CHECKS - 1 : WALL_CHECKS} name="checks" /> : null}
        {fine.length ? (
          wall ? <p className="tg-fine"><span className="tg-mark is-ok" aria-hidden="true">✓</span>{counted(fine.length, 'check')} fine</p> : (
            <Fold title={<><span className="tg-mark is-ok" aria-hidden="true">✓</span>{counted(fine.length, 'check')} fine</>}>
              <div className="tg-rows">{fine.map((check) => <Row key={`o:${check.group}:${check.label}`} mark="✓" tone="ok" name={check.label} value={check.value} group={check.group} />)}</div>
            </Fold>
          )
        ) : null}
        {!data.connected ? <p className="tg-soft">Home Assistant is not connected, so doors, windows and lights cannot be read right now.</p> : null}
      </Card>
      <div className="tg-stack">
        {!wall && data.configured ? (
          <Card title="Say goodnight to the house">
            <p>{data.justSent ? 'The house has been asked. Give it a moment, then look at the list.' : 'Starts the goodnight routine you set up in Home Assistant.'}</p>
            <Act kind="main" busy={busy} off={!data.canRun} onPress={async () => { if (await act('run')) say('The house has been asked. Sleep well.'); }}>
              {data.justSent ? 'Just sent' : data.canRun ? 'Goodnight, house' : 'The routine is not ready'}
            </Act>
            {!data.canRun && !data.justSent ? <p className="tg-soft">It may still be running, or Home Assistant is not answering.</p> : null}
          </Card>
        ) : null}
        <Card title={weekday(data.tomorrow)}>
          {data.events.length ? (
            <Paged fits={wall ? WALL_EVENTS : 0} name="events" rows={data.events.map((event, index) => (
              <div className="tg-line" key={`${event.time}:${index}`}><b className="tg-time">{event.time}</b><span className="tg-who"><span>{event.title}</span></span></div>
            ))} />
          ) : <p className="tg-soft">{data.calendar === 'off' ? 'No calendar is set up here.' : 'Nothing on the calendar.'}</p>}
          {data.calendar === 'demo' && data.events.length ? <p className="tg-soft">These are sample events, until a calendar is connected.</p> : null}
          {data.calendar === 'stale' ? <p className="tg-soft">A calendar is out of date, so something may be missing.</p> : null}
        </Card>
      </div>
    </div>
  );
}

function headline(data: Props['data']): string {
  if (data.attention) return `${counted(data.attention, 'thing')} to look at`;
  if (data.unknown) return `${counted(data.unknown, 'check')} to make by hand`;
  return 'The house is ready for the night';
}

function Row({ mark, tone, name, value, group }: { mark: string; tone: 'ok' | 'warn' | 'unknown'; name: string; value: string; group: Group | null }) {
  return (
    <div className="tg-line">
      <span className={`tg-mark is-${tone}`} aria-hidden="true">{mark}</span>
      <div className="tg-who"><b>{name}</b>{group ? <span>{GROUP[group]}</span> : null}</div>
      <span className="tg-value">{value}</span>
    </div>
  );
}
