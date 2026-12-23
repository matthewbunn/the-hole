/**
 * Whose event it is, read from its title (run ISA wall-kit
 * F1, ISC-12 to ISC-16, ISC-103): client/src/wall/people/match.ts, with the
 * spec's own probes. The names here are the spec's and made-up ones; no
 * calendar title from the family's data.
 */
import { describe, expect, test } from 'bun:test';
import { eventFaces, peopleInTitle, workOf, type NamedPerson } from '../client/src/wall/people/match.ts';

const FAMILY: NamedPerson[] = [
  { id: 'u-alex', names: ['Alex'] },
  { id: 'u-sam', names: ['Sam'] },
  { id: 'u-maya', names: ['Maya'] },
  { id: 'u-leo', names: ['Leo'] },
  { id: 'u-nora', names: ['Nora'] },
  { id: 'u-eli', names: ['Eli'] },
];
const ids = (title: string, people = FAMILY) => peopleInTitle(title, people);

describe('a name in a title, as a whole word (ISC-12, ISC-15)', () => {
  test('the spec\'s probes', () => {
    expect(ids("Mleo's recital"), 'no Leo inside Mleo').toEqual([]);
    expect(ids('Rosemary chicken'), 'no Maya in Rosemary').toEqual([]);
    expect(ids('Maya and Evelyn'), 'Maya only').toEqual(['u-maya']);
    expect(eventFaces('Pick up Annie', FAMILY)).toEqual({ kind: 'family' });
  });

  test('a whole word in any case, the possessive included, with either apostrophe', () => {
    expect(ids("Nora's piano")).toEqual(['u-nora']);
    expect(ids('NORA’S PIANO')).toEqual(['u-nora']);
    expect(ids('piano: nora')).toEqual(['u-nora']);
    expect(ids('(Eli) nap')).toEqual(['u-eli']);
    expect(ids("Eli's")).toEqual(['u-eli']);
  });

  test('a name touching letters or digits on either side is no name', () => {
    expect(ids('Noras piano')).toEqual([]);
    expect(ids('Mayas')).toEqual([]);
    expect(ids('Eli2 practice')).toEqual([]);
    expect(ids('xSam')).toEqual([]);
    expect(ids('Samville trip')).toEqual([]);
  });

  test('nicknames a Keeper listed name their person; a name nobody listed names no one', () => {
    const people: NamedPerson[] = [
      { id: 'u-cora', names: ['Cora', 'Corky', 'Cora Bee'] },
      { id: 'u-dell', names: ['Dell'] },
    ];
    expect(ids("Corky's game", people)).toEqual(['u-cora']);
    expect(ids('Cora Bee and Dell', people)).toEqual(['u-cora', 'u-dell']);
    expect(ids('Dellwood park', people)).toEqual([]);
    expect(ids('Cor practice', people)).toEqual([]);
    expect(ids('Cora  Bee recital', people)).toEqual(['u-cora']);
    expect(ids('  Cora   Bee\tand Dell ', people)).toEqual(['u-cora', 'u-dell']);
  });

  test('where two names overlap the longer wins', () => {
    const people: NamedPerson[] = [{ id: 'u-ann', names: ['Ann'] }, { id: 'u-annmarie', names: ['Ann Marie'] }];
    expect(ids('Ann Marie recital', people)).toEqual(['u-annmarie']);
    expect(ids('Ann and Ann Marie', people)).toEqual(['u-ann', 'u-annmarie']);
  });
});

describe('several people, in the title\'s order (ISC-13), or the whole family (ISC-14)', () => {
  test('each named person once, in the order the title names them', () => {
    expect(ids('Maya and Eli: dentist')).toEqual(['u-maya', 'u-eli']);
    expect(ids('Maya, Leo and Eli: carpool')).toEqual(['u-maya', 'u-leo', 'u-eli']);
    expect(ids('Eli then Maya then Eli again')).toEqual(['u-eli', 'u-maya']);
    expect(eventFaces('Alex and Sam: call the contractor', FAMILY)).toEqual({ kind: 'people', ids: ['u-alex', 'u-sam'] });
  });

  test('a title naming no family member wears the whole family\'s mark, never one person\'s face', () => {
    for (const title of ['Block party', 'Family movie night', '', '   ', 'Studio shoot']) expect(eventFaces(title, FAMILY), title).toEqual({ kind: 'family' });
    expect(eventFaces('Nora', [])).toEqual({ kind: 'family' });
  });
});

describe('Alex\'s work events wear Alex\'s face (ISC-16)', () => {
  const calendar = { feeds: [{ id: 'family', person: null }, { id: 'work', person: { id: 'u-alex' } }] };

  test('a work event is its person\'s, first, then anyone else its title names', () => {
    expect(workOf(calendar, 'work:abc123')).toBe('u-alex');
    expect(workOf(calendar, 'family:abc123')).toBeNull();
    expect(eventFaces('Studio shoot', FAMILY, workOf(calendar, 'work:abc'))).toEqual({ kind: 'people', ids: ['u-alex'] });
    expect(eventFaces('Call with Nora', FAMILY, 'u-alex')).toEqual({ kind: 'people', ids: ['u-alex', 'u-nora'] });
    expect(eventFaces('Alex: edit', FAMILY, 'u-alex')).toEqual({ kind: 'people', ids: ['u-alex'] });
  });

  test('no work feed, or one bound to nobody, makes no one\'s work event', () => {
    expect(workOf(null, 'work:x')).toBeNull();
    expect(workOf({ feeds: [{ id: 'work', person: null }] }, 'work:x')).toBeNull();
    expect(workOf({ feeds: [{ id: 'work', person: { id: '' } }] }, 'work:x')).toBeNull();
  });
});
