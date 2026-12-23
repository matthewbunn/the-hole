"""Hearth in Home Assistant: its screens in the menu, its lists and buttons here."""

from pathlib import Path

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .alerts import async_start_alerts
from .api import give_token_back
from .const import DOMAIN, PANEL_PATH, PANEL_SCRIPT
from .coordinator import HearthConfigEntry, HearthCoordinator
from .proxy import async_register_views

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

PLATFORMS = [
    Platform.BINARY_SENSOR,
    Platform.BUTTON,
    Platform.CALENDAR,
    Platform.SENSOR,
    Platform.TEXT,
    Platform.TODO,
]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Open what Home Assistant can only open once."""
    async_register_views(hass)
    script = Path(__file__).parent / "panel" / "hearth-panel.js"
    await hass.http.async_register_static_paths(
        [StaticPathConfig(PANEL_SCRIPT, str(script))]
    )
    return True


async def async_setup_entry(hass: HomeAssistant, entry: HearthConfigEntry) -> bool:
    """Read Hearth, show what it knows, and put it in the menu."""
    coordinator = HearthCoordinator(hass, entry)
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    async_start_alerts(hass, entry)

    integration = await async_get_integration(hass, DOMAIN)
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_PATH,
        webcomponent_name="hearth-panel",
        sidebar_title=entry.title,
        sidebar_icon="mdi:fireplace",
        # A new version has a new address, so no browser keeps the old one.
        module_url=f"{PANEL_SCRIPT}?v={integration.version}",
        handle_safe_area=True,
    )
    entry.async_on_unload(lambda: frontend.async_remove_panel(hass, PANEL_PATH))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: HearthConfigEntry) -> bool:
    """Take the lists and buttons away again."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: HearthConfigEntry) -> None:
    """Leave no token behind in Hearth."""
    await give_token_back(hass, entry.data)
