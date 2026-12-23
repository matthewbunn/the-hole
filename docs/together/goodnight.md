# Goodnight

Open **Goodnight** to check the house, evening pet care and tomorrow’s schedule. The check reads the latest Home Assistant cache and uses the house time zone. You can see pet care and the calendar without a Home Assistant connection. Missing checks stay visible so you know what still needs a manual look.

By default, visible door sensors and lights placed on the Map appear here. A door sensor with device class `window` goes under Windows. Add any of the groups below to your private Together configuration to replace that group’s defaults. Each key is a label and its value is the Home Assistant entity ID.

```json
{
  "goodnight": {
    "doors": {
      "Front door": "binary_sensor.front_open",
      "Deadbolt": "lock.front",
      "Garage": "cover.garage"
    },
    "windows": { "Study": "binary_sensor.study_window" },
    "lights": { "Kitchen": "light.kitchen", "Porch": "switch.porch" },
    "alarms": {
      "Security": "alarm_control_panel.home",
      "Morning": "sensor.next_phone_alarm"
    },
    "script": "script.goodnight"
  }
}
```

- For contacts, use binary sensors where `on` means open. A closed door and a locked door are independent checks. Use both sensors if both matter.
- Security panels show their arming state. For a wake-up alarm, use a sensor with a time-zone-qualified ISO timestamp, or a binary sensor, input boolean or switch where `on` means enabled. Check the displayed day and time against your plans.
- Pet care uses the same records as the wall and flags items due now or before midnight. Open Dog care to record a walk or feeding.
- Tomorrow’s events follow Hearth’s calendar settings. Only times and generic event labels appear on the Together wall. Feed warnings and sample calendars are identified separately.

## Optional routine

To make a button available on your phone, configure `script` with the ID of a Home Assistant script you have already tested, such as a script that turns off the downstairs lights. Omit the field for a checklist alone. Home Assistant must be connected and the script idle.

Opening the checklist never starts the routine. A signed-in partner can explicitly request the one configured script. Hearth suppresses repeat requests for 30 seconds. The confirmation means Home Assistant accepted the request. Review the live checks to see the results, and put any safety conditions inside the script itself. The wall can only read the checklist.
