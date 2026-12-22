# Cielo weather integration for Hearth

> Joined with the photo-style house (PR #14) into one feature. Where it stands now: [LIVE-HOUSE.md](LIVE-HOUSE.md).

Status: **planning handoff / draft PR**. As of 2026-12-22, the investigation is complete enough to begin design and implementation; no Cielo code has been imported, no runtime behavior has changed, and no tests or hardware benchmarks have been run. Continue on this branch rather than treating the feature as finished.

## Objective

Add an optional, local-first, animated weather experience to the Hearth 1920×1080 kitchen wall dashboard (`/panel`). Home Assistant remains the authoritative weather source. Keep Hearth's existing cards, schedules, holiday looks, weather indicator, and controls usable. Matt's desired target is a Raspberry Pi 5 (8 GB) running Chromium in kiosk mode, with Hearth hosted separately in Docker Compose. No new always-running container or cloud dependency is needed.

Reference project: [Cielo Weather Card](https://github.com/fabioscarparo/cielo-weather-card) ([live demo](https://fabioscarparo.github.io/cielo-weather-card/demo/), [community thread](https://community.home-assistant.io/t/a-living-animated-weather-card-for-home-assistant-cielo/1039968)). It is an open-source Home Assistant dashboard card that renders weather-driven WebGL skies, including clouds, day/night, celestial positions, rain, snow, fog and lightning, along with interactive hourly/daily forecasts and a kiosk layout. The upstream card has several renderer quality presets and static fallbacks. The README advertises MIT licensing; verify the exact pinned upstream revision's LICENSE and all bundled third-party notices before reuse.

The intended Hearth work is a **native integration**, not a copy of Cielo's standalone demo or a second Home Assistant dashboard embedded by iframe. Reuse licensed renderer modules with attribution if practicable; design the React interface in Hearth's own visual language. The public demo uses simulated weather and is not a source of live household data.

## User-facing scope

All three options should be separately configurable and default to off (existing deployments behave exactly as before until opted in).

1. **Weather detail view:** make the existing header weather indicator a clear touch target when this feature is enabled. Open a full-stage weather view with current condition and temperature, location label, local clock/date, optional metrics when actually provided, and an interactive hourly temperature/condition strip plus daily high/low forecast. Scrubbing or tapping a future time should update the scene and clearly label it as a forecast, with a prominent Now/reset and Home/back action.
2. **Home board weather background:** subtle ambient sky layer behind cards, synchronized with live local conditions and day/night. Keep text legible, cards/touch targets unobscured, the fixed layout stable, and existing holiday decorations/trim working. This must not intercept pointer events or create competing canvases/animation loops.
3. **Idle weather screensaver:** optional alternative to the existing Daily Burrow newspaper. Reuse the wall's existing idle activation/exit/hold machinery. Show a quiet clock, weather and forecast when enabled, return to home on touch, and keep existing timer/Zone Mode, voice, modal and night-hour policies. If disabled or unusable, retain the original idle screen. Preserve the existing screensaver as the default.

A PIN-protected Weather settings section should expose the three toggles, appropriate graphics quality and an animations/reduced-motion option. Exactly how those settings look and how the Home/Now controls are positioned must be approved in a mockup first. Optional later extensions (e.g., sensors, alerts, radar) should not block the initial feature.

## Architecture

```mermaid
flowchart LR
  HA[Home Assistant weather entity] -->|LAN, server-side authenticated state and forecast reads| S[Hearth Bun server]
  S --> C[Normalized, bounded in-memory weather cache]
  C -->|Existing wall panel payload| W[React wall on Pi / Chromium]
  W --> D[Weather detail]
  W --> B[Ambient background]
  W --> I[Idle weather view]
```

One authoritative data pipeline, one shared renderer/adapter, and three presentation modes. Keep Home Assistant credentials exclusively in the server's existing environment/config. Do not put a long-lived access token in a browser bundle or localStorage; do not require browser access to the Home Assistant origin, broaden the wall's network perimeter, or load weather assets or data from the public demo/CDN. Use same-origin Hearth APIs. The weather view is read-only with respect to HA.

### Current repository investigation (main)

These are existing code and constraints, not changes introduced by this PR:

| File | Role |
| --- | --- |
| [`server/ha.ts`](../server/ha.ts) | `HomeAssistantClient.weatherForecasts`, weather entity/condition validation, bounded HA response parser. Currently narrowly constrained to the daily forecast read. |
| [`server/modules/map/weather.ts`](../server/modules/map/weather.ts) | Uses `BURROW_WEATHER_ENTITY` (e.g. `weather.forecast_home`); current condition, temperature/unit/observed timestamp and stale flag; nonblocking daily cache refreshed every 30 minutes, failed reads retried after 5 minutes, data expires after 2 hours; sends up to 10 days. No durable weather table. |
| [`server/modules/map/index.ts`](../server/modules/map/index.ts) | Map panel block attaches `weather.panelWeather` to existing panel payload. |
| [`client/src/api.ts`](../client/src/api.ts) | `MapWeather`, `MapWeatherDay`, `MapPanelBlock`, `WallSettings` types and panel API. |
| [`client/src/wall/weather/sky.ts`](../client/src/wall/weather/sky.ts) | Existing 15-condition map and independent client freshness checks; stale reading can be labeled before it disappears at 24 hours. |
| [`client/src/wall/weather/HeaderWeather.tsx`](../client/src/wall/weather/HeaderWeather.tsx), [`DayForecast.tsx`](../client/src/wall/weather/DayForecast.tsx) | Existing compact weather display and week/month/front-page daily display. Preserve them. |
| [`client/src/wall/home/WallHeader.tsx`](../client/src/wall/home/WallHeader.tsx), [`HomeBoard.tsx`](../client/src/wall/home/HomeBoard.tsx), [`places.ts`](../client/src/wall/home/places.ts) | Header composition and conditional weather place. The 340×104 weather slot can be yielded to timers, so respect existing visibility rules; do not introduce layout drift. |
| [`client/src/wall/WallPage.tsx`](../client/src/wall/WallPage.tsx), [`views/WallViewHost.tsx`](../client/src/wall/views/WallViewHost.tsx), [`contract.ts`](../client/src/wall/contract.ts) | Active wall shell, view lifecycle, existing idle logic, holiday layers, settings gear and front-page idle overlay. Inspect these rather than building a parallel kiosk. `client/src/screens/Panel.tsx` delegates to the wall shell. |
| [`client/src/wall/front/FrontPage.tsx`](../client/src/wall/front/FrontPage.tsx) | Existing idle newspaper; preserve as default. |
| [`server/modules/map/settings.ts`](../server/modules/map/settings.ts), [`client/src/wall/settings/WallSettings.tsx`](../client/src/wall/settings/WallSettings.tsx) | Existing PIN-protected settings API, typed validated keys, audit and map settings export/restore. Extend rather than invent a new persistence/auth mechanism. |

## Implementation plan for Claude Code

### Phase 0 — Read and design (approval gate)

- Read [AGENTS.md](../AGENTS.md) / CLAUDE.md and relevant source/tests on the checked-out branch; recheck file names and current main if the repo evolves.
- Inspect Cielo's `src/`, demo adapter, build and LICENSE at a selected release/tag or full commit. Identify separable sky rendering, condition mapping, astronomy, lifecycle, and any bundled vendor engine. Avoid relying on undocumented private Home Assistant frontend internals.
- Follow the repository's mandatory mockup-first workflow: make a standalone HTML mockup using `design/tokens.css` (full-data, missing-data, stale-data, day and night; 1920×1080 layout, plus a scaled view). Show proposed detail, background and idle states. Ask Matt to approve visuals before wiring React. This PR contains the plan, not an approved mockup.
- Make a small renderer proof of concept with synthetic fixtures to prove that the reusable portion can render independently of Lovelace, without an HA token, remote imports or demo network calls. Record the upstream version/commit and the license review.

### Phase 1 — Extend weather data conservatively

- Preserve existing `weatherForecasts(entityId, signal?)` daily behavior and all current calendar/header consumers. Add a separately typed hourly forecast path or a tightly bounded daily/hourly enum with backward-compatible call sites. Verify actual HA `weather.get_forecasts` response shape and entity feature support. Never allow arbitrary service names, entity IDs, forecast types, or user-controlled forwarding/proxy URLs through the panel API.
- Normalize hourly forecasts into timestamp, condition, temperature with HA units, and available optional metrics (wind speed/direction, precipitation/probability, humidity, pressure, feels-like if supported). Keep high/low daily fields. Proposed bounded horizon: 24–36 hours, limited by HA provider capability, with validation, chronological sort, deduplication, null-safe unknown fields and an explicit per-series fetch timestamp.
- Cache hourly independently of daily: at most one in-flight request per cache/entity/forecast type, no blocking panel reads, reuse the established refresh/retry/expiry semantics; failures in hourly must not erase valid daily data or current conditions. Disable new reads unless an animated weather mode actually needs them.
- Obtain local time zone and (if astronomical rendering needs them) configured home coordinates through a narrowly scoped, server-side mechanism. Evaluate whether precise coordinates need to reach a login-free LAN panel at all: prefer derived solar/lunar inputs or appropriately rounded coordinates through documented opt-in settings. No actual household street address, coordinates, credentials, family details or screenshots of personal data in this public repo. Do not guess location or query external geolocation.
- Design an additive optional TypeScript contract in `MapWeather` and match server/client shapes. Keep legacy data usable. Preserve unavailable, stale and future-timestamp rejection; do not silently turn missing forecasts or metrics into fabricated live values. Demo mode may use clearly demo-tagged fixtures, in memory only. No weather DB migration should be needed.

### Phase 2 — Renderer and three modes

- Vendor only necessary renderer modules from a pinned upstream revision, or build a small independent engine if the renderer cannot be separated cleanly. Document provenance, version, local changes, license/notice and upgrade procedure. Keep any actual third-party assets/engine notices intact. Avoid introducing network dependencies at runtime.
- Use a narrow input adapter (time, validated condition, optional weather variables, astronomy inputs, quality, animation setting); separate renderer from UI. One component/service abstraction, deterministic cleanup: cancel RAF/timers, dispose GL resources, release listeners and workers on unmount. Handle resize, WebGL context loss, background tab, offscreen and reduced-motion. Use a static fallback if unavailable. Prefer a single active WebGL context across modes and lazy-load the engine only when enabled/visible.
- Build approved detail view using the existing view/door mechanism and actual panel data; keyboard and touch support, large targets, future selection and return-to-now controls; no duplicate forecast requests on every scrub.
- Add optional ambient sky behind the home cards in the existing layer stack (check `HolidaySky` / `HolidayOver`), with opaque/contrast-safe cards where needed. Maintain all hit testing, timers, health/pet/music widgets and the season features. No pointer interception.
- Integrate weather idle alternative into the existing FrontPage activation/return/hold lifecycle; tap-to-return must not accidentally trigger a home action. Respect existing night hours, voice and overlay rules.

### Phase 3 — Settings, docs, and deployment

- Extend the existing settings key allowlist/type/validation and menu; proposed names (adjust to repo conventions): `weather_detail`, `weather_background`, `weather_idle` (booleans), `weather_quality` (strict enum: auto/low/medium initially), `weather_animations` (boolean). Effective defaults off for new modes and auto/animation on when explicitly enabled. Use existing PIN lock, session expiration, audit, LAN restrictions, export/restore and reset-to-default semantics. No credentials returned in settings. Ensure effective non-sensitive settings reach the wall through the established panel contract.
- Update README and .env.example if new environment options are added; provide admin instructions, known hardware caveats, local-only data flow and a simple rollback (turn off modes / revert deployment while retaining volumes).
- Start with quality auto or low on the Pi. If needed cap pixel density and FPS (e.g. target 24–30 FPS maximum), suspend rendering when hidden and use a visually useful static fallback. Benchmark fullscreen 1920×1080, background and idle with real Chromium hardware acceleration on the target Pi before claiming performance. Record GPU utilization or frame timing, CPU/RAM, kiosk stability, power/thermal impact where measurable, and touch responsiveness with timers/holiday effects. Do not default to expensive cinema/epic tiers.

## Home Assistant installation (independent, optional)

The upstream card can also be installed directly in Home Assistant without changing Hearth:
1. HACS → Custom repositories → add `https://github.com/fabioscarparo/cielo-weather-card` as Dashboard.
2. Download the card, reload the frontend, and add it via the dashboard card editor or YAML:
```yaml
type: custom:cielo-weather-card
entity: weather.forecast_home
quality: auto
```
Replace the example entity with the actual configured weather entity. For a dedicated HA kiosk dashboard, check the upstream `layout: kiosk` documentation. This does not install it on the user's live HA instance automatically; confirm HACS and entity availability. The native Hearth integration should not require HACS to be installed.

## Acceptance criteria / verification

- [ ] Approved mockup of all three surfaces (and empty/degraded modes) before React implementation.
- [ ] Dedicated weather view correctly displays current and available hourly/daily forecasts with explicit future/Now states, including time zone and Fahrenheit/Celsius as furnished by HA.
- [ ] Background is optional, legible, nonintercepting and compatible with holiday effects; wall remains 1920×1080 with zero page scroll, 64×64 px interaction targets, readable wall body text ≥20 px and semantic design tokens.
- [ ] Idle option works with existing activity/hold logic and always permits immediate return; newspaper remains the default and fallback.
- [ ] New features are individually disabled by default; toggles are persisted through the existing PIN-locked/audited settings mechanism and survive restart/export/restore.
- [ ] Current weather/header/day forecast regressions absent; daily still works when hourly unsupported. No stale data masquerades as current; actual unavailable/weather unknown states and invalid timestamps degrade gracefully.
- [ ] Only bounded, validated server-side HA reads; no client HA token, third-party tracking, arbitrary proxy/service access, new container or widened LAN access. Existing demo and no-HA paths remain functional. Pin license/attribution, inspect all dependencies.
- [ ] No WebGL/animation leaks after opening/closing detail repeatedly or switching background/idle; static fallback, reduced motion and hidden-tab suspension validated.
- [ ] Add unit and component tests for forecast parsing, unsupported/empty hourly forecast, independent cache/expiry/failure behavior, timestamp/unit handling, settings validation/export/restore, selected forecast/time reset, renderer cleanup/fallback, idle/back behavior. Extend existing `test/ha-weather-forecast.test.ts`, `test/map-weather.test.ts`, `test/wall-weather.test.tsx`, `test/wall-settings.test.ts`, `test/wall-front-page.test.tsx`, and LAN guard coverage where applicable.
- [ ] Run and read the repository gates: `bun run verify-custom`, `bunx tsc --noEmit`, `bun run build`, `bun test`, and `bun run seed && bun run export && bun run restore-drill && bun run roundtrip` in isolated test data, not against a live production household database.
- [ ] Render and inspect the wall in Chromium at 1920×1080 (all modes, longest/fullest data, holiday and unavailable conditions), verify no overlaps or scrolling and benchmark on target Pi. Confirm no network calls beyond the existing local HA integration.
- [ ] Document completion state and actual test results in PR; do not merge/deploy until reviewed.

## Handoff / next action

Claude should check out this PR branch, read this file and AGENTS.md, and begin Phase 0. Present the mockup and renderer/source assessment for approval, then implement the phases on this branch with focused commits. Treat the proposed settings names, horizon and FPS cap as implementation guidance, not final user-approved UI decisions. No runtime files or live systems have been changed in the planning handoff.
