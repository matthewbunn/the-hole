-- Two words that an older Hearth kept about each person are gone from the app, so they leave the table too.
ALTER TABLE users DROP COLUMN pronoun;
ALTER TABLE users DROP COLUMN called;
