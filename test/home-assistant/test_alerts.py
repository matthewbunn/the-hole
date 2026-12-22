"""Alerts on two phones that have the Home Assistant app."""

from collections.abc import Awaitable, Callable
from dataclasses import replace
from datetime import timedelta
from typing import Any

from aiohttp import web
from freezegun.api import FrozenDateTimeFactory
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant_custom_component.common import async_fire_time_changed
from pytest_homeassistant_custom_component.typing import ClientSessionGenerator

from house import House

PHONES = ["Alex's phone", "Sam's phone"]
TAKEN_BACK = (None, "clear_notification")

type Alert = dict[str, Any]
type Pass = Callable[..., Awaitable[None]]


@pytest.fixture
async def sent(
    hass: HomeAssistant,
    entry: ConfigEntry,
    hass_client: ClientSessionGenerator,
    aiohttp_server: Any,
) -> list[Alert]:
    """Register the phones, and return all that reaches them."""
    alerts = []

    async def push(request: web.Request) -> web.Response:
        alerts.append(await request.json())
        return web.json_response({}, status=201)

    app = web.Application()
    app.router.add_post("/", push)
    server = await aiohttp_server(app)

    assert await async_setup_component(hass, "mobile_app", {})
    await hass.async_block_till_done()
    client = await hass_client()
    for name in PHONES:
        await client.post(
            "/api/mobile_app/registrations",
            json={
                "app_data": {
                    "push_token": name,
                    "push_url": str(server.make_url("/")),
                },
                "app_id": "hearth.test",
                "app_name": "Home Assistant",
                "app_version": "2026.10",
                "device_id": name,
                "device_name": name,
                "manufacturer": "test",
                "model": "test",
                "os_name": "test",
                "os_version": "1",
                "supports_encryption": False,
            },
        )
    await hass.async_block_till_done()
    return alerts


@pytest.fixture
def pass_time(hass: HomeAssistant, freezer: FrozenDateTimeFactory) -> Pass:
    """Return a way to let time pass in Home Assistant. Hearth's clock stays true."""

    async def pass_(**time: float) -> None:
        freezer.tick(timedelta(**time))
        async_fire_time_changed(hass)
        await hass.async_block_till_done(wait_background_tasks=True)

    return pass_


async def choose(
    hass: HomeAssistant, entry: ConfigEntry, kind: str, *, quiet_in: int = 20
) -> None:
    """Ask for alerts on both phones, with two quiet hours that start later."""
    phones = [
        device.id for device in dr.async_get(hass).devices if device.name in PHONES
    ]
    assert len(phones) == len(PHONES)
    quiet_from = dt_util.now() + timedelta(hours=quiet_in)
    quiet_until = quiet_from + timedelta(hours=2)
    form = await hass.config_entries.options.async_init(entry.entry_id)
    await hass.config_entries.options.async_configure(
        form["flow_id"],
        {
            "phones": phones,
            "alerts": [kind],
            "quiet_from": f"{quiet_from:%H:%M:%S}",
            "quiet_until": f"{quiet_until:%H:%M:%S}",
        },
    )
    await hass.async_block_till_done()


def told(sent: list[Alert]) -> list[tuple[str | None, str]]:
    """Return what both phones were told since the last time."""
    first, second = (
        [
            (alert.get("title"), alert["message"])
            for alert in sent
            if alert["push_token"] == phone
        ]
        for phone in PHONES
    )
    sent.clear()
    assert first == second
    return first


async def tap(hass: HomeAssistant, answer: str) -> None:
    """Tap a button on the alert about the walk."""
    hass.bus.async_fire(
        "mobile_app_notification_action", {"action": f"HEARTH_{answer}_buddy_walk"}
    )
    await hass.async_block_till_done(wait_background_tasks=True)


async def last_walk(house: House) -> str | None:
    """Return when the last walk was."""
    care = await house.ask("GET", "/api/m/map/care")
    return care["pets"][0]["items"][1]["last_at"]


async def walked(house: House, *, ever: bool) -> None:
    """Let Buddy have been out just now, or never, and have eaten."""
    for item in ("fed", "walk"):
        await house.ask("POST", "/api/m/map/care", {"pet": "buddy", "item": item})
    while not ever:
        care = await house.ask("GET", "/api/m/map/care")
        if not (undo_id := care["pets"][0]["items"][1]["undo_id"]):
            break
        await house.ask("POST", "/api/m/map/care/undo", {"id": undo_id})


async def test_done(
    hass: HomeAssistant,
    house: House,
    entry: ConfigEntry,
    sent: list[Alert],
    pass_time: Pass,
) -> None:
    """A walk is due, and one of two people says that it is done."""
    await walked(house, ever=True)
    await pass_time(seconds=6)
    await choose(hass, entry, "care")
    await walked(house, ever=False)
    await pass_time(seconds=6)
    data = sent[0]["data"]
    assert [button["title"] for button in data["actions"]] == ["Done", "In an hour"]
    assert data["url"] == data["clickAction"] == "/hearth"
    assert told(sent) == [("Buddy", "Due now: Walk")]
    await pass_time(minutes=5)
    assert told(sent) == []

    await tap(hass, "DONE")
    done_at = await last_walk(house)
    assert done_at is not None
    assert {alert["data"]["tag"] for alert in sent} == {data["tag"]}
    assert told(sent) == [TAKEN_BACK]

    # A tap on an alert that was still there when somebody else was done.
    await tap(hass, "DONE")
    assert await last_walk(house) == done_at


