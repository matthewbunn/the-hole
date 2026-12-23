# Where’s everyone?

Connect Home Assistant using the existing `BURROW_HASS_URL` and `BURROW_HASS_TOKEN` settings. Keep both in your local environment. Add the relevant parts of this example to the private Together configuration. Each person should choose whether to share their location and use the wall.

```json
{
  "home": {
    "people": {
      "alex": {
        "room": "sensor.alex_area",
        "tracker": "person.alex",
        "headingHome": "binary_sensor.alex_heading_home",
        "eta": "sensor.alex_minutes_home",
        "near": "binary_sensor.alex_at_wall"
      },
      "sam": {
        "room": "sensor.sam_area",
        "tracker": "person.sam",
        "headingHome": "sensor.sam_direction_of_travel",
        "eta": "sensor.sam_minutes_home",
        "near": "binary_sensor.sam_at_wall"
      }
    },
    "dog": { "name": "Biscuit", "room": "sensor.collar_area" },
    "rooms": { "Great room": "living", "Mud room": "entry" },
    "welcomeLight": "light.entry",
    "history": false,
    "devices": {
      "Porch light": "light.porch",
      "Front door open": "binary_sensor.front_door",
      "Kitchen motion": "binary_sensor.kitchen_motion",
      "Washer running": "binary_sensor.washer_running"
    }
  }
}
```

- Use your own two usernames under `people`. All sensor fields are optional. Hearth reads the existing Home Assistant cache. A lost connection clears the live positions and greeting.
- For room detection, pair each ESP32 Bluetooth proxy with Home Assistant, assign its area, then select the Bermuda area sensor for each phone, tag or collar. Room names and IDs from [the house plan](../../server/modules/map/rooms.ts) work directly, ignoring case, spaces and underscores. Use `rooms` to translate different area names into room IDs. An unmapped room stays blank. An away tracker overrides an old Bluetooth location.
- Use `person.*`, `device_tracker.*` or a home/away `binary_sensor.*` as the tracker. For a homeward journey, supply a separate direction sensor reporting `towards` or a binary sensor reporting `on`. A travel-time sensor gives the ETA in minutes, seconds (`s`) or hours (`h`). A direction sensor can report a passing trip. Use a destination-specific sensor if that matters.
- For greetings, point `near` at a binary sensor that turns on when the person's tag is close to the wall tablet. A single nearby person gets a greeting. A shared motion sensor cannot tell people apart.
- Optional arrival lighting needs a configured `light.*` and individual opt-in on each person's phone. On a fresh away-to-home change, Hearth requests the light only if it is off, at most once per ten minutes. The audit records the command request without a person's name. A first connection, an offline interval, and a server restart establish a baseline without firing lights or releasing arrival notes. Only the lighting preferences are saved in the home section.
- To see recent changes on the phones, enable `history`. Hearth samples around every ten seconds, so short changes may be missed. This keeps up to 1,000 transitions over 24 hours in server memory. Restarting clears them. The timeline includes the configured people and dog, plus up to 50 named on/off sensors, lights, switches or fans in `devices`. No timeline is sent to the wall. The existing anonymous Map footprints remain separate.
- Set `BURROW_WEATHER_ENTITY=weather.forecast_home` to the local weather entity. Readings older than two hours drop out.
