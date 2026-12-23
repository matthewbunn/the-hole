"""A button for each thing a pet needs: pressed when it is done."""

from homeassistant.components.button import ButtonEntity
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
    async_add_as_they_come(entry, async_add_entities, care_items, CareDone)


class CareDone(PetCareEntity, ButtonEntity):
    """The same tap as on the kitchen wall."""

    def __init__(self, coordinator: HearthCoordinator, care: tuple[str, str]) -> None:
        """Name it as on the wall, such as "Walk"."""
        super().__init__(coordinator, care, "care")

    async def async_press(self) -> None:
        """Say that it was done just now."""
        await self.coordinator.care_done(self._care)
