# Together

A private corner of Hearth for the two adults of a house and their dog. Nine pages, on their own phones first. The kitchen wall may show the same pages to look at, if they turn that on.

![Together on four phones and on the kitchen wall, with made-up people](screens.jpg)

| Page | Works right away | Gets better with | Guide |
| --- | --- | --- | --- |
| Where’s everyone? | Nothing, it needs Home Assistant | Room sensors, trackers, travel time | [home](home.md) |
| Love notes | Words, drawings, voice, hearts, later or on arrival | Home Assistant for a phone alert or a printer | [notes](notes.md) |
| Date night | Ideas inside your budget, saved for both, calendar file | Connected calendars, a weather entity | [dates](dates.md) |
| Dog care | Feeding, walks and appointments for the pet in the wall settings, and who did it | A button at the back door | [care](care.md) |
| Tonight together | Yes or no on each phone, a match is told to both | Jellyfin, Sonarr, Radarr | [tonight](tonight.md) |
| What should we eat? | Meals you both like, pantry, dinner and shopping list | A phone that can scan barcodes | [meals](meals.md) |
| Our memories | Day count, trips, packing lists, a birthday card | Immich photos | [memories](memories.md) |
| Goodnight | Dog care and tomorrow’s calendar | Doors, windows, lights and one Home Assistant script | [goodnight](goodnight.md) |
| Utility room | Nothing, it needs Home Assistant | Sensors for the servers and power | [utility](utility.md) |

## Turn it on

Together is off until a private settings file names two people. Both need an admin account that is already in the house. Nothing is reset or seeded again.

1. Copy this into a file named `together.local.json`, with your own two sign-in names.

   ```json
   {
     "people": ["alex", "sam"],
     "wall": false
   }
   ```

2. Put the file where Hearth reads it.

   | How Hearth runs | Where the file goes | What to set |
   | --- | --- | --- |
   | On the computer itself | `data/together.local.json` | Nothing |
   | In a container | The folder mounted at `/app/var` | `BURROW_TOGETHER_CONFIG=/app/var/together.local.json` in `.env` |

3. Restart Hearth. A **Together** card appears on Home for the two of you, and for nobody else.

Every page says what it still needs. Add the parts you want from the guides above to the same file, then restart. Git and the container image both leave this file out.

## On the kitchen wall

Set `"wall": true` and restart. **FAMILY** gets a third page, **Together**. Anybody standing at the wall can read it, so agree on it first.

- The wall can look and turn pages. It has no forms, votes, buttons that change something, or links.
- It counts letters and never opens them. Calendar titles, the last 24 hours, single votes, pantry codes and packing items stay on the phones.
- Photos need their own yes: `"memories": { "wallPhotos": true }`.
- It answers only addresses in `BURROW_WALL_NETS`, and never a request that came through a proxy, unless `BURROW_TRUST_PROXY` says so.
- It greets a person by name only when one sensor says that one of them is standing there.

## How it behaves

- Pages ask again every 15 to 60 seconds, only while somebody can see them. When the house stops answering, the page stays, says how old it is, and offers another try.
- A sensor that stopped reading shows **No reading**. It is never counted as fine, closed or zero.
- Two phones cannot overwrite each other. The second one is told that something changed and sees the latest.
- A love note being written survives a refresh, a failed send and a walk to another page. It is gone when somebody else signs in.
- The microphone is let go as soon as a recording ends, fails or is left.

## For whoever works on it

- Server: [`server/modules/map/together/`](../../server/modules/map/together/index.ts), one file per page with `read`, `act` and `validate`. Portal base `/api/m/map/together`: GET the overview or `/:section`, POST `/:section` with `{ "action": … }`, and the answer is the page as the house now holds it. Wall base `/api/panel/m/map/together`, GET only.
- Client: [`client/src/screens/together/`](../../client/src/screens/together/Together.tsx), one `…Section.tsx` per page drawn from [`parts.tsx`](../../client/src/screens/together/parts.tsx), what it says in `words.ts`, how it stays fresh in `live.ts`. The wall’s page is [`WallTogether.tsx`](../../client/src/wall/views/WallTogether.tsx).
- `widgets.map.together` and `blocks.map.together` say whether to show the way in. Without them, Home and the wall are unchanged.
- Only the two people in their own session are served. Agent tokens, “view as” and every other account are refused. The audit log records the action and never the words.
- `map/015_together.sql` adds one table, one row per pair and page. A revision guards each row; a stale write answers 409. `map/together.json` in the export holds letters, voice, drawings and votes in readable form, so keep exports as private as the database. Never give a sign-in name to another person.
- On the wall every list has a fixed number of lines (`Paged`), so nothing scrolls at 1920×1080. Change a card’s contents, and check its count.
- The approved look is [`design/together/overview.html`](../../design/together/overview.html) ([picture](overview.png)). The other files in that folder were studies for the nine pages. The app does not use them.

## Release checks

Checked with made-up people and a stand-in Home Assistant:

- All ten screens at 390×844, 1280×800 and 1920×1080, with sample data and with nothing set up. The wall also overfull and with the house not answering.
- Two people signed in on two phones at once, making each kind of change.
- Keyboard, tap sizes and text sizes.
- Who may read what, stale writes, export and restore, in `test/together*.test.ts`.

These need the real house. Try each one privately before relying on it.

- [ ] Room sensors, trackers and arrival times move the right person, and a restart sets off no false arrival
- [ ] A phone alert for a love note
- [ ] Recording a voice note on each phone (needs HTTPS)
- [ ] Immich photos and moving photos
- [ ] Jellyfin playback on the TV
- [ ] The goodnight script, with its result checked on the devices
- [ ] Server, backup and power readings
- [ ] A screen reader on one phone
