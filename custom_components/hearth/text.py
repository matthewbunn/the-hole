"""Tonight's dinner, to read and to change."""

from homeassistant.components.text import TextEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .coordinator import HearthConfigEntry
from .entity import HearthEntity


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HearthConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Add dinner."""
    async_add_entities([Dinner(entry.runtime_data, "dinner")])


class Dinner(HearthEntity, TextEntity):
    """The dinner line of today. Empty when nobody has decided."""

    # As much as Hearth's wall has room for.
    _attr_native_max = 60

    @property
    def native_value(self) -> str:
        """Return the dish."""
        return self.coordinator.data.dinner

    async def async_set_value(self, value: str) -> None:
        """Say what there is tonight, or clear it."""
        path = f"/api/m/grocery/dinner/{self.coordinator.data.today}"
        if value.strip():
            await self.coordinator.change("PUT", path, {"dish": value})
        else:
            await self.coordinator.change("DELETE", path)
