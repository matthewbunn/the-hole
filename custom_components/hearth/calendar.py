"""The family calendar, as Hearth shows it."""

from datetime import date, datetime, timedelta
from typing import Any

from homeassistant.components.calendar import CalendarEntity, CalendarEvent
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util import dt as dt_util

from .coordinator import EVENT_DAYS, HearthConfigEntry
from .entity import HearthEntity


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HearthConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Add the calendar."""
    async_add_entities([HearthCalendar(entry.runtime_data, "calendar")])


class HearthCalendar(HearthEntity, CalendarEntity):
    """All of Hearth's calendars together. Events are added in Hearth."""

    @property
    def event(self) -> CalendarEvent | None:
        """Return the event that goes on now, or else the next one."""
        now = dt_util.now()
        ahead = [
            event
            for event in map(_event, self.coordinator.data.events)
            if event.end_datetime_local > now
        ]
        return min(ahead, key=lambda event: event.start_datetime_local, default=None)

    async def async_get_events(
        self, hass: HomeAssistant, start_date: datetime, end_date: datetime
    ) -> list[CalendarEvent]:
        """Return the events between two moments, however far away those are."""
        events = {}
        day = dt_util.as_local(start_date).date()
        last = dt_util.as_local(end_date).date()
        while day <= last:
            until = min(day + timedelta(days=EVENT_DAYS), last)
            for event in await self.coordinator.events(day, until):
                events[event["id"]] = _event(event)
            day = until + timedelta(days=1)
        return [
            event
            for event in events.values()
            if event.start_datetime_local < end_date
            and event.end_datetime_local > start_date
        ]


def _event(event: dict[str, Any]) -> CalendarEvent:
    """Return one of Hearth's events as Home Assistant's."""
    return CalendarEvent(
        uid=event["id"],
        summary=event["title"],
        location=event["location"],
        start=date.fromisoformat(event["start_date"])
        if event["all_day"]
        else dt_util.as_local(datetime.fromisoformat(event["start"])),
        end=date.fromisoformat(event["end_date"])
        if event["all_day"]
        else dt_util.as_local(datetime.fromisoformat(event["end"])),
    )
