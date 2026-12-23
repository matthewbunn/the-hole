# Hearth · Our Family Wall Dashboard

**Hearth** is our fork of NetworkChuck's [The Burrow](https://github.com/theNetworkChuck/the-burrow) (MIT): a local-first, self-hosted kitchen wall dashboard (`/panel`, 1920×1080) and family portal (`/`), built with **Bun + TypeScript + React + SQLite**. It is set up for a two-adult house with a dog, running against our own self-hosted services instead of Google or Amazon.

![Hearth wall dashboard, 1920x1080, in its Christmas colors](docs/screenshots/hearth-wall.png)

*The wall in December: house name, dog care card, settings gear (bottom right), and the automatic holiday colors. Sample family data.*

Everything from the upstream project still works (see [The Burrow (upstream)](#the-burrow-upstream) below). This section covers what this fork adds.

## What this fork adds

| Feature | What you see | Turn it on |
|---|---|---|
| **House name** | Your own name at the top of the wall (ours: HEARTH), FAMILY PORTAL under it | `houseName` in `data/family.local.json`, `BURROW_HOUSE_NAME`, or the settings menu |
| **Nextcloud calendars** | Every Nextcloud calendar on the wall, each in its own Nextcloud color, updating when you recolor it in Nextcloud | `BURROW_CAL_FAMILY_CALDAV_URL` / `_USERNAME` / `_PASSWORD` (app password); filter with `_CALDAV_CALENDARS` / `_CALDAV_EXCLUDE` |
| **Home Assistant app** | Hearth in the menu of the Home Assistant app on every phone; groceries, tasks, dinner and pet care as lists and buttons that stay in step with the wall; alerts with a Done button | [Set it up](docs/HOME-ASSISTANT.md) |
| **Phone alerts by automation** | The older way: a Home Assistant phone notification when a task is checked off or an event is added on the wall. Not together with the row above, which has its own alerts | `BURROW_HA_EVENTS=on` + `examples/home-assistant/burrow-phone-alerts.yaml` |
| **Grown-ups on the Tasks card** | Adults with a task today show on the wall next to the kids | `BURROW_WALL_ADULT_TASKS=on` or the settings menu |
| **Server health pill** | A small red pill at the top of the wall while a home server stops answering | `BURROW_HEALTH_CHECKS=Name=URL,...` or the settings menu |
| **Pet care card** | Fed / Walk buttons (add Meds or anything else later); green when done, red when due again; tap again within 10 min to undo | `data/pets.local.json` (copy `data/pets.example.json`) or the settings menu |
| **New tonight** | Today's Sonarr episodes and newly downloaded Radarr movies, read-only | `BURROW_SONARR_URL/_KEY`, `BURROW_RADARR_URL/_KEY` |
| **Outside** | The house in the real weather: a photo-style picture under a living sky, its windows lit by the real lights, labels for the doors, the car and the lights, and a forecast you drag to see the house later tonight. A page on the wall and the phones, the sky behind the home board, or the resting screen ([guide with pictures](docs/LIVE-HOUSE.md)) | `BURROW_OUTSIDE=page` |
| **Together** | A private corner for the two adults, on their own phones: where everyone is, love notes, date night, dog care, a movie you both want, dinner ideas, memories, goodnight and the utility room. The wall can show it to look at, if you allow that ([guide with pictures](docs/together/README.md)) | `data/together.local.json` |
| **Settings menu** | A faint gear in the wall's bottom-right corner opens a PIN-locked menu for all of the above; locks after 2 minutes with no taps | `BURROW_SETTINGS_PIN` (4 to 8 digits) |
| **Holiday looks** | For New Year, Valentine's, St. Patrick's, Easter, Fourth of July, Halloween, Thanksgiving and Christmas: the season's colors, drifting pieces (snow, bats, stars, leaves...), card trim, a tappable motif by the house name, a greeting on the day, timed visitors (sleigh, ghost, turkey, fireworks...) and a hidden find each day. Tap the house name 5 times for fireworks; marking the dog's walk sends a dog across the wall. The layout never changes | On by default; off with `BURROW_HOLIDAY_LOOKS=off` or the settings menu; try one with `BURROW_HOLIDAY_PREVIEW=halloween` |

The pet care card and New tonight share the spot the verse card used to have. The verse card comes back if neither is set up, or with the settings menu's "Verse card" switch.

### Secrets

API keys, tokens and passwords live only in `.env`. The settings menu never stores or shows them; it only says whether each one is set. `data/family.local.json`, `data/pets.local.json` and `data/together.local.json` are gitignored, so real names never reach this public repo.

## Our setup

```
 Kitchen wall                      Home servers
┌───────────────────────────┐     ┌──────────────────────────────────────┐
│ 27" capacitive touch      │     │ TrueNAS apps: Home Assistant,        │
│ Raspberry Pi 5 (8 GB)     │────▶│   Nextcloud, Immich, Jellyfin,       │
│ ReSpeaker Lite USB mic    │ LAN │   Sonarr, Radarr                     │
│ Chromium kiosk -> /panel  │     │ Portainer: Hearth (docker compose)   │
└───────────────────────────┘     └──────────────────────────────────────┘
```

- **Hearth** runs as a Docker Compose stack (`docker-compose.yml`) on the home server; the Pi only shows `/panel` in a kiosk browser.
- **Home Assistant** (`BURROW_HASS_URL` / `BURROW_HASS_TOKEN`) drives lights on the map, phone alerts and the voice assistant. The other way round, its app shows Hearth on the phones ([how](docs/HOME-ASSISTANT.md)).
- **Calendars** come from Nextcloud over CalDAV; **photos** from Immich (`BURROW_IMMICH_*`).
- **Voice**: the ReSpeaker Lite is a USB mic, so skip the 2-Mic HAT overlay step in the Pi setup script and point `WALL_AUDIO_SOURCE_MATCH` at the USB mic.
- **Room presence** (planned): ESP32 BLE proxies in each room + the Bermuda integration in Home Assistant, with a BLE tag on the dog, shown as customizable name tags on the map.

## Quick start (this fork)

```bash
git clone https://github.com/matthewbunn/the-hole.git hearth
cd hearth
cp .env.example .env                                  # fill in what you use
cp data/pets.example.json data/pets.local.json        # optional: pet care card
bun install && bun run seed && bun run build && bun start
```

Then open `http://<server>:7780/panel` on the wall and `http://<server>:7780/` on phones. Every option above is documented in `.env.example`.

---

# The Burrow (upstream)

**Own your family calendar, chore board, reward currency, moving-photo newspaper, and home dashboard—without a locked-down screen, a monthly subscription, or a cloud account.**

Built for **Video 577 ("We Beat Skylight Calendar")**, **The Burrow** is a local-first family portal (`/`) and 1920×1080 kitchen wall dashboard (`/panel`) powered by **Bun + TypeScript + React + SQLite**.

- **Run it anywhere**: starts in 30 seconds with `bun start` or `docker compose up -d` on any laptop, Mac Mini, Windows/Linux PC, Synology/Unraid NAS, Proxmox VM, or Raspberry Pi.
- **Put it on any screen**: open `/panel` on an old iPad on the kitchen counter, an Android tablet, any web browser, a TV, or a 27-inch touchscreen monitor on the wall. Open `/` on parents' phones and laptops.
- **Use whatever tools you want**: works **100% standalone out of the box** with zero `.env` keys required (using built-in demo providers and local SQLite; demo mode is on by default when integrations are unconfigured, and setting `BURROW_DEMO_MODE=off` disables all sample demo data immediately). If you happen to run Google Calendar, Home Assistant, Immich, or Music Assistant, each one connects independently—or you can paste a prompt from [`PROMPTS.md`](PROMPTS.md) into Claude Code, Codex, or Cursor to swap in whatever tools you actually own.

![The Burrow 1920x1080 Kitchen Wall Home Board](docs/screenshots/wall-home.png)

---

## Quickstart (30 Seconds · Zero API Keys Required)

### Option A: Run with Bun (Mac, Linux, Windows, Pi)

```bash
git clone https://github.com/theNetworkChuck/the-burrow.git
cd the-burrow

bun install
bun run seed     # Creates var/burrow.sqlite with demo family accounts & wall PINs 1111-4444
bun run build    # Builds the Vite React client into client/dist
bun start        # Listening on http://localhost:7780
```

### Option B: Run with Docker Compose (Any Docker Host or NAS)

```bash
git clone https://github.com/theNetworkChuck/the-burrow.git
cd the-burrow

docker compose up -d
```

The container automatically seeds `/app/var/burrow.sqlite` (persisted in the `burrow-data` Docker volume, or on your host at `./var` if you run `mkdir -p var` and use a bind mount) on first boot. To customize your family roster in Docker without rebuilding the image, copy or write your custom roster to `/app/var/family.local.json` inside the persistent `burrow-data` volume (for example: `docker compose cp data/family.local.json burrow:/app/var/family.local.json && docker compose exec burrow bun run reset-family --yes`), or set `BURROW_FAMILY_CONFIG`.

### Open Your Screens

- **Kitchen Wall Dashboard (1920×1080, login-free on LAN)**: [`http://localhost:7780/panel`](http://localhost:7780/panel)
- **Family Portal (Phone & Desktop)**: [`http://localhost:7780/`](http://localhost:7780/) (initial parent sign-in credentials are written to `var/initial-credentials.txt` on first seed, or in Docker via `docker compose exec burrow cat /app/var/initial-credentials.txt`; kids' demo wall PINs are `1111`, `2222`, `3333`, `4444`).

---

## What Ships in the Starter (The 8 Core Modules)

| Module | Wall Surface (`/panel`) | Family Portal (`/`) | Standalone vs. Connected |
|---|---|---|---|
| **Calendar** (`calendar`) | **Today Card** with face rings + **THE DAY** (Week & Month views, PIN/voice event add, automatic 60-day birthday & holiday countdowns) | `/calendar` schedule & countdown manager | Boots with relative-to-today demo events and supports standalone local SQLite event creation; optionally mirrors Google Calendar (`BURROW_CAL_*`). |
| **Tasks & Burrow Koin** (`tasks`) | **Tasks Card** with live progress rings, **Burrow Koin** balances, Zone Mode chore timer takeover, and PIN-gated reward shop (`FAMILY`) | `/tasks` parent task editor, coin pay table, & reward approvals | 100% local SQLite with append-only coin ledger (`tasks_koin`); optional Home Assistant `script.zone_mode` cues. |
| **Groceries & Dinner** (`grocery`) | **Tonight's Dinner** banner at the foot of Today + voice update door | `/grocery` shared shopping list & weekly dinner planner | 100% local SQLite (`grocery/dinner.md` export). |
| **Pensieve & The Daily Burrow** (`pensieve`) | **On This Day** tilted photo card, full-screen **Memories** album viewer, and **The Daily Burrow** moving-photo newspaper screen saver | `/pensieve` photo memories & face chooser | Boots with synthetic photos and looping H.264 MP4 motion clips; optionally connects to Immich (`BURROW_IMMICH_*`). |
| **The Owlery** (`owlery`) | Pinned yellow **Note Slip** beside today's photo + full-screen **finger-drawing Note Board** | `/owlery` ink pad & family owl mail | 100% local SQLite (`owlery_note_sheets` & `owlery_letters`). |
| **The Marauder's Map** (`map`) | **THE HOUSE** interactive 2-floor etched-ink floorplan with tap-to-toggle room candles, house spells, header **Weather**, and **Timers** | `/map` room & device controls | Ships with a 19-room, 2-floor sample house and demo weather; optionally connects to Home Assistant (`BURROW_HASS_*`). |
| **Music** (`music`) | **Music Card** on the home board with play/pause and room speaker picker | `/music` household favorites (`music_hearts`) & home speakers (`music_home_speakers`) | Boots with demo speaker queues; optionally connects to Music Assistant (`BURROW_MUSIC_ASSISTANT_*`, `BURROW_MUSIC_SPEAKERS`), with live speaker playback routed through Home Assistant speaker entities (`BURROW_HASS_URL` + `BURROW_HASS_TOKEN`). |
| **The Remembrall** (`scriptorium`) | **Verse / Memory Card** at bottom-right of the home board | `/remembrall` shared decks with per-person FSRS-6.0 spaced repetition | 100% local SQLite seeded from `data/family-verses.md` and `data/family-catechism.md`. |

### The Daily Burrow (Moving-Photo Front Page)

When the kitchen wall sits idle, it transforms into **The Daily Burrow**—a MinaLima-inspired broadsheet newspaper featuring "On This Day" family headlines and continuously looping H.264 motion clips. Touch anywhere on the glass to return instantly to the home board.

![The Daily Burrow Moving-Photo Newspaper](docs/screenshots/daily-burrow.png)

### The Two-Floor Sample Marauder's Map (`THE HOUSE`)

Tap **THE HOUSE** in the bottom dock to open the interactive two-floor architectural map (`Living Room`, `Kitchen`, `Dining Room`, `Entry`, `Study`, `Upstairs Hall`, `Primary Bedroom`, `Kids Room 1`, `Kids Room 2`, `Bath`). In demo mode, tapping any candle, spell, or TV remote button updates the in-memory house state immediately.

![The Two-Floor Marauder's Map](docs/screenshots/wall-map.png)

---

## Make It Yours with AI (`PROMPTS.md` & `AGENTS.md`)

The real point of Video 577 isn't that you should copy our exact house—it's that **software is now personal**. You can open an AI coding agent in this folder and reshape the entire app around your family in minutes:

1. **[`PROMPTS.md` — 6 Copy-Paste AI Customization Prompts](PROMPTS.md)**
   - **Prompt 1 (`Interview Me & Customize Our Family Portal`)**: Your AI interviews you about your family members, kids' ages, chore rewards, and screens, writes your personal roster to gitignored `data/family.local.json` (so public GitHub forks never commit real children's names, birthdays, or PINs!), and runs `bun run reset-family --yes` (or in Docker: `docker compose cp data/family.local.json burrow:/app/var/family.local.json && docker compose exec burrow bun run reset-family --yes`, or via `BURROW_FAMILY_CONFIG`).
   - **Prompt 2 (`Swap or Remove External Integrations`)**: Replace Immich with a local photo folder, replace Google Calendar with an `.ics` URL, or remove smart-home/music cards for a simpler board.
   - **Prompt 3 (`Draw Our House Map from a Floorplan Image`)**: Hand your AI a photo or sketch of your floorplan to generate custom etched-ink room SVGs in `client/public/map/plan/rooms/`.
   - **Prompt 4 (`Build a Brand-New Module`)**: Add a new module through the one-line `server/modules/index.ts` contract.
   - **Prompt 5 (`Mockup a New Screen First`)**: Generate a standalone HTML mockup before editing React components.
   - **Prompt 6 (`Optional Voice Assistant & Home Assistant Wiring`)**: Customize the Home Assistant YAML and voice webhooks for your entities.
2. **[`AGENTS.md` / `CLAUDE.md` — The AI Agent Operating Manual](AGENTS.md)**
   - Auto-loaded by Claude Code, Codex, Cursor, and Antigravity. Teaches your AI the `"shared content, per-person state"` SQLite pattern, the 1-line module contract, the 1920×1080 no-scroll wall geometry rules, and the CSS/React guardrails.
3. **`bun run verify-custom` (`tools/verify-custom.ts`)**
   - Automated validator that every prompt runs to verify `data/family.json` (and `data/family.local.json`), Map room/SVG parity, CSS token rules, `AGENTS.md` references, and TypeScript compilation.

---

## Optional: How NetworkChuck Built the Physical Wall in Video 577

Want to build the exact 27-inch kitchen touchscreen and "Hey Pat" local voice satellite from the video? Again, **this hardware is 100% optional**—an iPad on a stand or any browser works great—but everything from the video is documented and ready to use:

- **[`docs/VIDEO-577-BUILD.md`](docs/VIDEO-577-BUILD.md)** — Full walkthrough covering the Waveshare 27" capacitive touch monitor, Raspberry Pi 5 (8GB), Keyestudio ReSpeaker 2-Mic Pi HAT v1.0 (`wm8960-soundcard` overlay), PipeWire split HDMI-speaker / HAT-mic routing, Wayland Chromium kiosk flags, and Linux Voice Assistant pairing.
- **[`examples/video-577-pi-and-ha/wall/`](examples/video-577-pi-and-ha/wall/)** — Generic, env-driven `setup-pi.sh` (supports `--dry-run`), `kiosk.service`, `pipewire-wall.sh`, `lva_launch.py` (`WALL_ONE_ASK=1` + `cancel_run`), and `probe_cancel.py`.
- **[`examples/video-577-pi-and-ha/home-assistant/pat-and-zone-mode.yaml`](examples/video-577-pi-and-ha/home-assistant/pat-and-zone-mode.yaml)** — Ready-to-import Home Assistant `script.zone_mode` and `rest_command` webhooks for Pat's 3 voice webhook doors (`/api/m/grocery/dinner/voice`, `/api/m/calendar/countdowns/voice`, `/api/m/calendar/events/voice`) plus `/api/m/tasks/zone-mode/start` (using a parent-bound `tasks:keeper` token with `{"via": "voice"}`).

---

## Privacy, Network Traffic & LAN Security

The Burrow stores all durable data in a single local SQLite file (`var/burrow.sqlite`) and exports human-readable Markdown and JSON snapshots via `bun run export`. It contains **zero analytics, zero tracking beacons, and zero cloud phone-home calls**.

| Destination | Env Keys | When Called |
|---|---|---|
| **None (Default Demo / Standalone Mode)** | *(none, or `BURROW_DEMO_MODE=off`)* | **Zero outbound network requests.** Calendar, Tasks, Groceries, Owlery, Pensieve, Map, Music, and Remembrall run 100% locally. Demo mode is on by default when integrations are unconfigured; setting `BURROW_DEMO_MODE=off` disables all sample demo data immediately. |
| **Google Calendar API** (`oauth2.googleapis.com`, `www.googleapis.com`) | `BURROW_CAL_*` | Only when configured to mirror or add events to your Google Calendar. |
| **Home Assistant / Music Assistant** (Local LAN) | `BURROW_HASS_*`, `BURROW_MUSIC_ASSISTANT_*`, `BURROW_MUSIC_SPEAKERS` | Only when configured to sync local smart-home states, weather, or speakers (live Music Assistant playback routes through Home Assistant speaker entities via `BURROW_HASS_URL` + `BURROW_HASS_TOKEN`). |
| **Immich** (Local LAN) | `BURROW_IMMICH_*` | Only when configured to pull On-This-Day family photos and faces from your local Immich server. |
| **Optional AI Providers** (`server/ai.ts`: Anthropic, OpenAI, Gemini) | `BURROW_ANTHROPIC_KEY` (`ANTHROPIC_API_KEY`), `BURROW_OPENAI_KEY` (`OPENAI_API_KEY`), `BURROW_GEMINI_KEY` (`GEMINI_API_KEY`) | Only when explicitly configured and an admin triggers Remembrall study-question drafting or card illustration generation. |

- **Reverse-Proxy & Public-Tunnel Protection (`/api/panel*` → 404)**: `/api/panel` and `/api/panel/*` unconditionally block `cf-connecting-ip` with HTTP `404` and reject reverse-proxy headers (`x-forwarded-for`, `x-real-ip`, `forwarded`, `true-client-ip`) unless `BURROW_TRUST_PROXY=1` is set for a local LAN reverse proxy.
- **Trusted Wall Subnet Fence (`BURROW_WALL_NETS`)**: All login-free wall writes (Note pad saves, Timers, Burrow Koin requests, Calendar wall adds, Map/Music device controls, and Pat voice webhooks) and full photo album browsing are restricted to source IPs listed in `BURROW_WALL_NETS` (defaulting to loopback `127.0.0.1,::1` when unset, and supporting the `private` / `lan` shorthand for RFC1918 private networks such as `192.168.1.1/24` or `10.0.0.1/8`). See [`SECURITY.md`](SECURITY.md) for details.

---

## Useful Commands

```bash
bun start                        # Start the server on http://0.0.0.0:7780
bun run dev                      # Start with hot reload
bun run build                    # Build the React client (client/dist)
bun run seed                     # Seed initial database from data/family.local.json or data/family.json
bun run reset-family --yes       # Checkpoint WAL, archive var/burrow.sqlite, and reseed cleanly
bun run verify-custom            # Validate family config, Map rooms/SVGs, CSS tokens, AGENTS.md, and TypeScript
bunx tsc --noEmit                # Typecheck server, client, shared, and tools
bun test                         # Run the test suite
bun run export                   # Export all durable tables to human-readable Markdown/JSON
bun run restore-drill            # Rebuild a fresh DB from export/ and verify every table matches
bun run roundtrip                # Prove export -> restore -> export is byte-identical
```

---

## License

Released under the **[MIT License](LICENSE)** (`Copyright (c) 2026 NetworkChuck`). Fork it, point your AI at [`PROMPTS.md`](PROMPTS.md) (which writes your personal family roster to gitignored `data/family.local.json`), and make it your family's own.
