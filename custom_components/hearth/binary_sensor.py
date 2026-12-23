"""Whether a pet is due for something."""

from homeassistant.components.binary_sensor import BinarySensorEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .coordinator import HearthConfigEntry, HearthCoordinator
from .entity import PetCareEntity, async_add_as_they_come, care_items


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HearthConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Add one for each thing a pet needs."""
    async_add_as_they_come(entry, async_add_entities, care_items, CareDue)


class CareDue(PetCareEntity, BinarySensorEntity):
    """On from the moment it is due until somebody has done it."""

    def __init__(self, coordinator: HearthCoordinator, care: tuple[str, str]) -> None:
        """Name it, such as "Walk due"."""
        super().__init__(coordinator, care, "care_due")

    @property
    def is_on(self) -> bool:
        """Say whether it is due."""
        return self._care in self.coordinator.data.due
