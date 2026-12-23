# NEON RUN — Elimination Cup Racer

Static, asset-free procedural 3D racing game. Three.js r180 is vendored locally; the game makes no runtime network requests or downloaded asset requests.

## Modes

- ELIMINATION_CUP is the default (CONFIG.MODE). Five racers compete across three heats. Each heat has five one-mile markers; the last racer to reach each marker is eliminated at markers 2–5. The final survivor wins the heat. Cup points are 5/4/3/2/1.
- ENDLESS remains available from the title screen and can also be selected by setting CONFIG.MODE to ENDLESS.

NPC names and per-heat grid positions are seeded. NPC names persist through a cup and are regenerated for a new cup.

## Run locally

Serve the repository over HTTP; do not open index.html using file://.

    python -m http.server 8000

Then open http://localhost:8000.

## Controls

Keyboard: Left/Right or A/D to steer; Down/S to brake. The car accelerates automatically.
Touch: left/right steering and brake. Buttons support simultaneous pointer input.
Gamepad: left stick/D-pad steers; B brakes.
Pause and mute are available in the HUD.

## Configuration

Edit src/config.js. It retains the original GAME, SCORING, CAR, ROAD, TRAFFIC, CAMERA, RENDER, EFFECTS, ENVIRONMENTS and COLORS keys, and adds TIME, YOYO, NPC and DIFFICULTY.

src/rules/ruleset.js contains the data-driven elimination and cup-scoring rules. Bump & Jump level progression and opponent tuning are centralized under CONFIG.BUMP_JUMP in src/config.js. src/race/RaceSim.js contains the DOM-free simulation. src/bonus/TimeBank.js is the single time-change ledger. src/ai/ contains NPC pacing and lateral planning. ?dev=1 or the backtick key opens the calibration overlay.

The requested EASY preset was specified as D=4 in one place but also constrained by a hard D>=5 invariant. The implementation uses D=5 for EASY so the startup assertion remains valid.

## Tests

Run the headless rule and determinism checks with:

    npm test

The GitHub Actions workflow also checks JavaScript syntax and local module imports. These checks do not replace browser, visual, or mobile-device testing.

## Rendering and assets

Road, scenery, pickups, vehicles and UI effects are generated procedurally. Three.js r180 is included under vendor/. Audio is synthesized with Web Audio after the start gesture. No external fonts, models, textures, images or audio are loaded.

## Performance

The game uses a fixed-step simulation, pooled effects, instanced scenery and traffic, shared NPC vehicle geometry/materials, adaptive render resolution and a non-rendering loss fast-forward. Target-phone profiling remains necessary; 60 FPS is not guaranteed.


## Installable app and desktop releases

- **PWA:** open the GitHub Pages game over HTTPS and install/add it to the home screen. The app uses standalone/fullscreen display modes and caches same-origin game files for repeat/offline launches.
- **Windows desktop:** download the `.exe` installer from the GitHub Releases page.
- **macOS desktop:** download the `.dmg` from GitHub Releases. The release build is separate Intel and Apple Silicon installers.
- Desktop builds package the game locally and launch in full-screen mode. Press **F11** (or **Esc**) to toggle desktop full-screen.
- Installers are currently unsigned. Windows SmartScreen and macOS Gatekeeper may show first-run warnings; users must install only releases from this repository. Code signing/notarization can be configured later if signing credentials are obtained.
- Tag a version as `v1.1.0` (or use the Desktop release workflow manually) to build and publish installers.

The PWA and desktop packages share the same game source. Offline PWA use is limited to resources already cached by a previous online visit.
