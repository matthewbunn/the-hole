import type { Actor } from './auth.ts';
import type { HearthModule } from './module.ts';
import { actorPerson } from './actor.ts';

// Resolve through the registry at request time, without importing it from
// Calendar or Tasks. A wall PIN and a calendar-only agent have no project scope.
let registered: () => readonly HearthModule[] = () => [];
export function projectsFrom(read: typeof registered) {
  registered = read;
}
export function projectWidgets() {
  return registered().find((m) => m.id === 'projects')?.projectLinks;
}
export function projectLinks(actor: Actor) {
  if (!actorPerson(actor) || !actor.scopes.some((s) => s === '*' || s === 'projects:read')) return;
  return registered().find((m) => m.id === 'projects')?.projectLinks;
}
