-- Per-pair state. Device mappings and service keys never enter a backup.
CREATE TABLE map_together (
  first_id  TEXT NOT NULL REFERENCES users(id),
  second_id TEXT NOT NULL REFERENCES users(id),
  section   TEXT NOT NULL,
  revision  INTEGER NOT NULL CHECK (revision > 0),
  value     TEXT NOT NULL CHECK (json_valid(value)),
  PRIMARY KEY(first_id, second_id, section),
  CHECK (first_id <> second_id)
);
