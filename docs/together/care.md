# Dog care

The intended Together screen shares the existing Map pet care log. Configure the pet in wall settings or in the ignored `data/pets.local.json` file. Saved settings take precedence. For example, a fictional routine in a test household could use the following file.

```json
{
  "pets": [{
    "id": "pip",
    "name": "Pip",
    "care": [
      { "id": "fed", "label": "Fed", "every_hours": 12 },
      { "id": "walk", "label": "Walk", "every_hours": 6 },
      { "id": "brush", "label": "Brushed", "every_hours": 24 }
    ]
  }]
}
```

The existing Map supports up to four recurring items per pet. For medication, use the veterinarian’s schedule. The log records a tap and cannot verify that a dose was given. Use appointments for veterinary visits and grooming.

The authenticated section is `/api/m/map/together/care`. Read the latest state before submitting a mark. A stale or early mark is refused. The shared wall log can also contain anonymous marks, shown as Kitchen wall.

| POST action | Additional fields |
| --- | --- |
| `mark` | `pet`, `item`, `last` equal to the last observed `last_at`, including null |
| `undo` | `pet`, `item`, `id` from the current user's `undo_id` within ten minutes |
| `visit` | `pet`, `label`, `date` in YYYY-MM-DD, `time` in HH:mm house time |
| `done` or `remove` | appointment `id` |
| `ack` | `at` equal to the current request timestamp |

For an optional physical outside button, set `care.outsideButton` in the Together configuration to a Home Assistant `event.*`, `button.*`, `input_button.*` or `binary_sensor.*` entity. A fresh timestamp is visible for up to fifteen minutes unless acknowledged. Binary sensors must still be on when sampled. Prefer a timestamp entity for brief presses. Configure phone alerts in Home Assistant independently so a phone alert does not depend on an open dashboard.
