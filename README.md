# Hearth

**A kitchen wall screen and a family app for our house. It runs on our own server, with no subscription and no cloud account.**

![The kitchen wall on Christmas Eve, in dark red and gold with snow: today's calendar, dinner, music, everyone's tasks, a note, a photo, the dog's food and walk, and tonight's new shows](docs/screenshots/hearth-wall.jpg)

**[Look around](#look-around)** · **[Everything it adds](#everything-it-adds)** · **[Set it up](#set-it-up)** · **[How it fits together](#how-it-fits-together)** · **[Guides](#guides)**

Hearth is our version of [NetworkChuck's family dashboard](https://github.com/theNetworkChuck/the-burrow) (MIT), changed for two adults and a dog, with our own services in place of Google and Amazon. The people and the dog in the pictures are made up.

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
| **Projects** | Kanban boards, sprints and issue tracking linked to Tasks and Calendar<br>[Guide](docs/PROJECTS.md) |
| **Nextcloud calendars** | Every calendar, in its Nextcloud color<br>`BURROW_CAL_FAMILY_*` |
| **Pet care** | Fed and Walk: green when done, red when due<br>`pets.local.json` |
| **New tonight** | Today's episodes and new movies<br>`BURROW_SONARR_*` `BURROW_RADARR_*` |
| **Keepers' tasks** | Keepers on the wall's Tasks card<br>On by itself, until `BURROW_WALL_ADULT_TASKS` is `off` |
| **Server health** | A red pill while a home server does not answer<br>`BURROW_HEALTH_CHECKS` |
| **House name** | Your own name at the top of the wall<br>`BURROW_HOUSE_NAME` |
| **Settings menu** | A faint gear in the wall's corner, behind a PIN<br>`BURROW_SETTINGS_PIN` |

Every `BURROW_` name goes into `.env` and is explained in [`.env.example`](.env.example). The `.json` files are described [below](#2-make-it-yours).

<details>
<summary><b>Good to know</b></summary>

- **Settings menu:** it changes the house name, pet care, servers, New tonight, the wall's cards and Outside without touching a file. It locks after two minutes without a tap.
- **Pet care:** a wrong tap can be undone within 10 minutes: tap again.
- **Calendars:** `BURROW_CAL_FAMILY_CALDAV_URL`, `_USERNAME` and `_PASSWORD`, with a Nextcloud app password. `BURROW_CAL_FAMILY_CALDAV_CALENDARS` shows only the ones you name, `BURROW_CAL_FAMILY_CALDAV_EXCLUDE` leaves some out.
- **Holidays:** see one today with `BURROW_HOLIDAY_PREVIEW=halloween`, or switch them all off with `BURROW_HOLIDAY_LOOKS=off`.
- **Alerts without the app:** `BURROW_HA_EVENTS=on` with [this automation](examples/home-assistant/hearth-phone-alerts.yaml). Use this or the app's own alerts, or everything is told twice.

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
| `floor-plan.local.json` | Your own rooms on the Map ([how](docs/FLOOR-PLAN.md)) |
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

<details>
<summary><b>Commands for working on the code</b></summary>

| Command | What it does |
|---|---|
| `bun run dev` | Starts with hot reload |
| `bun run verify-custom` | Checks the family file, map, styles, guides and types |
| `bun test` | Runs the test suite |
| `bun run export` | Writes everything as Markdown and JSON |
| `bun run restore-drill` | Rebuilds a database from that export and compares |

Your own family file is `data/family.local.json`. Git never sees it.

</details>

## License

[MIT](LICENSE). Hearth began as [NetworkChuck's project](https://github.com/theNetworkChuck/the-burrow), and his copyright notice stays.
