-- A CalDAV feed (Nextcloud) can hold many calendars, each with the colour the
-- family gave it there. Both columns stay NULL on a Google row.
ALTER TABLE calendar_events ADD COLUMN calendar_name TEXT;
ALTER TABLE calendar_events ADD COLUMN calendar_color TEXT
  CHECK (calendar_color IS NULL OR calendar_color GLOB '#[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]');
