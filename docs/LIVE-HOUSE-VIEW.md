# Live House View — implementation handoff

> Joined with the weather sky (PR #15) into one feature. Where it stands now: [LIVE-HOUSE.md](LIVE-HOUSE.md).

**Status:** Proposed; repository architecture reviewed, implementation not started. This document captures the design direction agreed in principle during the initial conversation and the work to be taken over by Claude Code. Do not interpret any proposed capability as already implemented or installed.

## Goal

Add an optional photorealistic, interactive, state-driven house view to Hearth, inspired by the animated smart-home dashboard in [this public Home Assistant community post](https://www.facebook.com/share/p/1KbF4hJQ8Q/). The reference depicts a realistic house at dusk, live telemetry anchored to physical features, illuminated lighting states, and weather effects. Build an original interface for this household, not a pixel-for-pixel copy of the reference.

Use Hearth's existing Home Assistant integration as the data and command layer. Keep Hearth's existing wall dashboard, family features, and floorplan available. The new view should feel like a visual digital twin: a rendering of the real house whose lighting, weather, device status, and eventually presence reflect actual Home Assistant entities.

## Recommended approach

Add a **Live House** visual mode to the existing map/house experience rather than introducing a competing Home Assistant dashboard, replacing the family board, or building an independent integration. Start with an exterior scene (Day/Night), then consider interior/cutaway or existing floorplan as a complementary mode. Preserve the original map as a fallback and make the new view opt-in.

Use locally served raster house renders (WebP/AVIF where practical) with registered image layers and lightweight CSS/canvas effects. A 3D engine and runtime AI generation are not initially required. Use real entity states to choose layers/animations and drive device controls. The default runtime must not rely on an AI service, internet access, a third-party image CDN, or a cloud account. Only use imagery supplied by the owner, licensed, or original; never commit real home imagery or floorplans to this public repo without explicit permission.

## Existing architecture confirmed in the repository

- Hearth is a Bun + TypeScript + React + Vite + SQLite self-hosted app deployed through Docker Compose. The 1920×1080 wall is `/panel`; the family portal is `/` and its map is `/map`.
- [README.md](../README.md) documents the existing wall deployment, Home Assistant settings (`BURROW_HASS_URL`, `BURROW_HASS_TOKEN`), weather, server health, local credentials, and planned BLE/Bermuda room presence.
- [server/ha.ts](../server/ha.ts) owns the shared Home Assistant client. It subscribes to `state_changed` over the HA WebSocket API, caches state, provides a poll fallback and freshness/sync status, and exposes validated commands. Reuse it instead of connecting each browser directly to HA or duplicating credentials.
- [server/modules/map/index.ts](../server/modules/map/index.ts) implements the map state, entity mapping/placement, existing device commands, permission restrictions, refresh and audited mutations. The authenticated portal has `/api/m/map/state`; the wall has `/api/panel/m/map/state`, with existing control endpoints. Inspect the current typed payload and available domains before extending. The current kinds include lights, switches, media, camera, door, motion, and temperature.
- [server/modules/map/weather.ts](../server/modules/map/weather.ts) supplies a weather reading and forecast from the existing client when configured with `BURROW_WEATHER_ENTITY`, including stale-data handling.
- [client/src/screens/Map.tsx](../client/src/screens/Map.tsx) implements the portal map and visible-screen state polling. [client/src/screens/Panel.tsx](../client/src/screens/Panel.tsx), the wall components under `client/src/wall/`, and [client/src/api.ts](../client/src/api.ts) are relevant to the UI and typed contracts. Inspect current wall-map code before choosing exact component boundaries.
- Existing room geometry, device pin mapping, holiday motion, and care/settings features should remain functional. Use existing configuration and semantic design tokens wherever possible.

Architecture:

```
 Home Assistant (LAN)
    | existing authenticated WebSocket / REST
 server/ha.ts (shared cache + validated commands)
    |
 Map module (authorized, sanitized, typed state and commands)
    |
  +----------------------+------------------------+
  | Existing map / panel | Optional Live House    |
  | Existing controls    | Scene + layers + pins  |
  +----------------------+------------------------+
```

## Desired behavior and scope

### MVP: Exterior view

- Full-width original house scene, appropriate to the house's actual architecture after owner supplies imagery.
- Day/dusk/night appearance driven by an appropriate configured entity (e.g. sun state) or an explicitly chosen fallback; do not simulate precise solar position without data.
- Window/exterior light overlays tied to named Home Assistant entities, including clear on/off/unknown states. A switch may drive a visual light where configured, not by guessing device names.
- Weather-driven rain, snow, cloud, or wind effects where reliable source attributes exist. Show the actual reported condition; do not manufacture wind speed, snowfall, or precipitation values. Unknown/stale weather should disable current-condition effects or plainly show unavailable.
- Touch-friendly entity hotspots that display real state and permit only existing authorized actions through the map APIs. Preserve any role/ownership checks, LAN fences, audit behavior, and confirmation requirements.
- Basic contextual status: actual temperature/weather, house state, and configured service health, if data is already available. Hide unconfigured panels (no invented solar, power, battery, HVAC, or security data).
- One obvious way to return to the existing floorplan or main family board.
- Responsive or separate simplified mobile presentation for the authenticated portal; retain the kiosk's exact fixed/no-scroll stage.
- Demo fixtures with a generic fictional house and clearly labeled simulated values for testing; no persistence of fake entity states.

### Later phases (optional, not required for MVP)

- Interior/cutaway visualization and room-level lighting; retain the existing functional floorplan. Add a selector only if the household wants it.
- Garage door, door/window state, cameras, climate, media and other actual entities; garage/lock/security actuation requires appropriate permissions and safety UX, and should be read-only until deliberately implemented and approved. Do not assume a garage controller or camera is installed.
- Room-presence tags for household members/pets from BLE proxies and Bermuda or another configured source. Show unavailable rather than guess presence; do not expose private locations on broadly accessible routes.
- Power/energy flow graphics only if real compatible metering exists; no unverified usage, cost, generation, storage, or tariff estimates.
- Optional server health and network status (existing health check mechanism or a narrow local integration), with no exposure of raw internal URLs, credentials, or private network topology.
- Optional scene switching and richer effects, after Pi performance is verified.

## Required implementation sequence

1. Read `AGENTS.md` and inspect current main/branch changes, current map API, wall geometry, settings, local static assets, and demo provider paths. Do not overwrite unrelated work (there may be concurrent holiday changes).
2. Ask Matt for a few exterior photos and, optionally, a floor plan/sketch. Establish preferred camera angle, day/night look, device locations, and whether the enhanced map belongs on the wall, portal, or both. Use a generic placeholder house if the owner has not provided images. Never source the private house by guessing its address. Treat the screenshot as functional inspiration.
3. **Mockup first:** follow the repository's `AGENTS.md` mockup-first requirement. Create a standalone HTML mockup in `var/mockup-draft.html` (or another confirmed local ignored path) using `design/tokens.css`; show the 1920×1080 wall and mobile/desktop portal layouts if planned. Include live-looking but explicitly simulated, off, disconnected/stale, and unconfigured states. Give Matt a rendered preview for explicit approval. STOP before React wiring until approved.
4. After design approval, implement a small composable visual component and local scene manifest; use stable normalized coordinates for overlays and semantic IDs/keys rather than committing private entity IDs. Keep private imagery, mapping, and configuration outside the tracked repo. Document how to mount/serve approved local assets from the existing container, considering access control, persistence, and asset paths. Generic example assets may be tracked.
5. Integrate with existing map state and commands. Begin using existing payload fields and polling cadence; if missing fields are actually needed, add the narrowest typed map API extension atop the shared HA client. Prefer read-only MVP when a safe supported control path doesn't exist. Never expose all HA states or arbitrary service calls to the wall/browser.
6. Provide an opt-in feature/configuration switch (exact naming by implementer consistent with project settings). Missing configuration or unavailable assets must leave the existing map fully usable. Document configuration, install/deploy instructions, demo and fallback behavior.
7. Test on the available development system and verify the 27-inch touchscreen's actual Raspberry Pi kiosk before claiming performance or deployment complete. Review on mobile if portal support is included.

### Proposed scene data model (design sketch, not a required API)

A local scene manifest could reference base images, day/night layers, and positioned overlays with logical entity aliases, normalized coordinates and conditional states. Keep UI visuals decoupled from the physical device mapping; use a locally configured alias-to-entity map or the existing map mapping where appropriate. Weather and presence are optional state sources; each supports unavailable/stale state. Reuse existing authenticated/fenced routes when available. Avoid database schema changes unless they solve a concrete need; if durable state is added, follow the migration/export/restore contract.

## Privacy, security, reliability and performance

- This is a **public repository**. Do not commit private family names, screenshots with real data, photographs of the actual home, floorplans, presence mappings, secret tokens/passwords, real entity IDs or internal IP addresses. Keep them in gitignored/persistent local config and asset storage. Ensure any new asset serving follows the existing wall/portal security model.
- Home Assistant tokens remain server-side in existing env configuration. Do not introduce direct client-to-HA access, arbitrary proxy endpoints, or public device controls.
- Preserve portal scopes, admin checks, wall subnet fences, reverse-proxy protections and auditing; ensure new state payloads do not leak restricted devices or presence. Explicit confirmations for consequential future device actions.
- Distinguish authoritative HA state, disconnected/stale state and pending commands. Do not optimistically display a physical effect as confirmed unless the existing interaction contract handles the pending/failed state.
- No external cloud dependency. Use static images and efficient effects; avoid persistent unnecessary redraws, use minutes/seconds cadence appropriate to each source, pause offscreen effects, limit particles, and honor `prefers-reduced-motion`. Test kiosk CPU/GPU and memory use before introducing WebGL.
- Follow design tokens, touch-target dimensions (at least 64×64 px), wall body text at least 20 px, exact 1920×1080 no-scroll contract, and non-SVG interactive targets from AGENTS.md.

## Acceptance criteria

- [ ] Owner approves standalone mockup before production UI wiring.
- [ ] Live House can be enabled without changing the existing default experience; disabling/missing assets restores normal map behavior.
- [ ] Local real states change the correct scene overlays; demo and offline are unmistakable, and stale states never appear as verified live readings.
- [ ] Lighting and weather effects work smoothly, including reduced-motion and disconnected cases. Unsupported/unconfigured devices are omitted.
- [ ] Authorized controls use existing validation and audit paths; prohibited/unknown/hidden controls cannot reach HA.
- [ ] No secrets/private home assets in git; no new cloud or browser HA-token dependency.
- [ ] Wall is 1920×1080, no overflow, and accessible by touch. Desktop/mobile use a suitably readable layout where supported.
- [ ] Existing floorplan, holiday visuals, family board, map controls, and unrelated features are unchanged.
- [ ] Add focused tests covering scene-state selection, missing assets/config, stale data, conditional animations and any new authorization/API behavior.
- [ ] Run and record actual results for repository verification gates: `bun run verify-custom`, `bunx tsc --noEmit`, `bun run build`, `bun test`. Where durable data is touched, run the prescribed seed/export/restore/roundtrip drill against a safe test database, never the running household database. Follow AGENTS.md's full verification requirements.
- [ ] Update README/docs with feature switch, local asset/config instructions, optional entity setup, and limitations.
- [ ] Check on the actual Pi kiosk and confirm acceptable performance before deployment.

## Handoff state

Only this architecture review and design brief have been produced so far. No mockup, React implementation, Home Assistant configuration changes, real entity inventory, images, deployment, or tests have been completed. No claim is made that the household's running Home Assistant has any particular entity installed. Start with the mockup, request the owner's inputs and approval, then implement in this branch. Keep the PR draft until the intended feature is implemented and verified.
