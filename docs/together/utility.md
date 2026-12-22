# Utility room

Connect Home Assistant with the existing `BURROW_HASS_URL` and `BURROW_HASS_TOKEN` environment settings. In Home Assistant, open **Developer tools → States** and choose entities for the services you want to watch. For example, use Ping for the internet connection, a Docker status integration for a container, and the used-space and pool-health sensors from your NAS integration. Hearth only reads the Home Assistant cache. It needs no Docker socket or NAS password.

Add a `utility` section to your private Together configuration. Set `room` to the [room ID](../../server/modules/map/rooms.ts) that holds your server. Replace these examples with your own IDs. The wall can show the labels and readings, so choose sensors with non-sensitive values.

```json
{
  "utility": {
    "room": "study",
    "monitors": [
      { "kind": "nas", "label": "Main pool", "entity": "sensor.pool_health", "healthy": "ONLINE" },
      { "kind": "storage", "label": "Photo archive", "entity": "sensor.pool_used_percent", "warnAt": 85 },
      { "kind": "docker", "label": "Jellyfin", "entity": "sensor.jellyfin_container", "healthy": "running" },
      { "kind": "backup", "label": "Last offsite copy", "entity": "sensor.last_successful_backup", "maxHours": 30 },
      { "kind": "network", "label": "Internet", "entity": "binary_sensor.internet_reachable" },
      { "kind": "device", "label": "Zigbee bridge", "entity": "binary_sensor.bridge_connected" }
    ],
    "rate": 0.16,
    "currency": "USD",
    "power": [
      { "room": "study", "label": "Computer", "entity": "sensor.desk_power", "standby": 8 },
      { "room": "living", "label": "TV", "entity": "sensor.tv_power", "standby": 4 }
    ]
  }
}
```

## Reading the indicators

- Storage expects **percent used** with unit `%`. The warning starts at `warnAt`, default 85.
- Backup expects the ISO timestamp of the last successful run with a time zone, for example `2026-04-23T03:15:00Z`. It warns after `maxHours`, default 30.
- Other monitors accept a single expected `healthy` value, ignoring case. Without one, `on`, `ok`, `healthy`, `online`, `running`, `connected` and `up` count as healthy. Use `"healthy": "off"` for a binary fault sensor.
- Supported entity domains are `sensor`, `binary_sensor` and `switch`. Each list accepts up to 100 entries. A disconnected Home Assistant or missing reading shows as unknown. Sensors that stop updating should report unavailable in Home Assistant.

## Finding standby loads

Choose one meter per load. Use instantaneous power in W or kW. Avoid combining a circuit meter with the individual outlets on that circuit. With appliances idle, look for readings above each optional `standby` threshold in watts. Equipment in active use can also exceed the threshold.

Set `rate` to your electricity cost per kWh and `currency` to a three-letter currency code. The estimate assumes measured demand stays constant for 24 hours. Missing meters are counted separately and excluded from the total. Hearth keeps no power history here.
