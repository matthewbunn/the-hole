# Hearth in the Home Assistant app

![Four phones: Hearth in the menu of the Home Assistant app, Hearth's own home screen inside the app, the groceries as a list, and an alert with the buttons Done and In an hour](screenshots/home-assistant.jpg)

*Sample family. The alert is drawn, with its real words.*

Hearth keeps everything. Home Assistant shows it, and changes it there, so the wall and every phone always agree.

```
 Phones, computers              Home Assistant               Hearth
┌─────────────────────┐      ┌──────────────────┐      ┌───────────────────┐
│ Home Assistant app, │ ───▶ │ this integration │ ───▶ │ groceries, tasks, │ ───▶  kitchen
│ at home or away     │ ◀─── │                  │ ◀─── │ calendar, pets    │ ◀───  wall
└─────────────────────┘      └──────────────────┘      └───────────────────┘
```

## Set it up

You need Home Assistant 2026.10 or newer, and a Hearth of the same age as this page: update Hearth first.

1. **Install.** Open **[this link](https://my.home-assistant.io/redirect/marketplace_repository/?owner=matthewbunn&repository=the-hole&category=integration)**. It leads to Hearth in the Marketplace of your own Home Assistant. Tap **Add**, then **Install**. The first time, the Marketplace shows a warning and asks you to connect a GitHub account.
2. **Connect.** The form opens by itself. Fill in the address you use for Hearth at home, such as `http://192.168.1.20:7780`, and a Keeper's name and password. The password is used once and not kept.
3. **Open it.** Open Hearth in the Home Assistant menu. Without a personal Hearth session the family calendar opens. Select **Sign in to the full Hearth** for personal pages.
4. **Choose the alerts.** **Settings > Devices & services > Hearth**, then the gear: which phones, about what, and the quiet hours.

<details>
<summary>The link or the form did not open, or there is no Marketplace</summary>

- No link: **Settings > Marketplace > Add from link**, and paste `matthewbunn/the-hole`.
- No form: **Settings > Devices & services > Add integration**, then search for Hearth. Restart Home Assistant first if it is not there.
- No Marketplace (before 2026.11): copy the folder `custom_components/hearth` of this repository into the folder `custom_components` beside Home Assistant's `configuration.yaml`, restart, and add the integration as above.

</details>

## Calendar without a second password

Bookmark `/hearth/kiosk` on your Home Assistant address for a shared tablet. In Home Assistant kiosk mode, opening Hearth from the menu also selects this view. The calendar uses the existing Home Assistant session and requires read access to the Hearth calendar entity. The kiosk never needs a Hearth password. It shows only the family feed, including titles, times and locations. It excludes work events, project deadlines, account details and edit controls. The calendar refreshes every minute while visible and on return to the page.

Update both Hearth and the Home Assistant integration (1.1.0 or later), then restart Home Assistant. A previous integration cannot serve the kiosk data. The personal portal still uses its own cookie. Signing into Home Assistant alone does not sign anyone into a personal Hearth account.

For a directly connected kitchen display, the existing LAN-only `/panel` remains separate. Keep the wall network allowlist narrow.

## What you get

| In the app | What it does |
|---|---|
| **Hearth** in the menu | All of Hearth's own screens |
| **To-do lists** | Groceries, and what each person has to do today. Add, tick, rename: it all goes both ways |
| **Calendar** | The calendars of Hearth, to read |
| **Overview > Devices**, your pet | A button for each thing it needs, when that was last done, and whether it is due |
| **Overview > Devices**, Hearth | Dinner tonight, to read and to change, and the next countdown |
| **Alerts** | A pet is due for something, somebody ticked a task, an event is new |

What you change in the app is in Hearth at once, and the wall shows it within a minute. What changes on the wall or in Hearth is in the app within five seconds; an event from a synced calendar, or a new pet, can take a minute.

**Alerts about a pet have two buttons**, Done and In an hour. On an iPhone, hold the alert to see them. When somebody taps Done, or does it on the wall, the alert leaves every phone. In the quiet hours nothing is sent; when they end you hear what is still open.

## Good to know

- **By voice:** "add milk to Hearth groceries" works with Home Assistant's assistant.
- **The older alerts:** switch off `BURROW_HA_EVENTS` and the automation from `examples/home-assistant/`, or everything is told twice.
- **Updates:** Home Assistant offers one after every change to this repository, also when only the wall changed. It takes a restart of Home Assistant.
- **The kitchen wall** (`/panel`) has no sign-in, so it cannot be opened through Home Assistant.
- **Leaving:** delete the integration, and its key to Hearth ends with it. A Keeper can also end the key in Hearth, under **Keeper > Agent keys**.
- **Trust:** inside the app, Hearth's screens run at Home Assistant's own address, so they could do there what you can do. Connect only a Hearth that you run yourself.

## For whoever changes it

| Part of `custom_components/hearth/` | Its work |
|---|---|
| `config_flow.py` | The form. Trades a Keeper's sign-in for a token with only the scopes named there |
| `coordinator.py` | Looks at `GET /api/pulse` every five seconds, and reads Hearth again when the number moved |
| `proxy.py`, `panel/hearth-panel.js` | Hearth's screens in the menu, passed on below `/api/hearth/ui`. The browser shows a key, a cookie that ends with its sign-in to Home Assistant |
| `todo.py`, `calendar.py`, `button.py` and so on | The lists and buttons |
| `alerts.py` | The alerts |

Hearth learns from the header `X-Ingress-Path` that it is shown below another path. Its server puts the page there (`server/app.ts`), and its screens name every address with `placed()` (`client/src/base.ts`).

The tests start a real Hearth with the demo family, and a Home Assistant around it:

```bash
bun run build
uv run --no-project --python 3.14 --with-requirements test/home-assistant/requirements.txt pytest test/home-assistant
```
