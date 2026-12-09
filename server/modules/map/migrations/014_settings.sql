-- The wall's settings menu (map/settings.ts): one row per changed setting, JSON value.
CREATE TABLE map_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
