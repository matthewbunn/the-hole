// The tasks fixture's signed-in calls plus the wall's own reads, for tests that make and tick a task.
// Every task name in these tests is made up.
import { userId } from '../../server/seed.ts';
import { house } from './tasks.ts';

export function taskHouse() {
  const { app, call } = house();
  const panel = (path: string, method = 'GET', body?: unknown, session?: string) =>
    app.fetch(new Request(`http://hearth.local/api/panel/m/tasks${path}`, {
      method,
      headers: { host: 'hearth.local', 'content-type': 'application/json', ...(session ? { 'x-burrow-wall-session': session } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }));
  /** A wall session on a person's own list, opened with their own PIN. */
  const wall = async (name: string): Promise<string> => {
    const pin = '1007';
    const set = await call('Sam', `/api/m/tasks/people/${userId(name)}/pin`, 'POST', { pin });
    if (set.status !== 200) throw new Error(`pin ${set.status} ${await set.text()}`);
    const opened = await (await panel('/open', 'POST', { user_id: userId(name), pin })).json() as { state: string; wall_session: string };
    if (opened.state !== 'open') throw new Error(`wall ${opened.state}`);
    return opened.wall_session;
  };
  const task = async (body: Record<string, unknown>) => {
    const res = await call('Sam', '/api/m/tasks/tasks', 'POST', body);
    if (res.status !== 200) throw new Error(`task ${res.status} ${await res.text()}`);
    return (await res.json() as { id: string }).id;
  };
  const tick = async (name: string, task_id: string, done = true, part = 'anytime') => {
    const res = await call(name, '/api/m/tasks/marks', 'POST', { task_id, part, done });
    if (res.status !== 200) throw new Error(`tick ${res.status} ${await res.text()}`);
  };
  return { app, call, panel, wall, task, tick };
}
