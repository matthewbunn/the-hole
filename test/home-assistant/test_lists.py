"""The lists, buttons and sensors: what is done here is done in Hearth, and back."""

from datetime import date, timedelta
from itertools import pairwise
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from house import House, write_pets

GROCERIES = "todo.hearth_groceries"
MAYA = "todo.hearth_maya_s_tasks"


async def act(hass: HomeAssistant, service: str, entity_id: str, **data: Any) -> None:
    """Do something with an entity."""
    domain, _, name = service.partition(".")
    await hass.services.async_call(
        domain, name, {"entity_id": entity_id, **data}, blocking=True
    )


async def items(hass: HomeAssistant, entity_id: str) -> dict[str, tuple[str, str]]:
    """Return a list as it shows: the status and the description, by name."""
    answer = await hass.services.async_call(
        "todo",
        "get_items",
        {"entity_id": entity_id, "status": ["needs_action", "completed"]},
        blocking=True,
        return_response=True,
    )
    return {
        item["summary"]: (item["status"], item.get("description"))
        for item in answer[entity_id]["items"]
    }


async def glance(hass: HomeAssistant) -> None:
    """Let the time pass until Home Assistant looks at Hearth again."""
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=6))
    await hass.async_block_till_done(wait_background_tasks=True)


@pytest.mark.usefixtures("entry")
async def test_groceries(hass: HomeAssistant, house: House) -> None:
    """The shopping list, both ways."""

    async def in_hearth() -> dict[str, str | None]:
        state = await house.ask("GET", "/api/m/grocery/state")
        return {item["name"]: item["qty_note"] for item in state["items"]}

    await act(hass, "todo.add_item", GROCERIES, item="Milk", description="2 gallons")
    assert await in_hearth() == {"Milk": "2 gallons"}

    # As by voice: only the name and that it is done. The quantity stays.
    entity = hass.data["todo"].get_entity(GROCERIES)
    (milk,) = entity.todo_items
    await entity.async_update_todo_item(
        type(milk)(uid=milk.uid, summary="Milk", status="completed")
    )
    assert await in_hearth() == {}
    assert await items(hass, GROCERIES) == {"Milk": ("completed", "2 gallons")}

    await act(
        hass,
        "todo.update_item",
        GROCERIES,
        item="Milk",
        rename="Oat milk",
        status="needs_action",
        description=None,
    )
    assert await in_hearth() == {"Oat milk": None}

    await house.ask("POST", "/api/m/grocery/items", {"name": "Eggs", "qty_note": "12"})
    await glance(hass)
    assert await items(hass, GROCERIES) == {
        "Oat milk": ("needs_action", None),
        "Eggs": ("needs_action", "12"),
    }
    with pytest.raises(ServiceValidationError, match="on the list already"):
        await act(hass, "todo.update_item", GROCERIES, item="Eggs", rename="oat milk")

    await act(hass, "todo.remove_item", GROCERIES, item="Eggs")
    await act(hass, "todo.update_item", GROCERIES, item="Oat milk", status="completed")
    await act(hass, "todo.remove_completed_items", GROCERIES)
    assert await in_hearth() == {}
    assert await items(hass, GROCERIES) == {}


@pytest.mark.usefixtures("entry")
async def test_tasks(hass: HomeAssistant, house: House) -> None:
    """What somebody has to do today."""

    async def in_hearth() -> dict[str, bool]:
        day = await house.ask("GET", "/api/m/tasks/today", as_="maya")
        return {
            f"{task['name']}, {task['part']}": task["done"] for task in day["items"]
        }

    assert (await items(hass, MAYA))["Make your bed"] == ("needs_action", "morning")
    await act(hass, "todo.update_item", MAYA, item="Make your bed", status="completed")
    assert (await in_hearth())["Make your bed, morning"] is True
    await act(
        hass, "todo.update_item", MAYA, item="Make your bed", status="needs_action"
    )
    assert (await in_hearth())["Make your bed, morning"] is False

    await act(hass, "todo.add_item", MAYA, item="Return the book")
    await act(
        hass, "todo.update_item", MAYA, item="Return the book", rename="Return a book"
    )
    assert (await in_hearth())["Return a book, anytime"] is False

    # What comes back every day stays, and only what is to be done once goes.
    with pytest.raises(ServiceValidationError, match="Make your bed"):
        await act(
            hass, "todo.remove_item", MAYA, item=["Return a book", "Make your bed"]
        )
    left = await in_hearth()
    assert "Make your bed, morning" in left
    assert "Return a book, anytime" not in left


