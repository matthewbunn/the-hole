-- An item that was checked off stays in view for a day, so a slip can be taken
-- back. This is when somebody took it out of that view: the row itself stays,
-- because its name still feeds the suggestions.

ALTER TABLE grocery_items ADD COLUMN cleared_at TEXT;
