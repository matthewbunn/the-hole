# Tasks server contract

Tasks is family-only. Its screens are described in [TASKS-UI.md](TASKS-UI.md).

## Identity and permission

All signed-in routes use `/api/m/tasks`. `tasks:read` reads the person's list; `tasks:write` marks it. Keeper controls additionally require a live Keeper, and a Keeper's agent needs `tasks:keeper` as well as the route's read/write scope. No guest grants or tokens can include Tasks.

## Routes

| Method and path | Input / output |
|---|---|
| `GET /today` | Own `Today`; a Keeper may use `?user=<person id>` |
| `GET /keeper?user=<id>` | Keeper: `{ people, user_id, today, week, tasks, pin_set }` |
| `GET /record?user=<id>` | Keeper: `{ user_id, days, tasks }`, 14 dates ending today |
| `POST /tasks` | Keeper: new task input → saved task |
| `PATCH /tasks/:id` | Keeper: partial task input → saved task |
| `POST /tasks/:id/assign` | Keeper: `{ who, mode?, start_person? }` → saved task |
| `POST /tasks/:id/archive` | Keeper: archives it without erasing its record |
| `POST /marks` | `{ task_id, user_id?, part?, day?, done }` → refreshed `Today` plus `user` and `task_id` |
| `POST /steps` | Same, with `step_id` → refreshed `Today` |
| `POST /send-backs` | Keeper: `{ task_id, user_id, day?, part?, step_id?, note? }`; day may be within the two-week record → refreshed `Today` |
| `POST /pardons` | Keeper: `{ task_id, user_id, day }`; `{ ok: true }` |
| `DELETE /pardons` | Keeper: same keys, deletes only that pardon |
| `POST /people/:id/pin` | Keeper: `{ pin: "four digits" }`; `{ ok: true }` |

`Today` is `{ day, current_part, user_id, items }`. Each item is one task part:

```ts
{
  id, name, picture, part, day,
  done: boolean,
  state: 'done' | 'sent_back' | 'to_do',
  steps: [{ id, name, done }], note: string | null,
  habit: boolean, streak: number | null,
  your_turn: boolean, repeat: string
}
```

Items sort unfinished first, then the current part first. All today's parts remain tickable until the next house day. Ordinary marking of another date is refused; a Keeper may send back a day within the two-week record. A big check marks every step; unchecking appends an undo decision. Completing the last step finishes that part. The server supplies the streak; clients never calculate it.

`week` holds seven `{ day, items }` rows starting today. The record's `tasks` hold `{ id, name, picture, habit, streak, cells }`; each cell has `{ day, state, parts, pardon? }`. States are `done`, `not_done`, `pardoned`, `sent_back`, `not_due`. Parts contain effective step states and the send-back note. Not-due cells have empty parts. Current-day open work is `not_done`, with no overdue label.

## Task input

`{ name, picture?, parts?, rule?, who?, mode?, steps?, habit?, start_person? }`.

- `name`: 1–120 characters; picture defaults by keyword with an emoji fallback.
- `parts`: bitmask morning=1, afternoon=2, evening=4; zero means `anytime`.
- `rule`: plain words or a validated `TaskRule` from `shared/tasks-words.ts`. Default `every day`. Daily interval, weekly weekdays/interval, monthly day or ordinal weekday/interval, optional end date, and once with an optional date are supported. Weekly intervals use Monday-based weeks. Monthly day 31 falls to the last day of short months.
- `who`: ordered unique family person IDs; empty stays on the Keeper page only.
- `mode`: `each` (default) or `turns`. One turn covers all parts of a due day. `start_person` names the first person. A roster edit reanchors today, retaining today's due person if still on the roster. On a non-due day it advances past the last served turn, so that person does not get the next due day again. Before the first due day the chosen starting person remains first; if the old person was removed, the new roster's first person starts.
- `steps`: ordered strings, or existing `{ id, name }` objects to preserve identity while editing. Maximum 30; no nesting. A step ID returned by the server is sent to `/steps`.
- `habit`: boolean; once cannot be a habit.

The saved task returns those fields, plus `id`, `anchor`, `turn_anchor`, `turn_offset`, `archived_at`, `created_at`. Schedule and roster edits are day-effective; each ledger event also names its exact definition version so same-day edits cannot reinterpret a completed one-off or erase an archived day's record. An interval's anchor survives name/parts/steps edits and equivalent structured rules with a different property or weekday order.

## Kitchen wall

The existing LAN-only panel boundary applies to `/api/panel/m/tasks`. No cookie is issued.

| Method and path | Behavior |
|---|---|
| `GET /today` | Board `{ day, current_part, lists }`, one list per person with tasks today (Keepers too, unless `BURROW_WALL_ADULT_TASKS=off`), each `{ id, name, glyph, items }` |
| `POST /open` | `{ user_id, pin }` → `{ state: 'open', wall_session, expires_in: 60, parent, user_id }`, or `{ state: 'wrong_pin' | 'wait', wait_seconds }` |
| `GET /list` | Opened person's `Today` plus `parent` |
| `POST /touch` | Refreshes server idle expiry; `{ expires_in: 60 }` |
| `DELETE /close` | Revokes the wall session |
| Other Tasks paths | Same routes and inputs as above; a member's session is restricted to its own reads/marks/steps, a Keeper's session (`parent: true`) opens editing controls |

Hold `wall_session` only in page memory and send it in `X-Burrow-Wall-Session`. The database holds its hash and expires it after 60 seconds of inactivity. Only human-input `/touch` keepalives and non-GET actions renew it; reads, including `/list` polling, never extend the deadline. The client coalesces keepalives to at most one per 10 seconds of input, and `/touch` writes no audit row. A Keeper PIN may open anyone's list; tick requests should then carry that person's `user_id`. The audit names the Keeper actor and records `for`. Changing a PIN revokes that person's sessions; disabling or demoting a Keeper closes the existing Keeper session. Different people require different PINs, so a member's PIN cannot match a Keeper PIN.

Board items replace `streak` with `flame: boolean`. The board keeps the current part first, including its completed rows; a personal list places unfinished work before its done fold. No board payload contains streak numbers, totals across people, ranks or percentages.

Wrong-PIN attempts count against the target and every Keeper PIN candidate. Three misses impose a ten-second wait across every list that can use that candidate PIN. A successful member PIN clears only that member's budget, so it cannot reset a Keeper's failed guesses. Attempts already awaiting password verification still obey a wait imposed by other completed attempts.

## Durable files

`tasks/list.md` is the readable list. `tasks/tasks.json`, `versions.json`, `ledger.json`, `pardons.json`, `state.json` preserve the complete definitions, ordered decisions (including `version_seq`), pardons and first-boot marker. Historical identities survive a later guest demotion; runtime routes still refuse that guest. PIN hashes, wall sessions and PIN waits never export. The module owns its restore and rejects malformed/incomplete rows atomically, including populated tasks with a missing first-boot marker.
