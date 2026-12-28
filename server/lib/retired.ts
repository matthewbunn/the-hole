import { openDb, type DB, type Migration } from '../db.ts';

/**
 * TABLES AN OLDER HEARTH LEFT BEHIND.
 *
 * When a part of Hearth is taken out, its migrations go, and a new database never gets its tables. A database
 * that had them keeps them, rows and all: an update never throws a family's data away. Nothing reads those rows
 * any more, so the export, the restore drill and the media sweep have to know which tables they are. No list of
 * old names is kept: a table is retired when the schema this Hearth makes from nothing does not have it.
 */

let migrations: () => Migration[] = () => {
  throw new Error('the module registry (server/modules/index.ts) is not loaded');
};
let made: Set<string> | null = null;

/** Called once by the registry: it imports the modules, so nothing here may import it. */
export function schemaFrom(read: () => Migration[]): void {
  migrations = read;
}

function tablesOf(db: DB): string[] {
  return db
    .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map(({ name }) => name);
}

/** The tables in `db` that no migration of this Hearth makes, by name. */
export function retiredTables(db: DB): string[] {
  if (!made) {
    const fresh = openDb(':memory:', migrations());
    made = new Set(tablesOf(fresh));
    fresh.close();
  }
  return tablesOf(db).filter((name) => !made!.has(name));
}
