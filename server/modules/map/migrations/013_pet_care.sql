-- Pet care taps (map/care.ts): one row per "fed", "walked", "meds given".
CREATE TABLE map_pet_care (
  id      TEXT PRIMARY KEY,
  pet     TEXT NOT NULL,
  item    TEXT NOT NULL,
  at      TEXT NOT NULL,
  via     TEXT NOT NULL CHECK (via IN ('wall', 'portal')),
  by_user TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX map_pet_care_last ON map_pet_care (pet, item, at);
