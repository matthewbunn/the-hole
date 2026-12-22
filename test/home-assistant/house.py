"""A throwaway Hearth to test with."""

import json
from pathlib import Path
from typing import Any

import aiohttp


def write_pets(pets: Path, **needs: int) -> None:
    """Write down what Buddy needs, and every how many hours."""
    care = [
        {"id": label.lower(), "label": label, "every_hours": hours}
        for label, hours in needs.items()
    ]
    # In one go, so that Hearth never reads half a file.
    new = pets.with_suffix(".new")
    new.write_text(json.dumps({"pets": [{"name": "Buddy", "care": care}]}))
    new.replace(pets)


class House:
    """The throwaway Hearth."""

    def __init__(self, url: str, passwords: dict[str, str], pets: Path) -> None:
        """Remember where it is, how its people sign in, and its file of pets."""
        self.url = url
        self.passwords = passwords
        self.pets = pets

    async def ask(
        self, method: str, path: str, body: Any = None, *, as_: str = "alex"
    ) -> Any:
        """Ask it something as one of the family, past Home Assistant."""
        async with aiohttp.ClientSession(
            self.url, cookie_jar=aiohttp.CookieJar(unsafe=True)
        ) as session:
            await session.post("/api/session", json=self.sign_in(as_))
            async with session.request(method, path, json=body) as answer:
                assert answer.status == 200, await answer.text()
                return await answer.json()

    def sign_in(self, name: str) -> dict[str, str]:
        """Return what this person signs in with."""
        return {"username": name, "secret": self.passwords[name]}

    async def tokens(self) -> list[str]:
        """Return the names of the tokens that still open it."""
        tokens = await self.ask("GET", "/api/admin/tokens")
        return [token["name"] for token in tokens if not token["revoked_at"]]
