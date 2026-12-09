/**
 * HOUSE EVENTS: telling Home Assistant that something happened at the Burrow,
 * so an HA automation can send a phone alert ("Sam did: Take out trash").
 *
 * Off unless `BURROW_HA_EVENTS=on` and Home Assistant is configured
 * (`BURROW_HASS_URL` + `BURROW_HASS_TOKEN`). Each event is fired AFTER the
 * write it describes has committed, never awaited by the request that caused
 * it, and a failure is one log line: a down Home Assistant never costs the
 * family a tick or an add.
 *
 * The events, all on HA's bus as `burrow_<name>`:
 *   burrow_task_done      { task, for, by, day, part, via }
 *   burrow_task_undone    { task, for, by, day, part, via }
 *   burrow_event_added    { title, day, time, by, via }
 *
 * `examples/home-assistant/burrow-phone-alerts.yaml` turns them into phone
 * notifications.
 */
import type { DB } from './db.ts';
import { getUser } from './actor.ts';
import { currentHomeAssistant, sharedHomeAssistant } from './ha.ts';

/** A person's name for an event; a guest stays a guest, as on every family surface. */
export function personName(db: DB, id: string | null | undefined): string | null {
  if (!id) return null;
  const user = getUser(db, id);
  if (!user) return null;
  return user.role === 'guest' ? 'A guest' : user.name;
}

export type HouseEventName = 'task_done' | 'task_undone' | 'event_added';
export type HouseEventData = Record<string, string | number | boolean | null>;

/** Whether house events are switched on in this process's environment. */
export function houseEventsOn(env: Record<string, string | undefined> = process.env): boolean {
  return /^(on|1|true|yes)$/i.test((env.BURROW_HA_EVENTS ?? '').trim());
}

type Sender = (name: string, data: HouseEventData) => Promise<boolean>;

let sender: Sender | null = null;

/** Tests hand in a recorder here; null returns to Home Assistant. */
export function setHouseEventSender(next: Sender | null): void {
  sender = next;
}

async function toHomeAssistant(name: string, data: HouseEventData): Promise<boolean> {
  const client = currentHomeAssistant() ?? await sharedHomeAssistant();
  return client ? client.fireEvent(name, data) : false;
}

/** Fire and forget. Returns the send so a test can await it; callers never do. */
export function announce(event: HouseEventName, data: HouseEventData): Promise<void> {
  if (!houseEventsOn() && !sender) return Promise.resolve();
  const send = sender ?? toHomeAssistant;
  return send(`burrow_${event}`, data)
    .then((ok) => { if (!ok) console.error(`House event burrow_${event}: Home Assistant did not take it`); })
    .catch(() => console.error(`House event burrow_${event}: could not reach Home Assistant`));
}
