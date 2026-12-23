"""Hearth's shopping list and everybody's tasks of today, as to-do lists."""

from datetime import datetime
from typing import Any, cast

from homeassistant.components.todo import (
    TodoItem,
    TodoItemStatus,
    TodoListEntity,
    TodoListEntityFeature,
)
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .const import DOMAIN
from .coordinator import HearthConfigEntry, HearthCoordinator
from .entity import HearthEntity, async_add_as_they_come

GROCERIES = "/api/m/grocery/items"
TASKS = "/api/m/tasks/tasks"


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HearthConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Add the shopping list, and a list for each person."""
    async_add_entities([Groceries(entry.runtime_data, "groceries")])
    async_add_as_they_come(
        entry, async_add_entities, lambda data: data.people, PersonTasks
    )


class Groceries(HearthEntity, TodoListEntity):
    """The shopping list. The quantity is the item's description."""

    _attr_supported_features = (
        TodoListEntityFeature.CREATE_TODO_ITEM
        | TodoListEntityFeature.UPDATE_TODO_ITEM
        | TodoListEntityFeature.DELETE_TODO_ITEM
        | TodoListEntityFeature.SET_DESCRIPTION_ON_ITEM
    )

    @property
    def todo_items(self) -> list[TodoItem]:
        """Return what is to be bought, and what was checked off lately."""
        data = self.coordinator.data
        return [
            TodoItem(
                uid=item["id"],
                summary=item["name"],
                description=item["qty_note"],
                status=TodoItemStatus.NEEDS_ACTION,
            )
            for item in data.groceries
        ] + [
            TodoItem(
                uid=item["id"],
                summary=item["name"],
                description=item["qty_note"],
                status=TodoItemStatus.COMPLETED,
                completed=datetime.fromisoformat(item["resolved_at"]),
            )
            for item in data.checked_groceries
        ]

    async def async_create_todo_item(self, item: TodoItem) -> None:
        """Put something on the list."""
        await self.coordinator.change(
            "POST", GROCERIES, {"name": item.summary, "qty_note": item.description}
        )

    async def async_update_todo_item(self, item: TodoItem) -> None:
        """Check something off, put it back, or change its name or quantity."""
        was = next(i for i in self.todo_items if i.uid == item.uid)
        checked = item.status == TodoItemStatus.COMPLETED
        moved = item.status != was.status
        words = {}
        if item.summary != was.summary:
            words["name"] = item.summary
        # Checking off by voice leaves the quantity out; that is no wish to clear it.
        if item.description != was.description and (item.description or not checked):
            words["qty_note"] = item.description

        if moved and not checked:
            await self.coordinator.change("POST", f"{GROCERIES}/{item.uid}/open")
        if words:
            await self.coordinator.change("PATCH", f"{GROCERIES}/{item.uid}", words)
        if moved and checked:
            await self.coordinator.change("POST", f"{GROCERIES}/{item.uid}/done")

    async def async_delete_todo_items(self, uids: list[str]) -> None:
        """Take things off the list."""
        for uid in uids:
            await self.coordinator.change("DELETE", f"{GROCERIES}/{uid}")


class PersonTasks(HearthEntity, TodoListEntity):
    """What one person has to do today."""

    _attr_supported_features = (
        TodoListEntityFeature.CREATE_TODO_ITEM
        | TodoListEntityFeature.UPDATE_TODO_ITEM
        | TodoListEntityFeature.DELETE_TODO_ITEM
    )

    def __init__(self, coordinator: HearthCoordinator, person_id: str) -> None:
        """Name the list after the person."""
        super().__init__(coordinator, "tasks")
        self._person_id = person_id
        self._attr_unique_id = f"{self._attr_unique_id}_{person_id}"
        self._attr_translation_placeholders = {
            "person": coordinator.data.people[person_id]
        }

    @property
    def available(self) -> bool:
        """Say whether this person is still in Hearth."""
        return super().available and self._person_id in self.coordinator.data.people

    @property
    def _tasks(self) -> dict[str, dict[str, Any]]:
        """Return the tasks by uid. One task can be there for several parts of the day."""
        return {
            f"{task['id']}:{task['part']}": task
            for task in self.coordinator.data.tasks.get(self._person_id, [])
        }

    @property
    def todo_items(self) -> list[TodoItem]:
        """Return the tasks, with the part of the day they belong to."""
        return [
            TodoItem(
                uid=uid,
                summary=task["name"],
                description=None if task["part"] == "anytime" else task["part"],
                status=TodoItemStatus.COMPLETED
                if task["done"]
                else TodoItemStatus.NEEDS_ACTION,
            )
            for uid, task in self._tasks.items()
        ]

    async def async_create_todo_item(self, item: TodoItem) -> None:
        """Give this person something to do once."""
        await self.coordinator.change(
            "POST",
            TASKS,
            {
                "name": item.summary,
                "who": [self._person_id],
                "rule": {"freq": "once"},
            },
        )

    async def async_update_todo_item(self, item: TodoItem) -> None:
        """Tick a task or take the tick back, or give it another name."""
        task = self._tasks[cast(str, item.uid)]
        if item.summary != task["name"]:
            await self.coordinator.change(
                "PATCH", f"{TASKS}/{task['id']}", {"name": item.summary}
            )
        done = item.status == TodoItemStatus.COMPLETED
        if done != task["done"]:
            await self.coordinator.change(
                "POST",
                "/api/m/tasks/marks",
                {
                    "task_id": task["id"],
                    "part": task["part"],
                    "done": done,
                    "user_id": self._person_id,
                },
            )

    async def async_delete_todo_items(self, uids: list[str]) -> None:
        """Remove what is to be done once. What comes back every day is Hearth's to end."""
        tasks = self._tasks
        once = {tasks[u]["id"] for u in uids if tasks[u]["repeat"].startswith("once")}
        for task_id in once:
            await self.coordinator.change("POST", f"{TASKS}/{task_id}/archive")
        if stays := [tasks[u]["name"] for u in uids if tasks[u]["id"] not in once]:
            raise ServiceValidationError(
                translation_domain=DOMAIN,
                translation_key="task_comes_back",
                translation_placeholders={"tasks": ", ".join(stays)},
            )
