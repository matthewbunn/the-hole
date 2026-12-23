# Hearth

**A kitchen wall screen and a family app for our house. It runs on our own server, with no subscription and no cloud account.**

![The kitchen wall on Christmas Eve, in dark red and gold with snow: today's calendar, dinner, music, everyone's tasks, a note, a photo, the dog's food and walk, and tonight's new shows](docs/screenshots/hearth-wall.jpg)

**[Look around](#look-around)** · **[Everything it adds](#everything-it-adds)** · **[Set it up](#set-it-up)** · **[How it fits together](#how-it-fits-together)** · **[Guides](#guides)**

Hearth is our version of NetworkChuck's [The Burrow](https://github.com/theNetworkChuck/the-burrow) (MIT), changed for two adults and a dog, with our own services in place of Google and Amazon. The people and the dog in the pictures are made up.

## Look around

### Outside

![A house in falling snow at dusk with lit windows, small labels for its lights and doors, a large clock and temperature, and a forecast along the bottom](docs/screenshots/outside.jpg)

The house in the weather it really has. Its windows light up with the real lights: touch one to switch it. Drag the forecast to see the house later tonight. [Guide](docs/LIVE-HOUSE.md)

### On every phone

![Four phones: Hearth in the menu of the Home Assistant app, Hearth's home screen inside the app, the groceries as a list, and an alert with the buttons Done and In an hour](docs/screenshots/home-assistant.jpg)

Hearth sits in the menu of the Home Assistant app. Tick the milk on a phone, and it is ticked on the wall. [Guide](docs/HOME-ASSISTANT.md)

### Together

![Four phones: the Together card on Home, the Together page with its nine tiles, a love note being written, and the dog's care with Done buttons](docs/together/phones.jpg)

A private corner for the two adults: love notes, date night, dog care, dinner ideas, goodnight. Nobody else can open it, and the wall shows it only if you turn that on. [Guide](docs/together/README.md)

### Dressed for the holidays

![The same wall on Halloween with a ghost, at New Year with fireworks, on Valentine's Day with hearts, and on the Fourth of July with bunting and fireworks](docs/screenshots/holidays.jpg)

Eight holidays bring their own colors, a visitor, and one hidden thing to find each day. Tap the house name five times for fireworks, on any day.

## Everything it adds

| What | What you see, and what turns it on |
|---|---|
| **Outside** | The house under the real sky<br>`BURROW_OUTSIDE=page` |
| **Home Assistant app** | Hearth on every phone, with lists, buttons and alerts<br>[Install it](docs/HOME-ASSISTANT.md#set-it-up) |
| **Together** | Nine private pages for two people<br>[`together.local.json`](docs/together/README.md#turn-it-on) |
| **Holiday looks** | Colors, decorations and visitors<br>On by itself |
| **Nextcloud calendars** | Every calendar, in its Nextcloud color<br>`BURROW_CAL_FAMILY_*` |
| **Pet care** | Fed and Walk: green when done, red when due<br>`pets.local.json` |
| **New tonight** | Today's episodes and new movies<br>`BURROW_SONARR_*` `BURROW_RADARR_*` |
| **Grown-ups' tasks** | Adults on the Tasks card, next to the kids<br>`BURROW_WALL_ADULT_TASKS` |
| **Server health** | A red pill while a home server does not answer<br>`BURROW_HEALTH_CHECKS` |
| **House name** | Your own name at the top of the wall<br>`BURROW_HOUSE_NAME` |
| **Settings menu** | A faint gear in the wall's corner, behind a PIN<br>`BURROW_SETTINGS_PIN` |

Every `BURROW_` name goes into `.env` and is explained in [`.env.example`](.env.example). The `.json` files are described [below](#2-make-it-yours).

<details>
<summary><b>Good to know</b></summary>

- **Settings menu:** it changes the house name, pet care, servers, New tonight, the wall's cards and Outside without touching a file. It locks after two minutes without a tap.
- **Pet care:** a wrong tap can be undone within 10 minutes: tap again.
- **Verse card:** pet care and New tonight take its place. It comes back when both are off, or with its switch in the settings menu.
- **Calendars:** `BURROW_CAL_FAMILY_CALDAV_URL`, `_USERNAME` and `_PASSWORD`, with a Nextcloud app password. `BURROW_CAL_FAMILY_CALDAV_CALENDARS` shows only the ones you name, `BURROW_CAL_FAMILY_CALDAV_EXCLUDE` leaves some out.
- **Holidays:** see one today with `BURROW_HOLIDAY_PREVIEW=halloween`, or switch them all off with `BURROW_HOLIDAY_LOOKS=off`.
- **Alerts without the app:** `BURROW_HA_EVENTS=on` with [this automation](examples/home-assistant/burrow-phone-alerts.yaml). Use this or the app's own alerts, or everything is told twice.

</details>

## Set it up

### 1. Start it

```bash
git clone https://github.com/matthewbunn/the-hole.git hearth
cd hearth
cp .env.example .env   # all optional
docker compose up -d --build
```

- **Wall:** `http://<server>:7780/panel`
- **Phones and computers:** `http://<server>:7780/`

It starts with a made-up family, so you can look around first. This shows the passwords:

```bash
docker compose exec burrow cat /app/var/initial-credentials.txt
```

### 2. Make it yours

Everything private lives in these files: `.env` beside this page, the others in `data/`. Git and the container image leave them all out.

| File | What is in it |
|---|---|
| `.env` | Addresses, keys and switches ([example](.env.example)) |
| `family.local.json` | Your family ([example](data/family.json)) |
| `pets.local.json` | Your pets and their buttons ([example](data/pets.example.json)) |
| `house.local.json` | Lights and doors for Outside ([example](data/house.example.json)) |
| `house/` | Pictures of your own house ([how](docs/LIVE-HOUSE.md#your-own-house)) |
| `together.local.json` | The two people ([how](docs/together/README.md#turn-it-on)) |

Write your family file, then start over with it. The old database is kept as a backup.

```bash
docker compose cp data/family.local.json burrow:/app/var/
docker compose stop
docker compose run --rm burrow bun run reset-family --yes
docker compose up -d
```

Copy the other files in the same way. `.env` already has a line for each one: take off the `#`, then run `docker compose up -d`.

### 3. Get the newest version

Your data stays.

```bash
git pull && docker compose up -d --build
```

<details>
<summary><b>Without Docker</b></summary>

```bash
bun install && bun run seed && bun run build && bun start
```

The passwords are in `var/initial-credentials.txt`. To start over with your own family, stop Hearth and run `bun run reset-family --yes`.

</details>

## How it fits together

![The kitchen wall talks to Hearth directly, only at home. Phones use the Home Assistant app, at home or away, and Home Assistant passes everything on to Hearth and back. Hearth reads calendars from Nextcloud, photos from Immich, and new shows from Sonarr and Radarr](docs/how-it-fits.svg)

- **The wall** is a Raspberry Pi 5 with a full-screen browser on `/panel`. It has no sign-in, so it answers nothing that comes in through a proxy or a tunnel, and only addresses in `BURROW_WALL_NETS` can change something.
- **Home Assistant** gives the lights, sensors and weather (`BURROW_HASS_URL`, `BURROW_HASS_TOKEN`, `BURROW_WEATHER_ENTITY`).
- **Photos** come from Immich (`BURROW_IMMICH_URL`, `BURROW_IMMICH_KEY`).
- **Voice** uses a ReSpeaker Lite USB microphone. In the [Pi guide](docs/VIDEO-577-BUILD.md), skip the step for the 2-Mic HAT, and set `WALL_AUDIO_SOURCE_MATCH` to the USB microphone.
- **Next:** who is in which room, with an ESP32 in each room, Bermuda in Home Assistant, and a tag on the dog.

**Secrets:** keys, tokens and passwords live only in `.env`. The settings menu never shows or keeps them. It only says which ones are set.

## Guides

| About | Read |
|---|---|
| Outside, and pictures of your own house | [LIVE-HOUSE.md](docs/LIVE-HOUSE.md) |
| Hearth in the Home Assistant app | [HOME-ASSISTANT.md](docs/HOME-ASSISTANT.md) |
| Together, page by page | [together/README.md](docs/together/README.md) |
| The Raspberry Pi, the touch screen and the voice | [VIDEO-577-BUILD.md](docs/VIDEO-577-BUILD.md) |
| Who can reach what | [SECURITY.md](SECURITY.md) |
| Changing Hearth with an AI | [AGENTS.md](AGENTS.md), [PROMPTS.md](PROMPTS.md) |

---

# The Burrow (upstream)

Everything from the original project still works. This is its own manual, unchanged.

<details>
<summary><b>Open the manual of The Burrow</b></summary>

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

</details>
