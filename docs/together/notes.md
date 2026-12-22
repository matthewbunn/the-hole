# Love notes

Open **Love notes** in Together while signed in on a phone. Tap your partner’s portrait for a heart, or send a message, a drawing and a recording in one envelope. The sender sees when the recipient opens an envelope. Either of you can delete a delivered note for both people. The sender can cancel an unopened surprise before delivery.

- Choose **Now**, **At a time** (the sending phone’s local time, up to one year ahead), or **Next arrival**. Scheduled posts catch up when the server starts. Arrival surprises wait for the next observed away-to-home change from the recipient’s [tracker](home.md). Without a working tracker, the surprise stays in the outbox until cancelled.
- Microphone access requires HTTPS or localhost, a browser with MediaRecorder and permission to use the microphone. Record up to 20 seconds, subject to a 512 KiB audio limit. Playback depends on browser codec support.
- The mailbox holds up to 250 notes or 16 MiB of stored data, whichever fills first. Delete old notes to free space. The wall shows a combined unread count only. The server database and exports contain message text, audio and drawings in readable form. Keep backups private and never recycle usernames for different people.

## Optional phone notifications

Leave these switches off for an entirely local inbox. To enable Home Assistant events, configure the existing Home Assistant connection and set these values in the private Together configuration.

```json
{
  "notes": { "notify": true, "print": false }
}
```

For alerts, install the Home Assistant companion app on each phone and add an automation like this in Home Assistant. Replace each example username and mobile service with the matching local values. The event contains the two usernames and a heart flag only. The inbox still works if Home Assistant misses the event.

```yaml
alias: Hearth love note
triggers:
  - trigger: event
    event_type: burrow_love_note
actions:
  - variables:
      message: "{{ '♥ Thinking of you' if trigger.event.data.heart else 'A love note is waiting in Hearth' }}"
  - choose:
      - conditions: "{{ trigger.event.data.recipient == 'alex' }}"
        sequence:
          - action: notify.mobile_app_alex
            data:
              message: "{{ message }}"
      - conditions: "{{ trigger.event.data.recipient == 'sam' }}"
        sequence:
          - action: notify.mobile_app_sam
            data:
              message: "{{ message }}"
mode: queued
```

## Optional printing

If you already have a local thermal printer integration, set `print` to `true` and configure it to handle the `burrow_print_note` Home Assistant event. Only the recipient can request a print. Home Assistant may retain the content in logs or traces. Always pass the payload as data and avoid interpolating it into shell commands.

- `sender`, `recipient` are the two usernames.
- `text` contains the message, a heart, or an empty string for a drawing.
- `strokes` is a JSON string containing an array of `{"p":[[x,y],…]}` strokes on a 2∶1 sheet. Scale each coordinate from 0–1000 to the paper width and height. An empty array means no drawing.

Audio stays in Hearth. A successful print request means Home Assistant accepted the event. Physical printing requires an automation and a printer driver.
