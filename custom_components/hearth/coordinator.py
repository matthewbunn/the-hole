"""What Hearth knows, read again as soon as something changes there."""

import asyncio
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta
import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_TOKEN, CONF_URL
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import (
    ConfigEntryAuthFailed,
    HomeAssistantError,
    ServiceValidationError,
)
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util

from .api import HearthApi, HearthError, HearthRefusedError
from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

# Hearth counts its changes, so a glance every few seconds is enough to keep up.
GLANCE = timedelta(seconds=5)
# Some things change without being counted: a new day, or what a calendar brings.
READ_ANYWAY = timedelta(minutes=1)
# How far ahead events are kept, within the 62 days Hearth answers at once.
EVENT_DAYS = 60

type HearthConfigEntry = ConfigEntry[HearthCoordinator]


@dataclass(frozen=True, kw_only=True)
class HearthData:
    """Hearth at one moment, in its own words (docs/AGENT-API.md)."""

    changes: int
    # The house's day, which tasks and dinner are about.
    today: str
    # Person id to name, and to that person's tasks of today.
    people: dict[str, str]
    tasks: dict[str, list[dict[str, Any]]]
    groceries: list[dict[str, Any]]
    checked_groceries: list[dict[str, Any]]
    pets: list[dict[str, Any]]
    dinner: str
    countdowns: list[dict[str, Any]]
    events: list[dict[str, Any]]
    # The care that is due, as (pet id, item id).
    due: frozenset[tuple[str, str]] = frozenset()


class HearthCoordinator(DataUpdateCoordinator[HearthData]):
    """Keeps Home Assistant in step with Hearth, both ways."""

    config_entry: HearthConfigEntry

    def __init__(self, hass: HomeAssistant, entry: HearthConfigEntry) -> None:
        """Look at Hearth every few seconds."""
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=DOMAIN,
            update_interval=GLANCE,
            always_update=False,
        )
        self._api = HearthApi(
            async_get_clientsession(hass), entry.data[CONF_URL], entry.data[CONF_TOKEN]
        )
        self._read_at = dt_util.utc_from_timestamp(0)
        self._one_at_a_time = asyncio.Lock()

    async def _async_update_data(self) -> HearthData:
        """Look at Hearth, but never let an older look replace a newer one."""
        async with self._one_at_a_time:
            return await self._look()

    async def _look(self) -> HearthData:
        """Read Hearth again if it changed, and work out which care is due now."""
        now = dt_util.utcnow()
        try:
            # Counted before reading, so what changes meanwhile is read next time.
            changes = (await self._api.ask("GET", "/api/pulse"))["last"]
            data = self.data
            if (
                data is None
                or data.changes != changes
                or now - self._read_at >= READ_ANYWAY
            ):
                data = await self._read(changes)
                self._read_at = now
        except HearthRefusedError as err:
            if err.status in (401, 403):
                raise ConfigEntryAuthFailed(str(err)) from err
            raise UpdateFailed(str(err)) from err
        except HearthError as err:
            raise UpdateFailed(str(err)) from err
        return replace(data, due=_due(data.pets, now))

    async def _read(self, changes: int) -> HearthData:
        """Read everything Home Assistant shows."""
        today = dt_util.now().date()
        people, groceries, care, dinner, countdowns, events = await asyncio.gather(
            self._api.ask("GET", "/api/people"),
            self._api.ask("GET", "/api/m/grocery/state"),
            self._api.ask("GET", "/api/m/map/care"),
            self._api.ask("GET", "/api/m/grocery/dinner"),
            self._api.ask("GET", "/api/m/calendar/countdowns"),
            self.events(today, today + timedelta(days=EVENT_DAYS)),
        )
        names = {p["id"]: p["name"] for p in people if p["disabled_at"] is None}
        tasks = await asyncio.gather(
            *(self._api.ask("GET", f"/api/m/tasks/today?user={id_}") for id_ in names)
        )
        dishes = {day["day"]: day["dish"] for day in dinner["days"]}
        return HearthData(
            changes=changes,
            today=dinner["today"],
            people=names,
            tasks={id_: day["items"] for id_, day in zip(names, tasks, strict=True)},
            groceries=groceries["items"],
            checked_groceries=groceries["checked"],
            pets=care["pets"],
            dinner=dishes[dinner["today"]] or "",
            countdowns=[c for c in countdowns["countdowns"] if not c["hidden"]],
            events=events,
        )

    async def events(self, first: date, last: date) -> list[dict[str, Any]]:
        """Return the events on these days, at most 62 of them."""
        answer = await self._api.ask(
            "GET", f"/api/m/calendar/events?from={first}&to={last}"
        )
        return answer["events"]

    async def family_calendar(self, first: date, last: date) -> dict[str, Any]:
        """Project the existing calendar onto a read-only kiosk response."""
        data = await self._api.ask(
            "GET", f"/api/m/calendar/events?from={first}&to={last}"
        )
        fields = (
            "id", "feed", "title", "location", "all_day", "start", "end",
            "start_date", "end_date", "days", "start_label", "end_label",
        )
        events = [
            {key: event[key] for key in fields}
            for event in data["events"]
            if event["feed"] == "family"
            and not event.get("project")
            and not event["id"].startswith("project:")
        ]
        feed = next(f for f in data["feeds"] if f["id"] == "family")
        return {
            "from": first.isoformat(),
            "to": last.isoformat(),
            "tz": data["tz"],
            "events": events,
            "synced_at": feed["last_synced_at"],
            "stale": feed["stale"],
            "feeds": [{
                "id": "family", "label": "Family", "person": None,
                "account_email": None, "last_error": None,
                "state": feed["state"], "stale": feed["stale"],
                "last_synced_at": feed["last_synced_at"],
            }],
        }

    async def change(self, method: str, path: str, body: Any = None) -> None:
        """Change something in Hearth, and show at once what came of it."""
        try:
            await self._api.ask(method, path, body)
        except HearthRefusedError as err:
            # Hearth's own words, written for whoever tapped.
            raise ServiceValidationError(str(err)) from err
        except HearthError as err:
            raise HomeAssistantError(
                translation_domain=DOMAIN, translation_key="no_answer"
            ) from err
        await self.async_refresh()

    async def care_done(self, care: tuple[str, str]) -> None:
        """Say that a pet got what it needs, just now."""
        pet_id, item_id = care
        await self.change("POST", "/api/m/map/care", {"pet": pet_id, "item": item_id})


def _due(pets: list[dict[str, Any]], now: datetime) -> frozenset[tuple[str, str]]:
    """Return the care that is due: its time has come, or it was never done."""
    return frozenset(
        (pet["id"], item["id"])
        for pet in pets
        for item in pet["items"]
        if item["due_at"] is None or datetime.fromisoformat(item["due_at"]) <= now
    )
