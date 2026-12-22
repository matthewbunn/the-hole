type View = Awaited<ReturnType<typeof import('../../server/modules/map/together/memories').read>>;

// Fictional travel postcards, inlined so the design review needs no photo service.
function postcard(dusk: boolean) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 480">
    <defs>
      <linearGradient id="sky" x2="0" y2="1"><stop stop-color="${dusk ? 'slateblue' : 'steelblue'}"/><stop offset="1" stop-color="${dusk ? 'lightsalmon' : 'peachpuff'}"/></linearGradient>
      <linearGradient id="water" x2="0" y2="1"><stop stop-color="cadetblue"/><stop offset="1" stop-color="darkslategray"/></linearGradient>
      <pattern id="ripples" width="100" height="27" patternUnits="userSpaceOnUse"><path fill="none" stroke="seashell" stroke-opacity=".48" d="M10 8h8m4 0h29m4 9h23m8-11h8"/></pattern>
    </defs>
    <rect width="800" height="285" fill="url(#sky)"/>
    <circle cx="${dusk ? 270 : 545}" cy="166" r="70" fill="lemonchiffon"/>
    <path d="M0 122q90 4 143 72l63-8 47 35 70-13 118 80H0ZM800 176l-105 28-32 27-104 36-45 21h286Z" fill="slategray"/>
    <path d="M0 280V158l95 30 30 57 96 18 28 17z" fill="darkslategray"/>
    <rect width="800" y="280" height="200" fill="url(#water)"/>
    <rect width="800" y="280" height="200" fill="url(#ripples)"/>
    <path d="M450 334h84l-13 13h-59Z" fill="maroon"/>
    <path d="M494 325h-39l39-72ZM499 267l29 58h-29Z" fill="seashell"/>
    <path d="M0 480V325l90 40 45 58 120 57ZM800 480V300l-111 51-40 83-85 46Z" fill="midnightblue"/>
    <path d="M405 90q17-4 24 7 8-14 24-12m-85 36q11-2 16 6 5-10 15-9" fill="none" stroke="darkslategray" stroke-width="4"/>
    <rect x="12" y="12" width="776" height="456" fill="none" stroke="oldlace" stroke-width="2"/>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function demo(empty: boolean, wall: boolean): View {
  const coast = { id: 'coast', src: postcard(false), motion: null };
  const twilight = { id: 'twilight', src: postcard(true), motion: null };
  const birthday = { name: 'Sam', next: '2027-08-20', message: empty ? '' : 'To another year of coffee by the sea.', photos: empty ? [] : [twilight] };
  return {
    today: '2026-10-09', since: empty ? null : '2023-05-11', days: empty ? null : 1247, anniversary: empty ? null : '2027-05-11',
    connected: !empty, photosEnabled: true, birthday: wall ? null : birthday, birthdayPhotos: [],
    celebration: null, celebrations: [],
    trip: empty ? null : { title: 'The coast', days: 17, photo: coast.src },
    entries: empty ? [] : [
      { id: 'coast', kind: 'trip', title: 'The coast', day: '2026-10-26', days: 17, photos: [coast, twilight], packed: 1, total: 3,
        items: wall ? [] : [
          { id: 'first', label: 'Walking boots', packedBy: 'sam' },
          { id: 'second', label: 'Camera and film', packedBy: null },
          { id: 'third', label: 'Rain jackets', packedBy: null },
        ] },
      { id: 'sunset', kind: 'milestone', title: 'Our first sailing lesson', day: '2026-05-28', days: -134,
        photos: [twilight], items: [], packed: 0, total: 0 },
    ],
  };
}
