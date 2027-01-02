"""Hearth's own screens, passed through Home Assistant."""

from http import HTTPStatus
from typing import Any

from aiohttp import ClientPayloadError, web
from aiohttp.test_utils import TestClient
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
import pytest
from pytest_homeassistant_custom_component.common import MockUser
from pytest_homeassistant_custom_component.typing import ClientSessionGenerator
from yarl import URL

from house import House

KEY = "/api/hearth/key"
UI = "/api/hearth/ui"


def as_written(browser: TestClient, path: str) -> URL:
    """Return the address of a page of Hearth without tidying it up."""
    return URL(f"{browser.make_url(UI)}{path}", encoded=True)


@pytest.fixture
async def browser(
    hass: HomeAssistant, entry: ConfigEntry, hass_client: ClientSessionGenerator
) -> TestClient:
    """Return a browser with the page from the menu open: it asked for its key."""
    client = await hass_client()
    answer = await client.post(KEY)
    assert answer.status == HTTPStatus.NO_CONTENT
    return client


@pytest.fixture
async def upstream(
    hass: HomeAssistant, entry: ConfigEntry, aiohttp_server: Any
) -> list[web.Request]:
    """Put a server that only listens in Hearth's place, and return what it hears."""
    heard = []

    async def listen(request: web.Request) -> web.StreamResponse:
        await request.read()
        heard.append(request)
        if request.path == "/breaks-off":
            answer = web.StreamResponse(headers={"Content-Length": "100"})
            await answer.prepare(request)
            await answer.write(b"half")
            request.transport.abort()
            return answer
        answer = web.Response(text="heard", headers={"x-burrow-as": "maya"})
        answer.headers["Set-Cookie"] = (
            "burrow_sid=new; HttpOnly; SameSite=Lax; Path=/; Max-Age=60"
        )
        return answer

    app = web.Application()
    app.router.add_route("*", "/{path:.*}", listen)
    server = await aiohttp_server(app)
    hass.config_entries.async_update_entry(
        entry, data={**entry.data, "url": str(server.make_url("")).rstrip("/")}
    )
    return heard


async def test_signing_in(browser: TestClient, house: House) -> None:
    """The page finds its files and keeps the sign-in, all below Home Assistant's path."""
    page = await browser.get(f"{UI}/grocery", headers={"Accept": "text/html"})
    assert page.status == HTTPStatus.OK
    assert f'src="{UI}/assets/' in await page.text()

    async def who() -> str | None:
        answer = await browser.get(f"{UI}/api/session")
        user = (await answer.json())["user"]
        return user and user["name"]

    assert await who() is None
    await browser.post(f"{UI}/api/session", json=house.sign_in("maya"))
    assert await who() == "Maya"
    await browser.delete(f"{UI}/api/session")
    assert await who() is None


@pytest.mark.parametrize(
    "path",
    [
        "/panel",
        "/panel/",
        "//panel",
        "/%70anel",
        "/api/panel",
        "/api/panel/m/map/care",
        "/api/%2e/panel",
        "/api%2Fpanel",
        "/api\\panel",
    ],
)
async def test_the_wall_is_never_passed_on(browser: TestClient, path: str) -> None:
    """The kitchen wall has no sign-in, so it stays at home."""
    answer = await browser.session.get(as_written(browser, path))
    assert answer.status == HTTPStatus.NOT_FOUND


async def test_what_hearth_hears(
    browser: TestClient, upstream: list[web.Request]
) -> None:
    """The browser's own words and Hearth's cookie; nothing that opens Home Assistant."""
    browser.session.cookie_jar.update_cookies({"other": "home-assistants"})
    answer = await browser.session.put(
        as_written(browser, "/api/x?y=%2F&z"),
        data=b"\x00\x01body",
        headers={"Range": "bytes=0-1", "X-Real-IP": "1.2.3.4", "Cookie": "a=b"},
    )
    assert await answer.text() == "heard"
    assert answer.headers["x-burrow-as"] == "maya"
    kept = answer.headers["Set-Cookie"].split("; ")
    assert kept[0] == "hearth_burrow_sid=new"
    assert set(kept[1:]) == {"HttpOnly", "SameSite=Strict", f"Path={UI}", "Max-Age=60"}

    await browser.get(f"{UI}/")
    first, second = upstream
    assert first.raw_path == "/api/x?y=%2F&z"
    assert await first.read() == b"\x00\x01body"
    assert first.headers["Range"] == "bytes=0-1"
    assert first.headers["X-Ingress-Path"] == UI
    assert first.headers["X-Forwarded-For"] == "127.0.0.1"
    assert "Cookie" not in first.headers
    assert "X-Real-IP" not in first.headers
    for request in upstream:
        assert "Authorization" not in request.headers
    assert second.headers["Cookie"] == "burrow_sid=new"


