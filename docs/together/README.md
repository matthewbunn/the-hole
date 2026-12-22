# Together · implementation handoff

**Draft checkpoint.** Together is a private space for two adults and their dog in an existing Hearth household. The repository can be public. Personal identities, photos, room mappings, dates, tokens and backups stay local. The server work and design studies are on this branch. The production React client still has no Together screen.

The household approved the overview’s layout, typography and contrast for all features. Start from [the approved HTML](../../design/together/overview.html). Open it with a local copy of the repository at 390×844, 1280×800 and 1920×1080. Append `?empty` for setup states. The preview uses fictional data. The nine tiles cover ten features because **Coming Home** shares **Where’s everyone?**.

![Approved Together desktop overview with fictional examples](overview.png)

## Where to resume

1. Continue on this PR's branch. Read [AGENTS.md](../../AGENTS.md) and [the server entry point](../../server/modules/map/together/index.ts). Keep Together under the existing Map module. The approved overview is the visual reference. [The detail studies](../../design/together/) contain standalone DOM renderers, partial CSS and fixtures, outside the production bundle. They do not form a running app. Use their interactions as references when building React components.
2. Connect a signed-in portal entry from Home and an opt-in, read-only wall entry from Panel. Look for `widgets.map.together` and `blocks.map.together`. Keep the existing dashboard unchanged when absent. Use the existing session-aware client API, clear data on account changes and preserve drafts when refreshing. Give each detail a back control. Use accessible labels, visible keyboard focus, touch targets and non-gesture alternatives.
3. Render the overview from the API, including a live greeting, date, relationship counter, arrival time, unread count, upcoming trip, dog alerts, dinner, matches and bedtime or utility warnings. Make unknown, disconnected, empty and stale states explicit. Poll only while visible. Do not discard in-progress drawings, recordings or forms during refresh. Resolve HTTP 409 by refreshing and letting the person review their change.
4. Port the seven detail studies and build the missing Dog Care and Goodnight screens. The latter has a sample only. Wire the six personal touches below. Add setup instructions for local and container installs, then test two simultaneous sessions and the anonymous wall.
5. Run the release checks below before marking this PR ready. The feature guides in this folder describe the intended user experience and configuration, including controls still to be built.

## Feature scope and acceptance criteria

| Experience | Server work on this branch | What the finished experience should do |
| --- | --- | --- |
| 1. [Where’s everyone?](home.md) | `home` reads fresh Home Assistant trackers, ESP32/Bermuda area sensors, room aliases and a dog collar. Optional history stays in RAM for up to 24 hours. | Place distinct people and paw markers on the illustrated floors. Make the dog easy to find. Clear stale positions, keep the timeline off the wall and preserve the existing anonymous occupancy layer. |
| 2. [Love notes](notes.md) | `notes` supports text, ink, voice, scheduled and arrival delivery, read state, hearts, notifications and a print event. | Compose by finger or microphone, choose now, a time or next arrival, and open or cancel an envelope. Release the microphone on exit. Only a combined unread count belongs on the wall. Test phone delivery and the optional printer bridge separately. |
| 3. [Date night generator](dates.md) | `dates` considers household schedule conflicts, weather, time, budget and favorites. It rechecks availability when saving and exports calendar invitations. | Pick among restaurants, activities, home dates and movies. Show cost and free windows, save or cancel a plan and download an ICS file. Make clear that no restaurant booking or external calendar write occurs. |
| 4. [Coming Home](home.md) | `home` combines a tracker, inbound direction and travel-time sensor. It detects fresh arrivals and optionally requests a welcome light. | Show who is returning and an ETA when available. Give each person their own lighting toggle. Test reconnects and restarts without false arrivals or duplicate actions. |
| 5. [Dog care](care.md) | `care` shares Map care records, attributes recent taps, tracks appointments and reads an outside button. | Show last caregiver and due time for meals, walks, medication and grooming. Let either adult log a visit, take back their own recent tap and acknowledge an outside request. Verify duplicate-dose protection across two phones. |
| 6. [Tonight Together](tonight.md) | `tonight` combines Jellyfin, Sonarr and Radarr with a local list, individual votes, matches, poster proxy, TV playback and optional HA cues. | Show new episodes and unfinished movies. Vote by swipe or button. Reveal mutual matches, support manual picks without a server, and only start playback or lighting when configured. |
| 7. [What should we eat?](meals.md) | `meals` ranks favorites, remembers both likes, tracks pantry stock and barcodes, sets the existing dinner line and adds missing ingredients to Groceries. | Save recipes, choose a suggestion, check ingredients and update dinner and shopping together. Support manual barcode entry when camera scanning is unavailable. |
| 8. [Our memories](memories.md) | `memories` stores milestones, trip dates, packing lists, birthday cards and Immich references. Photo and motion routes check that each asset is visible. | Browse a moving-photo scrapbook, celebrate anniversaries, show destination photos, and share packing progress. Keep birthday drafts private. Verify unavailable assets and reduced motion. |
| 9. [Goodnight](goodnight.md) | `goodnight` checks doors, windows, lights, alarms, due care and tomorrow’s calendar. A configured HA script is optional and rate limited. | Open one checklist, distinguish unknowns from confirmed safe readings, show the next morning and let a signed-in adult run the selected routine. Check actual device state after a request. |
| 10. [Home command center](utility.md) | `utility` reads named HA sensors for TrueNAS, storage, Docker, backups, connectivity, devices, room watts and projected daily cost. | Build the illustrated utility room and room-by-room energy view. Highlight missing readings, stale backups and excess standby draw. Keep NAS and Docker administration outside the browser. |

