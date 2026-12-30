# NEON RUN — Arcade Racing Game

Neon Run is a stylized, procedural 3D arcade racer inspired by the colorful, high-speed presentation of *Horizon Chase 2*. It runs in the browser using locally vendored Three.js r180 and supports desktop, mobile and packaged desktop-app builds.

The game combines procedurally generated roads and environments with locally hosted music. Core game code, rendering libraries and visual content do not depend on third-party runtime asset downloads. Online global leaderboards use the project's Cloudflare Worker backend.

## Game modes

### Elimination Cup

The main championship mode. Five racers compete across three heats, with one environment assigned to each heat. The three environments are selected without repetition for a Cup. Each heat uses five one-mile markers; the last racer to reach markers 2–5 is eliminated. The final surviving racer wins the heat.

Cup points are awarded by finishing place: 5, 4, 3, 2 and 1. Overall Cup standings use points, first-place finishes and last-heat placing as tie-breakers. Cup routes use deterministic procedural generation so a heat can be replayed against the same road sequence.

### Endless

A continuous, distance-based score-attack mode. The road and world are procedurally generated, with environments rotating as the run progresses. It is not built around conventional fixed tracks, laps or selectable route forks.

### Bump & Jump

A separate endless score-attack mode built around vehicle impacts, jumping, opponent destruction and road hazards. It has its own opponent pool, collision and destruction systems, jump controller, camera behavior, debris and difficulty progression. It is intentionally isolated from the ordinary traffic and road systems used by Cup and Endless.

## Environments and procedural world

The five environments are:

- Coast
- Desert
- Forest
- City
- Snow

Environment scenery, terrain and road composition are generated procedurally. The world-generation systems include deterministic seeds, geographic regions and transitions, road-relative terrain, environmental composition and physical geographic landmarks.

Cup and Endless use a deterministic forward-generated road spine driven by the existing RoadPatternEngine. Road patterns include straights, sweepers, turns, S-bends, chicanes, tightening and opening curves, elevation changes, rolling hills and combined experiences. Environment schedules and road experiences shape the journey while retaining continuous forward racing.

Bump & Jump retains its own road implementation and is not routed through the Cup/Endless road-pattern system.

## Vehicles, traffic and opponents

The player vehicle catalog contains five selectable designs:

- Main
- IROC
- F40
- GT
- Bronco II

Each vehicle has selectable paint schemes. The selected vehicle and paint are saved locally and shared across game modes. Player vehicle differences are visual and geometry-aware; the catalog also supplies vehicle models for eligible NPC racers.

Ordinary traffic includes cars, SUVs, pickups, wagons, box trucks and semis. Traffic and Cup opponents use dedicated movement, pacing, lane-planning and collision-avoidance systems. Bump & Jump uses a separate enemy field.

## Controls

- **Keyboard:** Left/Right or A/D to steer; Down/S to brake. The car accelerates automatically. Space activates the jump in Bump & Jump.
- **Touch:** on-screen steering and mode-specific controls; simultaneous pointer input is supported.
- **Gamepad:** left stick or D-pad to steer; B brakes. Gamepad input is handled through the browser Gamepad API.
- Pause and mute controls are available through the game interface.

## Audio and visual assets

The game is not asset-free. It uses a hybrid approach:

- Procedurally constructed 3D vehicles, road geometry, terrain, environment scenery and effects.
- Locally hosted MP3 audio under `assets/audio/`: one menu track and eight race tracks.
- Web Audio for synthesized engine sound and audio mixing/transitions.

Race music is randomly selected when a run starts and prepared before playback. Cup prepares its selected track during the countdown; Endless and Bump & Jump display a preparation status while the selected track is downloaded and decoded. Bump & Jump's heavier mode-specific gameplay modules are also loaded on demand for that run.
- Locally vendored Three.js r180 under `vendor/`.

There are currently no imported third-party 3D model, texture-pack or image libraries in the runtime asset set. The game's visual identity is built primarily through procedural geometry, materials, lighting, scenery composition and effects. No external font, model, texture or image downloads are required to play.

