import type { DB } from '../../db.ts';
import { family, saveTask, todayKey, type Task } from './model.ts';
import { pictureFor } from '../../../shared/tasks-pictures.ts';
import { instantOf, shiftDay } from '../calendar/time.ts';
import { isDemoMode } from '../../demo/index.ts';
import { readFamilyConfig } from '../../seed.ts';

export const ZONES: readonly [string, readonly string[]][] = readFamilyConfig().zones;

function habitIdFor(name: string, index: number): string {
  if (/bed/i.test(name)) return 'task_seed_bed';
  if (/teeth/i.test(name)) return 'task_seed_teeth';
  if (/read/i.test(name)) return 'task_seed_read';
  return `task_seed_habit_${index}`;
}

/** A new empty schema waits for the family bootstrap; an existing family seeds on migration. */
export function seedTasks(db: DB): void {
  if (db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tasks_meta'").get() === null)
    return;
  if (db.query("SELECT 1 FROM tasks_meta WHERE key='seeded'").get())
    return;
  const config = readFamilyConfig();
  const people = family(db);
  // Habits go to the members; a house where everybody is a Keeper shares them.
  const members = config.members.filter((m) => m.role === 'member');
  const doers = members.length ? members : config.members.filter((m) => m.role !== 'guest');
  const ids = new Map(people.map((p) => [p.name, p.id]));
  if (doers.some((m) => !ids.has(m.name)))
    return;

  const demo = isDemoMode();
  const hasPins = demo && db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tasks_pins'").get() !== null;
  const pinHashes = new Map<string, string>();
  if (hasPins) {
    for (const member of config.members) {
      const uid = ids.get(member.name);
      if (uid && member.pin && /^\d{4}$/.test(member.pin)) {
        pinHashes.set(uid, Bun.password.hashSync(member.pin));
      }
    }
  }

  db.transaction(() => {
    if (db.query("SELECT 1 FROM tasks_meta WHERE key='seeded'").get())
      return;
    // A seed records its family day, not a millisecond within the migration.
    // Independent restores of the same legacy export must produce equal rows.
    const day = todayKey();
    const anchor = shiftDay(day, -7);
    const created_at = new Date(instantOf(anchor)).toISOString();
    const add = (id: string, name: string, who: string[], parts: number, habit: boolean) => {
      const task: Task = {
        id,
        name,
        picture: pictureFor(name),
        who,
        parts,
        habit,
        rule: { freq: 'daily', interval: 1 },
        anchor,
        mode: 'each',
        steps: [],
        worth: null,
        turn_anchor: anchor,
        turn_offset: 0,
        archived_at: null,
        created_at,
      };
      saveTask(db, task, anchor);
    };
    config.zones.forEach(([room, owners], i) =>
      add(`task_seed_zone_${i}`, `${room} zone`, owners.map((n) => ids.get(n)!).filter(Boolean), 5, false),
    );
    const everyDoer = doers.map((m) => ids.get(m.name)!);
    config.habits.forEach(([name, rawParts], i) => {
      const parts = rawParts === 2 && /teeth/i.test(name) ? 5 : rawParts;
      add(habitIdFor(name, i), name, everyDoer, parts, true);
    });
    for (const [uid, hash] of pinHashes) {
      db.query('INSERT OR IGNORE INTO tasks_pins(user_id,pin_hash) VALUES (?,?)').run(uid, hash);
    }

    db.query("INSERT INTO tasks_meta(key,value) VALUES ('seeded','1')").run();
  }).immediate();
}
