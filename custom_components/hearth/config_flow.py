"""Connect Home Assistant to a Hearth server, and choose who is alerted."""

from collections.abc import Mapping
from typing import Any

import aiohttp
import probatio
from yarl import URL

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlow,
    OptionsFlowWithReload,
)
from homeassistant.const import CONF_PASSWORD, CONF_TOKEN, CONF_URL, CONF_USERNAME
from homeassistant.core import callback
from homeassistant.helpers.aiohttp_client import async_create_clientsession
from homeassistant.helpers.selector import (
    DeviceSelector,
    DeviceSelectorConfig,
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
    TimeSelector,
)

from .api import HearthApi, HearthError, HearthRefusedError, give_token_back
from .const import (
    ALERTS,
    CONF_ALERTS,
    CONF_PHONES,
    CONF_QUIET_FROM,
    CONF_QUIET_UNTIL,
    DEFAULT_QUIET_FROM,
    DEFAULT_QUIET_UNTIL,
    DOMAIN,
)

# All that Home Assistant's token may do in Hearth. "keeper" is what lets a
# parent's token act for the children too.
SCOPES = [
    "core:read",
    "grocery:read",
    "grocery:write",
    "grocery:keeper",
    "tasks:read",
    "tasks:write",
    "tasks:keeper",
    "calendar:read",
    "calendar:keeper",
    "map:read",
    "map:write",
]

# What Hearth's refusals mean while connecting.
REFUSALS = {
    401: "invalid_auth",
    403: "not_a_parent",
    404: "too_old",
    421: "host_refused",
    429: "too_many_tries",
}

CONNECT_FORM = probatio.Schema(
    {
        probatio.Required(CONF_URL): TextSelector(
            TextSelectorConfig(type=TextSelectorType.URL)
        ),
        probatio.Required(CONF_USERNAME): TextSelector(
            TextSelectorConfig(autocomplete="username")
        ),
        probatio.Required(CONF_PASSWORD): TextSelector(
            TextSelectorConfig(
                type=TextSelectorType.PASSWORD, autocomplete="current-password"
            )
        ),
    }
)

OPTIONS_FORM = probatio.Schema(
    {
        probatio.Optional(CONF_PHONES, default=[]): DeviceSelector(
            DeviceSelectorConfig(integration="mobile_app", multiple=True)
        ),
        probatio.Optional(CONF_ALERTS, default=list(ALERTS)): SelectSelector(
            SelectSelectorConfig(
                options=list(ALERTS),
                multiple=True,
                mode=SelectSelectorMode.LIST,
                translation_key=CONF_ALERTS,
            )
        ),
        probatio.Required(CONF_QUIET_FROM, default=DEFAULT_QUIET_FROM): TimeSelector(),
        probatio.Required(
            CONF_QUIET_UNTIL, default=DEFAULT_QUIET_UNTIL
        ): TimeSelector(),
    }
)


class HearthConfigFlow(ConfigFlow, domain=DOMAIN):
    """Ask where Hearth is and for a parent's sign-in; keep only a token."""

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        """Return the form about alerts."""
        return HearthOptionsFlow()

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Connect for the first time."""
        return await self._async_connect("user", user_input)

    async def async_step_reconfigure(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Connect again, for instance because Hearth has a new address."""
        return await self._async_connect(
            "reconfigure", user_input, self._get_reconfigure_entry()
        )

    async def async_step_reauth(
        self, entry_data: Mapping[str, Any]
    ) -> ConfigFlowResult:
        """Hearth does not take the token any more."""
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Sign in again for a new token."""
        return await self._async_connect(
            "reauth_confirm", user_input, self._get_reauth_entry()
        )

    async def _async_connect(
        self,
        step_id: str,
        user_input: dict[str, Any] | None,
        entry: ConfigEntry | None = None,
    ) -> ConfigFlowResult:
        """Show the form, or sign in with what was filled in."""
        errors: dict[str, str] = {}
        if user_input is not None:
            try:
                url = _origin(user_input[CONF_URL])
                title, token = await self._async_get_token(
                    url, user_input[CONF_USERNAME], user_input[CONF_PASSWORD]
                )
            except ValueError:
                errors[CONF_URL] = "invalid_url"
            except HearthRefusedError as err:
                errors["base"] = REFUSALS.get(err.status, "cannot_connect")
            except HearthError:
                errors["base"] = "cannot_connect"
            else:
                data = {CONF_URL: url, CONF_TOKEN: token}
                if entry is None:
                    return self.async_create_entry(title=title, data=data)
                await give_token_back(self.hass, entry.data)
                return self.async_update_reload_and_abort(entry, data=data)

        shown = user_input or (entry.data if entry else {})
        return self.async_show_form(
            step_id=step_id,
            data_schema=self.add_suggested_values_to_schema(
                CONNECT_FORM, {k: v for k, v in shown.items() if k != CONF_PASSWORD}
            ),
            errors=errors,
        )

    async def _async_get_token(
        self, url: str, username: str, password: str
    ) -> tuple[str, str]:
        """Sign in as a parent just long enough to get a token.

        Returns the name of the house and the token.
        """
        # Hearth's sign-in is a cookie, also at an address that is only a number.
        session = async_create_clientsession(
            self.hass, cookie_jar=aiohttp.CookieJar(unsafe=True)
        )
        hearth = HearthApi(session, url)
        if await hearth.ask("GET", "/healthz") != {"ok": True}:
            raise HearthError("something else answers there")
        try:
            await hearth.ask("GET", "/api/pulse")
        except HearthRefusedError as err:
            # It asks who we are, as it should. An older Hearth has no such route.
            if err.status != 401:
                raise
        person = await hearth.ask(
            "POST", "/api/session", {"username": username, "secret": password}
        )
        try:
            house = await hearth.ask("GET", "/api/session")
            minted = await hearth.ask(
                "POST",
                "/api/admin/tokens",
                {"name": "Home Assistant", "user_id": person["id"], "scopes": SCOPES},
            )
        finally:
            await hearth.ask("DELETE", "/api/session")
        return house["branding"]["houseName"], minted["token"]


class HearthOptionsFlow(OptionsFlowWithReload):
    """Choose which phones are alerted, about what, and when they stay quiet."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Show the form, or keep what was chosen."""
        if user_input is not None:
            return self.async_create_entry(data=user_input)
        return self.async_show_form(
            step_id="init",
            data_schema=self.add_suggested_values_to_schema(
                OPTIONS_FORM, self.config_entry.options
            ),
        )


def _origin(address: str) -> str:
    """Return where Hearth is, whichever of its pages was pasted."""
    address = address.strip()
    if "://" not in address:
        address = f"http://{address}"
    url = URL(address)
    if url.scheme not in ("http", "https"):
        raise ValueError(address)
    return str(url.origin())
