type View = ReturnType<typeof import('../../server/modules/map/together/tonight').read>;

export function demo(empty: boolean, wall: boolean): View {
  function movie(letter: string, title: string, match = false): View['picks'][number] {
    return {
      id: letter.repeat(32), title, year: 2025, minutes: 103, summary: undefined,
      progress: undefined, poster: false, play: !wall, link: undefined,
      local: false, mine: match && !wall ? 'yes' : undefined, match,
    };
  }
  return {
    jellyfin: empty ? 'off' : 'online', autoPlay: false, launch: undefined,
    latest: empty ? [] : [
      { kind: 'episode', title: 'The Watchmaker', sub: 'S2 E4', at: null, ready: true },
      { kind: 'movie', title: 'The Last Carriage', sub: null, at: null, ready: true },
      { kind: 'episode', title: 'Orchard Lane', sub: 'S1 E7', at: null, ready: false },
    ],
    resume: empty ? [] : [{ ...movie('a', 'Caravan'), progress: 63 }, { ...movie('b', 'Sunset Ferry'), progress: 24 }],
    picks: empty || wall ? [] : [
      { ...movie('c', 'Lighthouse'), summary: 'A keeper and a cartographer follow a trail of painted stars along the coast.' },
      { ...movie('d', 'A night at the fair'), id: 'local-' + 'd'.repeat(32), local: true, play: false, mine: 'pass' },
    ],
    matches: empty ? [] : [movie('e', 'The Velvet Train', true), movie('f', 'Slow Sunday', true)],
  };
}
