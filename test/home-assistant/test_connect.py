"""Connecting, connecting again, and leaving without a trace."""

from homeassistant.config_entries import SOURCE_USER, ConfigEntry, ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
import pytest

from custom_components.hearth.api import give_token_back
from custom_components.hearth.const import DOMAIN
from house import House


async def test_a_parent_connects(hass: HomeAssistant, house: House) -> None:
    """Every wrong answer is explained, and the right one keeps only a token."""
    form = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": SOURCE_USER}
    )
    assert form["type"] is FlowResultType.FORM

    right = {"url": house.url, "username": "alex", "password": house.passwords["alex"]}
    for wrong, errors in (
        ({"url": "ftp://hearth"}, {"url": "invalid_url"}),
        ({"url": "http://127.0.0.1:1"}, {"base": "cannot_connect"}),
        ({"password": "no"}, {"base": "invalid_auth"}),
        (
            {"username": "maya", "password": house.passwords["maya"]},
            {"base": "not_a_parent"},
        ),
    ):
        form = await hass.config_entries.flow.async_configure(
            form["flow_id"], right | wrong
        )
        assert form["errors"] == errors

    # The address of the wall is as good, also without the http:// in front.
    pasted = house.url.removeprefix("http://") + "/panel"
    done = await hass.config_entries.flow.async_configure(
        form["flow_id"], right | {"url": pasted}
    )
    await hass.async_block_till_done()
    assert done["type"] is FlowResultType.CREATE_ENTRY
    assert done["title"] == "Hearth"
    assert done["data"].keys() == {"url", "token"}
    assert done["data"]["url"] == house.url
    assert done["result"].state is ConfigEntryState.LOADED

    second = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": SOURCE_USER}
    )
    assert second["reason"] == "single_instance_allowed"


@pytest.mark.parametrize("again", ["reconfigure", "reauth"])
async def test_connecting_again_returns_the_old_token(
    hass: HomeAssistant, house: House, entry: ConfigEntry, again: str
) -> None:
    """There is a new token, and Hearth forgets the one before."""
    old, tokens = entry.data["token"], await house.tokens()
    form = await hass.config_entries.flow.async_init(
        DOMAIN,
        context={"source": again, "entry_id": entry.entry_id},
        data=entry.data if again == "reauth" else None,
    )
    done = await hass.config_entries.flow.async_configure(
        form["flow_id"],
        {"url": house.url, "username": "sam", "password": house.passwords["sam"]},
    )
    await hass.async_block_till_done()
    assert done["reason"] == f"{again}_successful"
    assert entry.state is ConfigEntryState.LOADED
    assert entry.data["token"] != old
    assert await house.tokens() == tokens


async def test_a_refused_token_asks_for_a_sign_in(
    hass: HomeAssistant, entry: ConfigEntry
) -> None:
    """When a parent ends the token in Hearth, Home Assistant says so."""
    await give_token_back(hass, entry.data)
    await entry.runtime_data.async_refresh()
    await hass.async_block_till_done()
    (flow,) = hass.config_entries.flow.async_progress()
    assert flow["context"]["source"] == "reauth"


async def test_removing_it_leaves_no_token(
    hass: HomeAssistant, house: House, entry: ConfigEntry
) -> None:
    """The token ends with the integration."""
    before = await house.tokens()
    await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert len(await house.tokens()) == len(before) - 1
