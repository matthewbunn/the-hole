"""Hearth's own screens, passed through Home Assistant.

A phone that can reach Home Assistant can so open Hearth, at home and away,
without a second address or a door of its own to the internet.

- Only somebody signed in to Home Assistant gets through. The page in the menu
  asks for a key first (`HearthKeyView`). The key is a cookie, because a frame
  and its pictures cannot send Home Assistant's token, and it ends with that
  person's sign-in to Home Assistant.
- Who they are in Hearth is Hearth's own matter: its sign-in cookie is passed on
  under another name, and nothing of Home Assistant's is.
- The kitchen wall is never passed on. It has no sign-in: Hearth answers it to
  the addresses of the house, and through here everybody would have one.
"""

from datetime import date
import hashlib
import hmac
from http import HTTPStatus
import logging
import re
from urllib.parse import unquote

import aiohttp
from aiohttp import hdrs, web
from aiohttp.helpers import must_be_empty_body
from multidict import CIMultiDict
from yarl import URL

from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.helpers import entity_registry as er
from homeassistant.components.http import (
    KEY_HASS,
    KEY_HASS_REFRESH_TOKEN_ID,
    HomeAssistantView,
)
from homeassistant.components.http.auth_util import async_user_not_allowed_do_auth
from homeassistant.const import CONF_TOKEN, CONF_URL
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_create_clientsession

from .api import HearthError
from .const import DOMAIN, KEY_PATH, UI_PATH
from .coordinator import HearthConfigEntry

_LOGGER = logging.getLogger(__name__)

KEY_COOKIE = "hearth-key"
# Hearth's cookies, as the browser keeps them for Home Assistant's address.
COOKIE_PREFIX = "hearth_"

# What a browser may tell Hearth. Everything else stays here.
REQUEST_HEADERS = (
    hdrs.ACCEPT,
    hdrs.ACCEPT_ENCODING,
    hdrs.ACCEPT_LANGUAGE,
    hdrs.CONTENT_LENGTH,
    hdrs.CONTENT_TYPE,
    hdrs.IF_MODIFIED_SINCE,
    hdrs.IF_NONE_MATCH,
    hdrs.IF_RANGE,
    hdrs.RANGE,
    hdrs.USER_AGENT,
    "Sec-Fetch-Dest",
    "Sec-Fetch-Mode",
    "Sec-Fetch-Site",
    "Sec-Fetch-User",
)
# What is only between Hearth and Home Assistant, not for the browser.
DROPPED_HEADERS = {
    "connection",
    "keep-alive",
    "server",
    "set-cookie",
    "trailer",
    "transfer-encoding",
    "upgrade",
}

# No limit on the whole: a camera's picture or a long video keeps coming.
TIMEOUT = aiohttp.ClientTimeout(total=None, sock_connect=10)

NOTICE = """<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{refresh}<title>Hearth</title>
<style>
body {{ margin: 0; min-height: 100vh; display: grid; place-content: center; text-align: center;
  background: #2a0d12; color: #f3e6c8; font: 18px/1.5 system-ui, sans-serif; }}
</style>
<p>{words}</p>
"""


@callback
def async_register_views(hass: HomeAssistant) -> None:
    """Open the two doors: the one that hands out keys and the one to Hearth."""
    hass.http.register_view(HearthKeyView())
    hass.http.register_view(HearthProxyView(hass))


@callback
def _loaded_entry(hass: HomeAssistant) -> HearthConfigEntry | None:
    """Return the Hearth that is set up, once it has answered."""
    return next(iter(hass.config_entries.async_loaded_entries(DOMAIN)), None)


def _key(entry: HearthConfigEntry, sign_in: str) -> str:
    """Return the key that belongs to one sign-in to Home Assistant.

    The seal is made with the token Hearth gave Home Assistant, so a key still
    opens after a restart, and no longer once Hearth is connected anew.
    """
    seal = hmac.new(entry.data[CONF_TOKEN].encode(), sign_in.encode(), hashlib.sha256)
    return f"{sign_in}.{seal.hexdigest()}"


