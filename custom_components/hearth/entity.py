"""What every list, button and sensor from Hearth has in common."""

from collections.abc import Callable, Hashable, Iterable
from typing import Any

from homeassistant.core import callback
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity import Entity
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN, PANEL_PATH
from .coordinator import HearthConfigEntry, HearthCoordinator, HearthData


class HearthEntity(CoordinatorEntity[HearthCoordinator]):
    """Something that belongs to the house."""

    _attr_has_entity_name = True

    def __init__(self, coordinator: HearthCoordinator, key: str) -> None:
        """Name the entity after `key`, on the device of the house."""
        super().__init__(coordinator)
        entry = coordinator.config_entry
        self._attr_translation_key = key
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            entry_type=DeviceEntryType.SERVICE,
            name=entry.title,
            configuration_url=f"homeassistant://{PANEL_PATH}",
        )


class PetCareEntity(CoordinatorEntity[HearthCoordinator]):
    """Something about one thing a pet needs, on the device of that pet."""

    _attr_has_entity_name = True

    def __init__(
        self, coordinator: HearthCoordinator, care: tuple[str, str], key: str
    ) -> None:
        """Name the entity after `key` and what the pet needs."""
        super().__init__(coordinator)
        self._care = care
        pet_id, item_id = care
        pet = next(p for p in coordinator.data.pets if p["id"] == pet_id)
        entry_id = coordinator.config_entry.entry_id
        self._attr_translation_key = key
        self._attr_translation_placeholders = {"item": self.item["label"]}
        self._attr_unique_id = f"{entry_id}_{pet_id}_{item_id}_{key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, f"{entry_id}_{pet_id}")},
            entry_type=DeviceEntryType.SERVICE,
            name=pet["name"],
        )

    @property
    def item(self) -> dict[str, Any]:
        """Return what Hearth says of it."""
        return care_items(self.coordinator.data)[self._care]

    @property
    def available(self) -> bool:
        """Say whether Hearth still keeps this. If not, nothing more is asked of it."""
        return super().available and self._care in care_items(self.coordinator.data)


def care_items(data: HearthData) -> dict[tuple[str, str], dict[str, Any]]:
    """Return what the pets need, by (pet id, item id)."""
    return {(pet["id"], item["id"]): item for pet in data.pets for item in pet["items"]}


@callback
def async_add_as_they_come[KeyT: Hashable](
    entry: HearthConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
    find: Callable[[HearthData], Iterable[KeyT]],
    make: Callable[[HearthCoordinator, KeyT], Entity],
) -> None:
    """Add an entity for every person or need, also for one that is new in Hearth."""
    coordinator = entry.runtime_data
    known: set[KeyT] = set()

    @callback
    def add() -> None:
        new = [key for key in find(coordinator.data) if key not in known]
        known.update(new)
        async_add_entities(make(coordinator, key) for key in new)

    entry.async_on_unload(coordinator.async_add_listener(add))
    add()
