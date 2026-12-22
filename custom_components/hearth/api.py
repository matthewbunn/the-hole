"""Hearth's own API, as far as Home Assistant uses it.

The routes are described in docs/AGENT-API.md of the Hearth repository.
"""

from collections.abc import Mapping
from contextlib import suppress
from typing import Any

import aiohttp

from homeassistant.const import CONF_TOKEN, CONF_URL
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

TIMEOUT = aiohttp.ClientTimeout(total=20, sock_connect=10)


class HearthError(Exception):
    """Hearth gave no answer, or one that is not Hearth's."""


class HearthRefusedError(HearthError):
    """Hearth said no, in its own words."""

    def __init__(self, status: int, message: str) -> None:
        """Keep the words and the status they came with."""
        super().__init__(message)
        self.status = status


class HearthApi:
    """One Hearth server, asked as the parent the token belongs to."""

    def __init__(
        self, session: aiohttp.ClientSession, url: str, token: str | None = None
    ) -> None:
        """Remember where Hearth is and who asks."""
        self.url = url
        self._session = session
        self._headers = {"Authorization": f"Bearer {token}"} if token else {}

    async def ask(self, method: str, path: str, body: Any = None) -> Any:
        """Send one request and return what Hearth answers."""
        try:
            async with self._session.request(
                method,
                f"{self.url}{path}",
                json=body,
                headers=self._headers,
                allow_redirects=False,
                timeout=TIMEOUT,
            ) as response:
                answer = await response.json()
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            raise HearthError(f"{method} {path}: {err or type(err).__name__}") from err
        if 400 <= response.status < 500 and isinstance(answer, dict):
            raise HearthRefusedError(response.status, answer.get("message", "no"))
        if response.status >= 400 or not isinstance(answer, dict | list):
            raise HearthError(f"{method} {path}: status {response.status}")
        return answer


async def give_token_back(hass: HomeAssistant, data: Mapping[str, Any]) -> None:
    """Let Hearth forget a token that is not used any more."""
    hearth = HearthApi(async_get_clientsession(hass), data[CONF_URL], data[CONF_TOKEN])
    # Out of reach, or it forgot the token itself: a parent can see and end it there.
    with suppress(HearthError):
        await hearth.ask("DELETE", "/api/token")