@callback
def _holds_key(
    hass: HomeAssistant, entry: HearthConfigEntry, request: web.Request
) -> bool:
    """Say whether this request holds a key whose sign-in still stands."""
    key = request.cookies.get(KEY_COOKIE, "")
    sign_in = key.partition(".")[0]
    if not hmac.compare_digest(key.encode(), _key(entry, sign_in).encode()):
        return False
    token = hass.auth.async_get_refresh_token(sign_in)
    return token is not None and not async_user_not_allowed_do_auth(
        hass, token.user, request
    )


class HearthKeyView(HomeAssistantView):
    """Hands a key to somebody who is signed in to Home Assistant."""

    url = KEY_PATH
    name = "api:hearth:key"

    async def post(self, request: web.Request) -> web.Response:
        """Answer with the key as a cookie."""
        entry = _loaded_entry(request.app[KEY_HASS])
        if entry is None:
            raise web.HTTPServiceUnavailable
        response = web.Response(status=HTTPStatus.NO_CONTENT)
        response.set_cookie(
            KEY_COOKIE,
            _key(entry, request[KEY_HASS_REFRESH_TOKEN_ID]),
            path=UI_PATH,
            httponly=True,
            samesite="Strict",
            secure=request.secure,
        )
        return response


class HearthProxyView(HomeAssistantView):
    """Passes a request on to Hearth and its answer back."""

    url = UI_PATH + "/{path:.*}"
    name = "api:hearth:ui"
    # A frame cannot send Home Assistant's token; `_holds_key` looks at who asks.
    requires_auth = False

    def __init__(self, hass: HomeAssistant) -> None:
        """Take a session that keeps no cookies and unpacks nothing."""
        self._hass = hass
        self._session = async_create_clientsession(
            hass, cookie_jar=aiohttp.DummyCookieJar(), auto_decompress=False
        )

    async def _handle(self, request: web.Request, path: str) -> web.StreamResponse:
        """Check who asks and for what, then pass it on."""
        target = _allowed_target(request)
        entry = _loaded_entry(self._hass)
        if entry is None:
            return _notice(request, "Home Assistant has no Hearth to show right now.")
        if not _holds_key(self._hass, entry, request):
            # Not a 401: Hearth's page would take that for a sign-out from Hearth.
            return _notice(request, "Open Hearth from the menu of Home Assistant.")
        if request.path == UI_PATH + "/api/kiosk-calendar":
            return await self._calendar(request, entry)
        try:
            return await self._pass_on(request, entry.data[CONF_URL], target)
        except (aiohttp.ClientError, TimeoutError) as err:
            _LOGGER.debug("Hearth did not answer %s: %s", request.path, err)
            return _notice(request, "Hearth does not answer. Trying again.", again=True)

    get = _handle
    head = _handle
    post = _handle
    put = _handle
    patch = _handle
    delete = _handle

    async def _calendar(
        self, request: web.Request, entry: HearthConfigEntry
    ) -> web.Response:
        """Read only the family feed for an authorized HA calendar reader."""
        if request.method != "GET":
            raise web.HTTPMethodNotAllowed(request.method, ["GET"])
        # _holds_key already verified the signed cookie against this HA session.
        token = self._hass.auth.async_get_refresh_token(
            request.cookies[KEY_COOKIE].partition(".")[0]
        )
        entity = er.async_get(self._hass).async_get_entity_id(
            "calendar", DOMAIN, f"{entry.entry_id}_calendar"
        )
        if (
            token is None
            or not entity
            or self._hass.states.get(entity) is None
            or not token.user.permissions.check_entity(entity, POLICY_READ)
        ):
            raise web.HTTPForbidden
        try:
            first = date.fromisoformat(request.query["from"])
            last = date.fromisoformat(request.query["to"])
        except (KeyError, ValueError) as err:
            raise web.HTTPBadRequest from err
        if not 0 <= (last - first).days < 42:
            raise web.HTTPBadRequest
        try:
            data = await entry.runtime_data.family_calendar(first, last)
        except HearthError as err:
            raise web.HTTPBadGateway from err
        return web.json_response(data, headers={hdrs.CACHE_CONTROL: "private, no-store"})

    async def _pass_on(
        self, request: web.Request, base: str, target: str
    ) -> web.StreamResponse:
        """Send the request to Hearth and stream the answer back as it comes."""
        async with self._session.request(
            request.method,
            URL(f"{base}{target}", encoded=True),
            headers=_request_headers(request),
            data=request.content if request.body_exists else None,
            allow_redirects=False,
            timeout=TIMEOUT,
            skip_auto_headers=REQUEST_HEADERS,
        ) as answer:
            headers = _answer_headers(answer, request.secure)
            if must_be_empty_body(request.method, answer.status):
                headers.popall(hdrs.CONTENT_LENGTH, None)
                return web.Response(status=answer.status, headers=headers)
            response = web.StreamResponse(status=answer.status, headers=headers)
            await response.prepare(request)
            try:
                async for part in answer.content.iter_any():
                    await response.write(part)
            except (aiohttp.ClientError, ConnectionError) as err:
                # The status is out already, so all that is left is to end it here.
                _LOGGER.debug("Hearth's answer to %s broke off: %s", request.path, err)
                if request.transport is not None:
                    request.transport.abort()
            return response