## Six personal touches

- **Relationship counter** uses house days, celebrates each hundred days and the anniversary, and handles an unset date.
- **Birthday takeover** uses a personal message, selected photos and decorations on the day. Respect the wall photo setting and return to the ordinary layout afterward.
- **Thinking of you** sends a private heart from the partner portrait. An optional Home Assistant event can notify their phone.
- **Vacation countdown** uses the next trip, a destination photo and a checklist with the person who packed each item.
- **Personal greeting** uses the signed-in person or one unambiguous nearby sensor. Use a neutral greeting when the wall cannot identify one person.
- **Rainy-day atmosphere** uses fresh local weather. Add gentle rain, snow or storm details without flashing, preserve legibility, respect reduced motion and fall back to a static display offline.

Earlier brainstorming also included trained drawing gestures for Map spells and a guided floor-plan import with room confirmation and device mapping. These remain separate, unimplemented ideas. The current household brief prioritizes the ten features and six touches above. Keep any future map input private. No public household dashboard, visitor accounts or public QR demo are part of this handoff.

## Local setup and API

Together defaults to off. With two existing enabled admin accounts, create a private `data/together.local.json` or set `BURROW_TOGETHER_CONFIG` to a private JSON file. Replace the example usernames with the existing local usernames, merge the desired sections from the guides and restart Hearth to start the ten-second delivery and arrival checks. For containers, mount private JSON files read-only at runtime. No reset or reseed of an existing household is needed.

```json
{
  "people": ["alex", "sam"],
  "wall": false,
  "home": { "history": false },
  "dates": { "budget": 60 },
  "memories": { "wallPhotos": false }
}
```

- Portal base `/api/m/map/together`. Use GET on the base for the overview, GET on `/:section` for a detail and POST on `/:section` with a flat JSON object such as `{"action":"heart"}` for notes. A successful mutation returns the updated detail. See the matching `read`, `act` and test file for each section's payloads.
- Portal-only GET endpoints include `/notes/:id` for private contents and `/tonight/poster/:id` for Jellyfin images. Memory media uses `/memories/:kind/:id` with `photo` or `motion`.
- The read-only wall base is `/api/panel/m/map/together`. Require `wall: true`, a trusted network in `BURROW_WALL_NETS` and the existing proxy protections. Memory bytes additionally require `memories.wallPhotos`. Review what anyone on that network can see before enabling the wall. Keep the wall free of note bodies, individual votes, personal history and control actions.
- The current portal policy requires one of the two configured adults in their own session. Bound tokens, impersonation and other accounts are refused. The audit records action names. Keep keys in server environment settings. Real device commands and notifications require local configuration and testing.
- Migration `map/015_together.sql` adds `map_together` keyed by pair and section. Per-section revisions guard competing edits. The optional `map/together.json` export includes readable private notes, voice, drawings, votes and plans. Protect exports like the database. Keep usernames stable and never reuse them. Local config and provider credentials need their own secure backup.

## Verification before release

- Run `bun run verify-custom`, `bunx tsc --noEmit`, `bun run build` and the complete `bun test` suite. The detail prototypes live outside the application tsconfig. Test every ported component inside the client build.
- In a disposable database run seed, export, restore-drill and roundtrip. Repeat with populated Together data. Exercise older exports, invalid imports, concurrent edits, disabled accounts and fired notifications without exposing real messages.
- Exercise both people in separate browser sessions and verify the wall from allowed and disallowed addresses. Check full and empty states at all approved sizes. At 1920×1080 the wall must have no scroll, at least 64×64 touch targets and 20px body text. Test keyboard and screen-reader labels, microphone cancellation, offline services, stale readings and reduced motion.
- Use test services first. Confirm real HA entities, notifications, calendar feeds, Immich playback, Jellyfin TV control, release calendars and NAS metrics privately before relying on them.
