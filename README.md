# NEON RUN — Endless Arcade Racer

Static, asset-free procedural 3D arcade racing game. Three.js r180 is vendored locally; the game makes no runtime network requests.

## Files
- index.html — application shell
- src/config.js — gameplay, scoring, rendering, and environment tuning
- src/main.js — entry point and fixed-step animation loop
- src/game.js — game state, timer, scoring, checkpoints, and lifecycle
- src/renderer.js — WebGL2 renderer, lights, resize, adaptive resolution
- src/input.js — keyboard, gamepad, and multi-touch pointer controls
- src/track.js — endless recycled road, environment themes, props, and gates
- src/vehicles.js — procedural vehicle geometry and animation
- src/traffic.js — pooled traffic and collisions
- src/physics.js — driving model
- src/camera.js — chase camera
- src/effects.js — pooled off-road dust
- src/audio.js — synthesized audio
- src/hud.js — HUD and screens
- src/style.css — responsive interface and touch controls
- vendor/three.module.js and vendor/three.core.js — pinned Three.js r180 runtime

## Run locally
Use any static HTTP server. For example, from the repository root:

    python -m http.server 8000

Then open http://localhost:8000. Do not open the HTML file directly with file://; ES modules require an HTTP origin.

## GitHub Pages deployment
1. Open repository Settings → Pages.
2. Select Deploy from a branch.
3. Choose main and /(root), then Save.
4. Wait for the Pages deployment and open the published URL.

No build step, CDN, backend, or GitHub Actions workflow is required.

## Controls
Keyboard: arrows or WASD. Up/W accelerates, Down/S brakes, Left/A and Right/D steer.
Touch: left/right steering and gas/brake pedals; simultaneous pointer inputs are supported.
Gamepad: left stick/D-pad steers, A accelerates, B brakes, triggers accelerate/brake.
Pause and mute are available in the HUD.

## Tune the game
Edit src/config.js. START_TIME, MARKER_INTERVAL, MARKER_BONUS, and GAME_UNITS_PER_MILE control the timer and checkpoint system. SCORING contains the single score formula configuration. CAR controls handling, ROAD controls track geometry, TRAFFIC controls traffic, CAMERA controls the chase camera, RENDER controls pixel ratio and adaptive scaling.

## Gameplay rules
There is no finish line, lap count, level selection, fuel, shop, upgrades, account, advertising, or multiplayer. The countdown reaching zero is the only game-over condition. Traffic impacts and off-road driving reduce speed but do not end a run. Every successfully crossed mile gate adds the configured time bonus.

## Assets and audio
All game geometry is generated in JavaScript. The sky gradient is generated with a runtime canvas. Audio is synthesized with Web Audio after the start gesture. There are no downloaded images, models, textures, fonts, or audio files.

## Performance notes
The project uses a fixed simulation step, clamped frame delta, recycled road segments, instanced scenery, pooled traffic and dust, no real-time shadow maps, capped device pixel ratio, and adaptive resolution. Performance still needs profiling on target phones; a 60 FPS guarantee is not claimed.
