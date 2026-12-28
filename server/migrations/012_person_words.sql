-- Two columns an older Hearth kept about each person. 013 takes them out again; they stay here so a database that
-- never ran this file and one that did reach the same shape.
ALTER TABLE users ADD COLUMN pronoun TEXT NOT NULL DEFAULT 'her' CHECK (pronoun IN ('her', 'him'));
ALTER TABLE users ADD COLUMN called TEXT;