async def test_done_on_the_wall(
    hass: HomeAssistant,
    house: House,
    entry: ConfigEntry,
    sent: list[Alert],
    pass_time: Pass,
) -> None:
    """What is due when alerts are chosen is no news, and nor is that it is done."""
    await walked(house, ever=False)
    await pass_time(seconds=6)
    await choose(hass, entry, "care")
    await pass_time(minutes=5)
    assert told(sent) == []

    await walked(house, ever=True)
    await walked(house, ever=False)
    await pass_time(seconds=6)
    assert told(sent) == []
    await walked(house, ever=True)
    await pass_time(seconds=6)
    assert told(sent) == [TAKEN_BACK]


async def test_in_an_hour(
    hass: HomeAssistant,
    house: House,
    entry: ConfigEntry,
    sent: list[Alert],
    pass_time: Pass,
) -> None:
    """The alert comes back an hour later, unless it was done by then."""
    await walked(house, ever=True)
    await pass_time(seconds=6)
    await choose(hass, entry, "care")
    await pass_time(hours=5)
    assert told(sent) == []
    await pass_time(hours=1)
    ((title, message),) = told(sent)
    assert title == "Buddy"
    assert message.startswith("Due now: Walk (last ")

    await tap(hass, "LATER")
    await pass_time(minutes=59)
    assert told(sent) == []
    await pass_time(minutes=1)
    assert told(sent) == [("Buddy", message)]


async def test_quiet_hours(
    hass: HomeAssistant,
    house: House,
    entry: ConfigEntry,
    sent: list[Alert],
    pass_time: Pass,
) -> None:
    """Nothing at night, and in the morning what is still due."""
    await walked(house, ever=True)
    await pass_time(seconds=6)
    await choose(hass, entry, "care", quiet_in=5)
    await pass_time(hours=6, minutes=30)
    assert told(sent) == []
    await pass_time(minutes=31)
    ((title, _),) = told(sent)
    assert title == "Buddy"


async def test_a_tap_that_is_lost(
    hass: HomeAssistant,
    house: House,
    entry: ConfigEntry,
    sent: list[Alert],
    pass_time: Pass,
) -> None:
    """Hearth is away when somebody taps Done, so the alert is sent once more."""
    await walked(house, ever=True)
    await pass_time(seconds=6)
    await choose(hass, entry, "care")
    await walked(house, ever=False)
    await pass_time(seconds=6)
    assert told(sent) == [("Buddy", "Due now: Walk")]
    entry.runtime_data._api.url = "http://127.0.0.1:1"
    await tap(hass, "DONE")
    assert told(sent) == [("Buddy", "Due now: Walk")]


async def test_a_task_is_ticked(
    hass: HomeAssistant,
    house: House,
    entry: ConfigEntry,
    sent: list[Alert],
    pass_time: Pass,
) -> None:
    """One alert for all that one person ticked. A tick taken back is no news."""
    day = await house.ask("GET", "/api/m/tasks/today", as_="maya")
    tasks = [task for task in day["items"] if not task["done"]][:2]

    async def tick(*, done: bool) -> None:
        for task in tasks:
            mark = {"task_id": task["id"], "part": task["part"], "done": done}
            await house.ask("POST", "/api/m/tasks/marks", mark, as_="maya")
        await pass_time(seconds=6)

    await pass_time(seconds=6)
    await choose(hass, entry, "tasks")
    await tick(done=True)
    assert sent[0]["data"]["url"] == "/hearth/tasks"
    first, second = (task["name"] for task in tasks)
    assert told(sent) == [("Maya", f"Done: {first}, {second}")]
    await tick(done=False)
    assert told(sent) == []


async def test_an_event_is_added(
    hass: HomeAssistant, entry: ConfigEntry, sent: list[Alert]
) -> None:
    """New events in one alert, but not those of work or those that come into view."""
    await choose(hass, entry, "events")
    hearth = entry.runtime_data
    # The house with the demo family has no calendar that takes new events.
    plan = next(event for event in hearth.data.events if event["feed"] == "family")

    def add(*titles: str, **more: Any) -> None:
        events = [plan | {"title": title, "all_day": False} | more for title in titles]
        hearth.async_set_updated_data(
            replace(hearth.data, events=hearth.data.events + events)
        )

    tomorrow = dt_util.start_of_local_day() + timedelta(days=1, hours=15)
    when = f"{tomorrow:%a, %b %-d}"
    add("Dentist", start=tomorrow.isoformat())
    add("Picnic", all_day=True, start=None, start_date=f"{tomorrow:%Y-%m-%d}")
    await hass.async_block_till_done()
    assert sent[0]["data"]["url"] == "/hearth/calendar"
    assert told(sent) == [
        ("New on the calendar", f"Dentist, {when}, 3:00 PM"),
        ("New on the calendar", f"Picnic, {when}"),
    ]

    add(*"ABCDEFG", start=tomorrow.isoformat())
    await hass.async_block_till_done()
    ((_, message),) = told(sent)
    assert message.splitlines()[4:] == [f"E, {when}, 3:00 PM", "and 2 more"]

    add("Standup", start=tomorrow.isoformat(), feed="work")
    add("Birthday", start=(tomorrow + timedelta(days=60)).isoformat())
    await hass.async_block_till_done()
    assert told(sent) == []
