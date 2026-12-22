"""Alerts on the phones that have the Home Assistant app.

A pet is due for something, somebody ticked a task, an event was added. In the
quiet hours nothing is sent; when they end, whatever is new since then or still
due is told.
"""

from datetime import date, datetime, time, timedelta
from functools import partial
import logging
from typing import Any

from homeassistant.components.mobile_app.util import (
    get_notify_service,
    supports_push,
    webhook_id_from_device_id,
)
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.event import async_call_later, async_track_time_change
from homeassistant.helpers.start import async_at_started
from homeassistant.util import dt as dt_util

from .const import (
    ALERT_CARE,
    ALERT_EVENTS,
    ALERT_TASKS,
    CONF_ALERTS,
    CONF_PHONES,
    CONF_QUIET_FROM,
    CONF_QUIET_UNTIL,
    PANEL_PATH,
)
from .coordinator import EVENT_DAYS, HearthConfigEntry, HearthData
from .entity import care_items

_LOGGER = logging.getLogger(__name__)

# What the app tells Home Assistant when somebody taps a button on an alert.
ANSWERED = "mobile_app_notification_action"
DONE = "DONE"
LATER = "LATER"
LATER_AFTER = timedelta(hours=1)

# The calendar of work brings new events all day long; those stay quiet.
WORK_FEED = "work"
EVENTS_AT_ONCE = 5


@callback
def async_start_alerts(hass: HomeAssistant, entry: HearthConfigEntry) -> None:
    """Alert the chosen phones, if any, as long as Hearth is set up."""
    if entry.options.get(CONF_PHONES):
        # Not while Home Assistant starts: the phones' app may not be ready to send.
        start = partial(_async_start, entry=entry)
        entry.async_on_unload(async_at_started(hass, start))


@callback
def _async_start(hass: HomeAssistant, *, entry: HearthConfigEntry) -> None:
    """Look at everything Hearth changes, and listen for taps."""
    alerts = Alerts(hass, entry)
    quiet_until = alerts.quiet_until
    entry.async_on_unload(entry.runtime_data.async_add_listener(alerts.look))
    entry.async_on_unload(
        async_track_time_change(
            hass,
            alerts.look,
            hour=quiet_until.hour,
            minute=quiet_until.minute,
            second=quiet_until.second,
        )
    )
    entry.async_on_unload(hass.bus.async_listen(ANSWERED, alerts.answered))


