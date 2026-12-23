"""The next countdown, and when each pet last got what it needs."""

from datetime import datetime
from typing import Any

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .coordinator import HearthConfigEntry, HearthCoordinator
from .entity import HearthEntity, PetCareEntity, async_add_as_they_come, care_items


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HearthConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Add the countdown, and a time for each thing a pet needs."""
    async_add_entities([NextCountdown(entry.runtime_data, "countdown")])
    async_add_as_they_come(entry, async_add_entities, care_items, LastCare)


class NextCountdown(HearthEntity, SensorEntity):
    """What the family looks forward to next."""

    @property
    def _next(self) -> dict[str, Any] | None:
        """Return the nearest countdown."""
        return min(
            self.coordinator.data.countdowns,
            key=lambda countdown: countdown["days_left"],
            default=None,
        )

    @property
    def native_value(self) -> str | None:
        """Return it in words, such as "Christmas in 3 days"."""
        if (countdown := self._next) is None:
            return None
        if countdown["days_left"] == 0:
            return f"{countdown['label']} today"
        if countdown["days_left"] == 1:
            return f"{countdown['label']} tomorrow"
        return f"{countdown['label']} in {countdown['days_left']} days"

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        """Return the parts, for a card or an automation of one's own."""
        if (countdown := self._next) is None:
            return None
        return {
            "label": countdown["label"],
            "date": countdown["date"],
            "days_left": countdown["days_left"],
        }


class LastCare(PetCareEntity, SensorEntity):
    """When the pet last got this."""

    _attr_device_class = SensorDeviceClass.TIMESTAMP

    def __init__(self, coordinator: HearthCoordinator, care: tuple[str, str]) -> None:
        """Name it, such as "Last walk"."""
        super().__init__(coordinator, care, "last_care")

    @property
    def native_value(self) -> datetime | None:
        """Return the moment."""
        last_at = self.item["last_at"]
        return datetime.fromisoformat(last_at) if last_at else None