async def test_another_site_cannot_ask_for_a_change(
    browser: TestClient, house: House
) -> None:
    """Hearth hears who asks when it is not a page of this address."""
    for origin, status in (
        (str(browser.make_url("")).rstrip("/"), HTTPStatus.OK),
        ("https://elsewhere.example", HTTPStatus.FORBIDDEN),
    ):
        answer = await browser.post(
            f"{UI}/api/session", json=house.sign_in("maya"), headers={"Origin": origin}
        )
        assert answer.status == status


async def test_a_key_is_needed(
    hass: HomeAssistant,
    browser: TestClient,
    hass_client_no_auth: ClientSessionGenerator,
    hass_admin_user: MockUser,
) -> None:
    """It comes with a sign-in to Home Assistant and ends with it."""
    stranger = await hass_client_no_auth()
    assert (await stranger.post(KEY)).status == HTTPStatus.UNAUTHORIZED

    # Not a 401 or 403, which Hearth's page would take for its own.
    data = await stranger.get(f"{UI}/api/session")
    assert data.status == HTTPStatus.SERVICE_UNAVAILABLE
    page = await stranger.get(f"{UI}/", headers={"Accept": "text/html"})
    assert "Open Hearth from the menu" in await page.text()
    forged = {"Cookie": f"hearth-key={next(iter(hass_admin_user.refresh_tokens))}.0"}
    answer = await stranger.get(f"{UI}/", headers=forged)
    assert answer.status == HTTPStatus.SERVICE_UNAVAILABLE

    assert (await browser.get(f"{UI}/")).status == HTTPStatus.OK
    for token in list(hass_admin_user.refresh_tokens.values()):
        hass.auth.async_remove_refresh_token(token)
    answer = await browser.get(f"{UI}/")
    assert answer.status == HTTPStatus.SERVICE_UNAVAILABLE


async def test_when_hearth_is_away(
    hass: HomeAssistant, entry: ConfigEntry, browser: TestClient
) -> None:
    """A page that tries again, and an answer Hearth's own page understands."""
    hass.config_entries.async_update_entry(
        entry, data={**entry.data, "url": "http://127.0.0.1:1"}
    )
    page = await browser.get(f"{UI}/", headers={"Accept": "text/html"})
    assert page.status == HTTPStatus.BAD_GATEWAY
    assert 'http-equiv="refresh"' in await page.text()
    data = await browser.get(f"{UI}/api/session")
    assert data.status == HTTPStatus.BAD_GATEWAY
    assert (await data.json())["message"]


@pytest.mark.usefixtures("upstream")
async def test_an_answer_that_breaks_off(browser: TestClient) -> None:
    """The browser learns that it did not get everything."""
    answer = await browser.get(f"{UI}/breaks-off")
    with pytest.raises(ClientPayloadError):
        await answer.read()


async def test_calendar_without_hearth_login(
    browser: TestClient, hass_client_no_auth: ClientSessionGenerator
) -> None:
    """An HA calendar reader sees family dates, without acquiring a Hearth session."""
    from datetime import date, timedelta

    day = date.today()
    route = f"{UI}/api/kiosk-calendar?from={day}&to={day + timedelta(days=41)}"
    stranger = await hass_client_no_auth()
    assert (await stranger.get(route)).status == HTTPStatus.SERVICE_UNAVAILABLE
    assert (await browser.get(f"{UI}/kiosk")).status == HTTPStatus.OK
    answer = await browser.get(route)
    assert answer.status == HTTPStatus.OK
    assert "no-store" in answer.headers["Cache-Control"]
    result = await answer.json()
    assert [feed["id"] for feed in result["feeds"]] == ["family"]
    assert result["feeds"][0]["account_email"] is None
    assert result["events"]
    for event in result["events"]:
        assert event["feed"] == "family"
        assert "project" not in event and "added_by" not in event
    assert (await (await browser.get(f"{UI}/api/session")).json())["user"] is None
    assert (await browser.get(f"{UI}/api/m/projects/state")).status == 401
    assert (await browser.post(route)).status == HTTPStatus.METHOD_NOT_ALLOWED
    assert (await browser.get(f"{UI}/api/kiosk-calendar?from={day}&to=bad")).status == 400
    long = f"{UI}/api/kiosk-calendar?from={day}&to={day + timedelta(days=42)}"
    assert (await browser.get(long)).status == HTTPStatus.BAD_REQUEST


async def test_calendar_requires_entity_access(
    hass: HomeAssistant, browser: TestClient, hass_admin_user: MockUser, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A valid HA session alone does not grant access to the calendar."""
    permissions = type(hass_admin_user.permissions)
    monkeypatch.setattr(permissions, "check_entity", lambda *_: False)
    route = f"{UI}/api/kiosk-calendar?from=2027-01-01&to=2027-01-31"
    assert (await browser.get(route)).status == HTTPStatus.FORBIDDEN
