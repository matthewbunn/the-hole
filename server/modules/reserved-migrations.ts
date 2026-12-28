/**
 * MIGRATION NAMES HELD FOR THE WALL-BEATS LANES (run ISA
 * wall-kit, foundation A-R1).
 *
 * Several lanes build at once and release one at a time, in any order. The
 * runner applies a migration by its name and skips one already applied
 * (`server/db.ts`), so a lane that ships second must not take the number a
 * lane shipping first already used. Each lane takes exactly the name below
 * for its module and number; `test/wall-beats-foundation.test.ts` refuses a
 * registered migration that takes a held number under another name.
 *
 * This file adds no migration. A lane whose work needs a table not listed here
 * takes the next free number in its module and adds its line here.
 */
export const RESERVED_MIGRATIONS = {
  'calendar/002_wall_events.sql': "lane H: the wall's own events and the adding switch (F7)",
  'calendar/003_countdowns.sql': 'lane D4: countdowns (F4)',
  'calendar/004_source_calendar.sql': 'CalDAV feeds: the Nextcloud calendar and colour an event came from',
  'pensieve/002_faces.sql': 'lane C: faces and the names a Keeper lists (F1)',
  'pensieve/003_front.sql': "lane F: the Daily Hearth's night hours (F5)",
  'pensieve/004_motion.sql': "lane F: the kept Live Photo clips, if they need a table (F5)",
  'grocery/003_dinner.sql': 'lane D10: dinner (F10)',
  'grocery/004_cleared.sql': 'checked items somebody cleared away (the-hole)',
  'owlery/004_note.sql': 'lane E: the note board (F6)',
  'tasks/004_pin_wait.sql': 'held: the PIN wait (ISC-125), until Alex decides how it behaves',
  'map/013_pet_care.sql': 'pet care taps on the wall (the-hole)',
  'map/014_settings.sql': "the wall's settings menu (the-hole)",
  'map/015_together.sql': 'private household features for two signed-in adults',
  'map/016_retired_settings.sql': 'drops the switch of a wall card that is gone',
} as const;
