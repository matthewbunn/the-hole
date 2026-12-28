# The Hearth

A locally hosted family operating system. Its words for the family's durable record and how it survives the app.

## Language

### Features (The 7 Starter Modules)

**Module**:
One family feature (`owlery`, `grocery`, `calendar`, `music`, `pensieve`, `tasks`, `map`), owning its own shared content and each person's interaction with it.
_Avoid_: app, plugin, section

**The Owlery** (`owlery`):
The family mail and kitchen wall Note Board module (`owlery_letters`, `owlery_note_sheets`). Delivery is known; reading is private.

**Groceries & Dinner** (`grocery`):
The shared household shopping list (`grocery_items`) and daily dinner line (`grocery_dinners`).

**The Calendar** (`calendar`):
The shared household schedule (`calendar_events`) and countdowns (`calendar_countdowns`, `calendar_countdown_hidden`).

**Music** (`music`):
Shared household favorite tracks and playlists (`music_hearts`) and per-person default room speakers (`music_home_speakers`).

**Pensieve & The Daily Hearth** (`pensieve`):
On-This-Day family photo memories, face rings (`pensieve_faces`), and the moving-photo broadsheet front page on the kitchen wall.

**The Marauder's Map** (`map`):
The two-floor etched-ink architectural house map (`map_entities`, `map_spells`), room candles, timers, and header weather.

### Tasks (`tasks`)

**Task**:
A shared piece of family work (`tasks_tasks`), assigned to one or more people with a schedule and optional steps.
_Avoid_: chore, job

**Occurrence**:
One person's task on one due day and one part of that day. Several parts share one day's habit result.

**Mark**:
A dated decision (`tasks_events`) that an occurrence or one of its steps is done or undone. A correction preserves the earlier decision.
_Avoid_: score

**Pardon**:
A Keeper's dated forgiveness (`tasks_pardons`) of a missed due day so that the person's habit streak continues.

**Send-back**:
A Keeper's dated request to redo an occurrence or a named step, optionally with a short note.

**Part of day**:
Morning, afternoon, or evening. A task without a part is available any time that day.

**Take turns**:
One person does each due day's task, following the Keeper's chosen roster order.
_Avoid_: shared check

**Each does it**:
Every assigned person does the task independently and keeps their own marks and habit streak.

**Wall session**:
The brief period after a person enters their PIN when the kitchen wall can act as them.

### The durable record

**Export**:
The set of plain files, readable by a person without the app, that holds everything the family would want to keep if The Hearth stopped running.
_Avoid_: backup, dump, snapshot

**Snapshot**:
A verified copy of the live database file, taken while the server runs.
_Avoid_: backup, export

**Restore**:
Rebuilding a working Hearth database from an export alone.
_Avoid_: import, recovery, reload

**Round trip**:
Restoring an export and exporting the result again; the export survives when the second export is byte-identical to the first.
_Avoid_: re-export, regeneration

**Golden export**:
The family's most recent real export, used as the reference a round trip must reproduce.
_Avoid_: fixture, sample export

**Restore drill**:
A rehearsal that restores an export into a throwaway database and proves nothing was lost against the live one.
_Avoid_: restore test, recovery check