@pytest.mark.usefixtures("entry")
async def test_dinner(hass: HomeAssistant, house: House) -> None:
    """Tonight's dinner, read and changed."""
    entity_id = "text.hearth_dinner_tonight"

    async def in_hearth() -> str | None:
        dinner = await house.ask("GET", "/api/m/grocery/dinner")
        return dinner["days"][0]["dish"]

    assert hass.states.get(entity_id).state == ""
    await act(hass, "text.set_value", entity_id, value="Tacos")
    assert await in_hearth() == hass.states.get(entity_id).state == "Tacos"
    await act(hass, "text.set_value", entity_id, value="")
    assert await in_hearth() is None
    assert hass.states.get(entity_id).state == ""


@pytest.mark.usefixtures("entry")
async def test_a_pet(hass: HomeAssistant, house: House) -> None:
    """A button for each thing it needs, and whether it is due."""
    await house.forget_care("fed")
    await glance(hass)
    assert hass.states.get("binary_sensor.buddy_fed_due").state == "on"
    assert hass.states.get("sensor.buddy_last_fed").state == "unknown"

    await act(hass, "button.press", "button.buddy_fed")
    fed = await house.care("fed")
    assert dt_util.utcnow() - dt_util.parse_datetime(fed["last_at"]) < timedelta(
        seconds=9
    )
    assert hass.states.get("binary_sensor.buddy_fed_due").state == "off"

    # A mistake is taken back on the wall.
    await house.ask("POST", "/api/m/map/care/undo", {"id": fed["undo_id"]})
    await glance(hass)
    assert hass.states.get("binary_sensor.buddy_fed_due").state == "on"


@pytest.mark.usefixtures("entry")
async def test_what_a_pet_needs_can_change(
    hass: HomeAssistant, house: House, freezer: FrozenDateTimeFactory
) -> None:
    """A new need gets its button, and one that is gone cannot be pressed."""

    async def a_minute_later() -> None:
        freezer.tick(61)
        async_fire_time_changed(hass)
        await hass.async_block_till_done(wait_background_tasks=True)

    write_pets(house.pets, Fed=12, Meds=24)
    await a_minute_later()
    write_pets(house.pets, Fed=12, Walk=6)
    assert hass.states.get("binary_sensor.buddy_meds_due").state == "on"
    assert hass.states.get("button.buddy_walk").state == "unavailable"
    assert hass.states.get("sensor.buddy_last_walk").state == "unavailable"

    await a_minute_later()
    assert hass.states.get("button.buddy_meds").state == "unavailable"
    assert hass.states.get("button.buddy_walk").state != "unavailable"


async def test_the_calendar(
    hass: HomeAssistant, entry: ConfigEntry, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The events of a year ahead, although Hearth answers two months at once."""
    asked = []
    read = entry.runtime_data.events

    async def events(first: date, last: date) -> list[dict[str, Any]]:
        asked.append((first, last))
        return await read(first, last)

    monkeypatch.setattr(entry.runtime_data, "events", events)
    now = dt_util.now()
    in_a_year = now + timedelta(days=360)
    answer = await hass.services.async_call(
        "calendar",
        "get_events",
        {
            "entity_id": "calendar.hearth_calendar",
            "start_date_time": now,
            "end_date_time": in_a_year,
        },
        blocking=True,
        return_response=True,
    )
    found = answer["calendar.hearth_calendar"]["events"]
    assert "Family Taco Night" in [event["summary"] for event in found]
    assert asked[0][0] == now.date()
    assert asked[-1][1] == in_a_year.date()
    for (_, last), (first, _) in pairwise(asked):
        assert first == last + timedelta(days=1)


@pytest.mark.usefixtures("entry")
async def test_the_countdown(hass: HomeAssistant) -> None:
    """What comes next, in words and in parts."""
    countdown = hass.states.get("sensor.hearth_next_countdown")
    label, days_left = (countdown.attributes[k] for k in ("label", "days_left"))
    assert countdown.state in (
        f"{label} today",
        f"{label} tomorrow",
        f"{label} in {days_left} days",
    )


async def test_when_hearth_is_away(
    hass: HomeAssistant, house: House, entry: ConfigEntry
) -> None:
    """The lists say so, a tap says so, and all is well when it is back."""
    api = entry.runtime_data._api
    api.url = "http://127.0.0.1:1"
    with pytest.raises(HomeAssistantError, match="does not answer"):
        await act(hass, "todo.add_item", GROCERIES, item="Flour")
    await glance(hass)
    assert hass.states.get(GROCERIES).state == "unavailable"
    api.url = house.url
    await glance(hass)
    assert hass.states.get(GROCERIES).state != "unavailable"