class Alerts:
    """Compares Hearth with how it was, and tells the phones the difference."""

    def __init__(self, hass: HomeAssistant, entry: HearthConfigEntry) -> None:
        """Start from what Hearth says now, which is news to nobody."""
        self._hass = hass
        self._entry = entry
        self._coordinator = entry.runtime_data
        self._phones: list[str] = entry.options[CONF_PHONES]
        self._kinds: list[str] = entry.options[CONF_ALERTS]
        self._quiet_from = time.fromisoformat(entry.options[CONF_QUIET_FROM])
        self.quiet_until = time.fromisoformat(entry.options[CONF_QUIET_UNTIL])
        self._told = self._coordinator.data
        # The care an alert is out for. At night none is, so the morning tells it.
        self._told_care = set() if self._quiet else set(self._told.due)

    @property
    def _quiet(self) -> bool:
        """Say whether these are the quiet hours, which may pass midnight."""
        now = dt_util.now().time()
        if self._quiet_from <= self.quiet_until:
            return self._quiet_from <= now < self.quiet_until
        return now >= self._quiet_from or now < self.quiet_until

    @callback
    def look(self, _now: datetime | None = None) -> None:
        """Take back what is done, and tell what is new."""
        data = self._coordinator.data
        for care in self._told_care - data.due:
            self._send("clear_notification", {"tag": _tag(care)})
        self._told_care &= data.due
        if self._quiet:
            return

        if ALERT_CARE in self._kinds:
            for care in data.due - self._told_care:
                self._tell_due(data, care)
            self._told_care |= data.due
        if ALERT_TASKS in self._kinds:
            self._tell_ticked(data)
        if ALERT_EVENTS in self._kinds:
            self._tell_added(data)
        self._told = data

    @callback
    def answered(self, event: Event) -> None:
        """Somebody tapped a button on an alert."""
        action = event.data.get("action")
        for care in self._coordinator.data.due:
            if action == _action(DONE, care):
                self._entry.async_create_task(self._hass, self._done(care))
            elif action == _action(LATER, care):
                again = partial(self._again, care)
                self._entry.async_on_unload(
                    async_call_later(self._hass, LATER_AFTER, again)
                )

    async def _done(self, care: tuple[str, str]) -> None:
        """Tell Hearth, which takes the alert off the other phones too."""
        try:
            await self._coordinator.care_done(care)
        except HomeAssistantError as err:
            # The tap was lost and the alert is gone with it, so ask once more.
            _LOGGER.warning("Hearth did not take a tap on an alert: %s", err)
            self._again(care)

    @callback
    def _again(self, care: tuple[str, str], _now: datetime | None = None) -> None:
        """Tell once more, if it is still due."""
        self._told_care.discard(care)
        self.look()

    @callback
    def _tell_due(self, data: HearthData, care: tuple[str, str]) -> None:
        """Say what the pet is due for, with buttons to answer."""
        pet = next(pet["name"] for pet in data.pets if pet["id"] == care[0])
        item = care_items(data)[care]
        message = f"Due now: {item['label']}"
        if item["last_at"]:
            last = dt_util.as_local(datetime.fromisoformat(item["last_at"]))
            today = last.date() == dt_util.now().date()
            message += f" (last {last:{'%-I:%M %p' if today else '%a %-I:%M %p'}})"
        self._send(
            message,
            {
                "tag": _tag(care),
                "actions": [
                    {"action": _action(DONE, care), "title": "Done"},
                    {"action": _action(LATER, care), "title": "In an hour"},
                ],
            },
            title=pet,
        )

    @callback
    def _tell_ticked(self, data: HearthData) -> None:
        """Say who did what, in one alert for each person."""
        for person_id, tasks in data.tasks.items():
            open_before = {
                (task["id"], task["part"])
                for task in self._told.tasks.get(person_id, [])
                if not task["done"]
            }
            ticked = [
                task["name"]
                for task in tasks
                if task["done"] and (task["id"], task["part"]) in open_before
            ]
            if ticked:
                self._send(
                    f"Done: {', '.join(ticked)}",
                    page="/tasks",
                    title=data.people[person_id],
                )

    @callback
    def _tell_added(self, data: HearthData) -> None:
        """Say what is new on the calendar, in one alert."""
        known = {_what(event) for event in self._told.events}
        # As the days pass, events far ahead come into view that are not new.
        view = date.fromisoformat(self._told.today) + timedelta(days=EVENT_DAYS)
        added = [
            event
            for event in data.events
            if event["feed"] != WORK_FEED
            and _what(event) not in known
            and _starts(event).date() <= view
        ]
        if not added:
            return
        lines = [_line(event) for event in added[:EVENTS_AT_ONCE]]
        if more := len(added) - len(lines):
            lines.append(f"and {more} more")
        self._send("\n".join(lines), page="/calendar", title="New on the calendar")

    @callback
    def _send(
        self,
        message: str,
        data: dict[str, Any] | None = None,
        *,
        title: str | None = None,
        page: str = "",
    ) -> None:
        """Send one alert to every chosen phone. A tap opens a page of Hearth."""
        url = f"/{PANEL_PATH}{page}"
        name = self._entry.title
        alert: dict[str, Any] = {
            "message": message,
            "data": {
                # An iPhone opens "url", Android "clickAction".
                "url": url,
                "clickAction": url,
                # One pile of alerts, with its own sound and switch on Android.
                "group": name,
                "channel": name,
                **(data or {}),
            },
        }
        if title:
            alert["title"] = title
        for device_id in self._phones:
            webhook_id = webhook_id_from_device_id(self._hass, device_id)
            if webhook_id is None or not supports_push(self._hass, webhook_id):
                continue
            if (service := get_notify_service(self._hass, webhook_id)) is None:
                continue
            self._entry.async_create_task(
                self._hass,
                self._hass.services.async_call(
                    "notify", service, {"target": [webhook_id], **alert}
                ),
            )


def _tag(care: tuple[str, str]) -> str:
    """Return the name under which an alert can be replaced or taken back."""
    return "hearth_{}_{}".format(*care)


def _action(answer: str, care: tuple[str, str]) -> str:
    """Return the name of a button on the alert for this care."""
    return "HEARTH_{}_{}_{}".format(answer, *care)


def _what(event: dict[str, Any]) -> tuple[str, str]:
    """Return what makes an event the same one, whatever its calendar calls it."""
    return event["title"], event["start"] or event["start_date"]


def _starts(event: dict[str, Any]) -> datetime:
    """Return when it starts here; a whole day starts at midnight."""
    if event["all_day"]:
        return dt_util.start_of_local_day(date.fromisoformat(event["start_date"]))
    return dt_util.as_local(datetime.fromisoformat(event["start"]))


def _line(event: dict[str, Any]) -> str:
    """Return the event in one line, such as "Dentist, Mon, Jan 4, 3:00 PM"."""
    starts = _starts(event)
    line = f"{event['title']}, {starts:%a, %b %-d}"
    return line if event["all_day"] else f"{line}, {starts:%-I:%M %p}"