def _allowed_target(request: web.Request) -> str:
    """Return the path and query to ask Hearth for, unless it is the wall's."""
    raw = request.rel_url.raw_path.removeprefix(UI_PATH)
    parts = [part for part in re.split(r"[/\\]", unquote(raw)) if part]
    if (
        parts[:1] == ["panel"]
        or parts[:2] == ["api", "panel"]
        or not {".", ".."}.isdisjoint(parts)
    ):
        raise web.HTTPNotFound
    query = request.rel_url.raw_query_string
    return f"{raw}?{query}" if query else raw


def _request_headers(request: web.Request) -> CIMultiDict[str]:
    """Return what Hearth is told: the browser's own words and where it is shown."""
    headers = CIMultiDict(
        (name, request.headers[name])
        for name in REQUEST_HEADERS
        if name in request.headers
    )
    cookies = "; ".join(
        f"{name.removeprefix(COOKIE_PREFIX)}={value}"
        for name, value in request.cookies.items()
        if name.startswith(COOKIE_PREFIX)
    )
    if cookies:
        headers[hdrs.COOKIE] = cookies
    # Hearth refuses a change that another site's page asks for. A page of this
    # address is its own page here, so only a stranger's name is passed on.
    origin = request.headers.get(hdrs.ORIGIN)
    if origin and origin.partition("://")[2].lower() != request.host.lower():
        headers[hdrs.ORIGIN] = origin
    headers["X-Ingress-Path"] = UI_PATH
    # Hearth closes the wall to whatever comes through a proxy, so say this is one.
    headers[hdrs.X_FORWARDED_FOR] = request.remote or "unknown"
    return headers


def _answer_headers(answer: aiohttp.ClientResponse, secure: bool) -> CIMultiDict[str]:
    """Return Hearth's headers, its cookies renamed and kept to its own path."""
    headers = CIMultiDict(
        (name, value)
        for name, value in answer.headers.items()
        if name.lower() not in DROPPED_HEADERS
    )
    for cookie in answer.headers.getall(hdrs.SET_COOKIE, ()):
        pair, *attributes = cookie.split(";")
        kept = [
            a.strip() for a in attributes if a.strip().lower().startswith("max-age=")
        ]
        headers.add(
            hdrs.SET_COOKIE,
            "; ".join(
                [
                    COOKIE_PREFIX + pair.strip(),
                    *kept,
                    f"Path={UI_PATH}",
                    "HttpOnly",
                    "SameSite=Strict",
                    *(["Secure"] if secure else []),
                ]
            ),
        )
    return headers


def _notice(request: web.Request, words: str, *, again: bool = False) -> web.Response:
    """Say why there is no Hearth: a page for a page, data for data."""
    status = HTTPStatus.BAD_GATEWAY if again else HTTPStatus.SERVICE_UNAVAILABLE
    headers = {hdrs.CACHE_CONTROL: "no-store"}
    if "text/html" not in request.headers.get(hdrs.ACCEPT, ""):
        return web.json_response(
            {"error": "unavailable", "message": words}, status=status, headers=headers
        )
    refresh = '<meta http-equiv="refresh" content="5">\n' if again else ""
    return web.Response(
        text=NOTICE.format(words=words, refresh=refresh),
        content_type="text/html",
        status=status,
        headers=headers,
    )
