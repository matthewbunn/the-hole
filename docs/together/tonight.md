# Tonight Together

Sign in separately on your phones. Add a title to the suggestion pile or browse movies from your shared Jellyfin profile. Swipe right for **Yes**, left for **Pass**, or use the buttons. You can revisit either choice. When you both say yes the movie appears under **Our matches**.

Suggestions are shared immediately. The other person sees your choice only when you match. Your private export contains suggestions and both sets of votes, so protect it like the database. If the Together wall is enabled, it shows matches, unfinished movies and recent releases. Voting and playback stay on the phones.

## Connect a shared library

All integrations are optional. For Jellyfin, set these server environment variables locally and restart Hearth. Use a shared viewing profile so neither person needs to expose their individual viewing history.

```dotenv
BURROW_JELLYFIN_URL=http://jellyfin.lan:8096
BURROW_JELLYFIN_USER=00000000000000000000000000000000
BURROW_JELLYFIN_KEY=replace-me
```

Use the profile's user ID from its Jellyfin dashboard URL and an API key created in the Jellyfin dashboard. Keep the key in the server environment. The server checks for up to 80 recently added unwatched movies and eight in-progress movies every two minutes while in use. During an outage it labels the last successful read as stale and disables playback. The list still works without an account. You can remove a saved vote even after a movie leaves the recent shelf.

The existing Sonarr and Radarr calendars feed **New tonight**. Configure either or both using `BURROW_SONARR_URL`, `BURROW_SONARR_KEY`, `BURROW_RADARR_URL` and `BURROW_RADARR_KEY`. Addresses saved in wall settings take precedence. New episodes show a season and episode number when available. A movie is listed when Radarr has its file.

## Play on the TV and dim the lights

Add the optional `tonight` section in `data/together.local.json`. Omit any unused fields.

```json
{
  "tonight": {
    "webUrl": "https://media.example.org",
    "deviceId": "replace-with-your-jellyfin-device-id",
    "autoPlayOnMatch": false,
    "movieEvent": false
  }
}
```

- `webUrl` is the Jellyfin base address reachable from your phones. It enables links to Jellyfin Web. The browser signs in separately.
- `deviceId` is the exact device ID of a Jellyfin client that supports remote control. Find it under Devices in the Jellyfin dashboard. Open that client under the shared profile before tapping **Play on TV**. Hearth checks the session and sends the resume position when available.
- Setting `autoPlayOnMatch` to true lets the second yes immediately send PlayNow to that TV. This may interrupt another program. Leave it false to choose when to start. Repeated playback requests within 15 seconds are suppressed.
- Setting `movieEvent` to true asks the configured Home Assistant connection to send `burrow_movie_started` after Jellyfin accepts a TV playback request. Acknowledgment means the server accepted the request. The TV may still be buffering. The event includes the item ID only.

Example Home Assistant automation for an existing scene, after replacing the entity ID.

```yaml
alias: Dim the lounge for movie night
triggers:
  - trigger: event
    event_type: burrow_movie_started
actions:
  - action: scene.turn_on
    target:
      entity_id: scene.movie_night
mode: single
```