## Player experience and records

The title flow includes mode selection, environment selection where applicable, vehicle selection and a rotatable vehicle showcase. Gameplay includes mode-specific guidance, countdowns, pause and results screens.

Personal bests are stored locally. Global high-score boards support Elimination Cup, Endless and Bump & Jump. Online leaderboard functionality is provided by the project's Cloudflare Worker and D1 database; the game can report unavailable/offline status and use cached scores where available.

## Performance and architecture

The game uses:

- A fixed-step simulation and bounded frame delta.
- Instanced scenery and traffic where appropriate.
- Shared vehicle geometry and materials.
- Pooled effects and reusable scratch objects.
- A rolling road-frame system and road-relative world sampling.
- Adaptive render resolution with automatic, high and low quality modes.
- Separate mode systems where gameplay rules and lifecycle differ.

The road/world architecture is organized around reusable modules, including `src/road/RoadPatternEngine.js`, `src/road/RoadPatternCatalog.js`, `src/road/RoadExperienceCatalog.js` and `src/world/RoadRouteSession.js`. Bump & Jump remains separated from the Cup/Endless route spine.

Bump & Jump's heavier mode-specific gameplay modules are loaded on demand when a Bump & Jump run is started. Cup and Endless therefore avoid requesting and initializing those systems during their startup path; the loaded Bump & Jump systems are retained for subsequent runs.

Performance depends on the device, browser and graphics hardware. Automated budget checks help prevent known regressions, but they do not guarantee a particular frame rate. Physical-device profiling remains the appropriate way to verify sustained mobile performance.

## Run locally

Serve the repository over HTTP; do not open `index.html` using `file://`.

    python -m http.server 8000

Then open:

    http://localhost:8000

## Configuration and development

Core gameplay configuration is in `src/config.js`. Cup rules and scoring are data-driven in `src/rules/ruleset.js`. Bump & Jump difficulty and mode tuning are centralized under `CONFIG.BUMP_JUMP` in `src/config.js`.

Other major systems are organized under:

- `src/road/` — procedural road patterns and driving-experience profiles.
- `src/world/` — route sessions, deterministic world generation, geographic regions, landmarks, terrain and road-frame sampling.
- `src/vehicles/` — player vehicle catalog, vehicle models and bounds.
- `src/bump-jump/` — Bump & Jump gameplay systems.
- `src/race/`, `src/ai/` and `src/scoring/` — race simulation, opponent behavior and scoring/records.
- `src/high-scores/` — leaderboard integration.

## Tests

Run the automated regression suite:

    npm test

Run the real-browser smoke test (requires the development dependencies and Playwright Chromium):

    npm run test:browser

Run the procedural world checks:

    npm run test:world

The GitHub Actions workflows check JavaScript syntax, local module imports, automated regression tests and browser gameplay flows. Automated checks do not replace visual review or physical-device testing.

## Installable app and desktop releases

- **PWA:** open the GitHub Pages game over HTTPS and install/add it to the home screen. The app uses standalone/fullscreen display modes and a service worker to cache same-origin game files for repeat/offline launches. The service worker revalidates HTML and JavaScript on each request, reusing unchanged browser-cache bodies when the host provides validators, while keeping Cache API copies for offline fallback.
- **Windows desktop:** download the `.exe` installer from the GitHub Releases page.
- **macOS desktop:** download the `.dmg` from GitHub Releases. Release builds target Intel and Apple Silicon.
- Desktop builds package the game locally and launch in full-screen mode. Press **F11** (or **Esc**) to toggle desktop full-screen.
- Installers are currently unsigned. Windows SmartScreen and macOS Gatekeeper may show first-run warnings. Install only releases published by this repository.
- Desktop installers can be built with the Electron Builder scripts in `package.json`.

The PWA and desktop packages share the same game source. Offline PWA use is limited to resources already cached by a previous online visit.
