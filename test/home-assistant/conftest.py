"""The Home Assistant integration, tested against the real Hearth of this repository.

One throwaway Hearth with the tests' family runs for all tests, so what they say
about its answers stays true. Each test changes something else in it.

How to run them: docs/HOME-ASSISTANT.md.
"""

from collections.abc import Generator
import os
from pathlib import Path
import re
import subprocess

from homeassistant.config_entries import SOURCE_USER, ConfigEntry
from homeassistant.core import HomeAssistant
import pytest
from pytest_homeassistant_custom_component.common import mock_component

from custom_components.hearth.const import DOMAIN
from house import House, write_pets

REPO = Path(__file__).parents[2]


@pytest.fixture(scope="session")
def house(tmp_path_factory: pytest.TempPathFactory) -> Generator[House]:
    """Start the throwaway Hearth."""
    data = tmp_path_factory.mktemp("hearth")
    pets = data / "pets.json"
    write_pets(pets, Fed=12, Walk=6)
    # Nothing of the person who runs this gets in: no variables and no .env file.
    env = {
        "PATH": os.environ["PATH"],
        "HOME": str(data),
        "BURROW_DB": str(data / "hearth.sqlite"),
        "BURROW_HOST": "127.0.0.1",
        "BURROW_PORT": "0",
        "BURROW_DEMO_MODE": "on",
        "BURROW_FAMILY_CONFIG": str(REPO / "test/fixtures/family.json"),
        "BURROW_HOUSE_NAME": "Hearth",
        "BURROW_PETS_CONFIG": str(pets),
        "BURROW_TZ": "America/New_York",
    }
    bun = ["bun", "--no-env-file"]
    subprocess.run(
        [*bun, "server/seed.ts"], cwd=REPO, env=env, check=True, capture_output=True
    )
    lines = (data / "initial-credentials.txt").read_text().splitlines()
    passwords = dict(line.split() for line in lines if len(line.split()) == 2)

    with subprocess.Popen(
        [*bun, "server/index.ts"], cwd=REPO, env=env, stdout=subprocess.PIPE, text=True
    ) as server:
        for line in server.stdout:
            if match := re.search(r"is open at (http://\S+)", line):
                break
        yield House(match[1], passwords, pets)
        server.terminate()


@pytest.fixture(autouse=True)
async def home(
    hass: HomeAssistant, socket_enabled: None, enable_custom_integrations: None
) -> None:
    """Prepare a Home Assistant in the house's time zone, without its own pages."""
    await hass.config.async_set_time_zone("America/New_York")
    mock_component(hass, "frontend")


@pytest.fixture
async def entry(hass: HomeAssistant, house: House) -> ConfigEntry:
    """Connect Home Assistant to the throwaway Hearth."""
    result = await hass.config_entries.flow.async_init(
        DOMAIN,
        context={"source": SOURCE_USER},
        data={
            "url": house.url,
            "username": "alex",
            "password": house.passwords["alex"],
        },
    )
    await hass.async_block_till_done()
    return result["result"]
