# Music Loop Implementation Notes

## Implementation

- The active music remains procedural Web Audio in `src/audio.js`; no audio files or third-party audio dependency were added.
- Existing `AudioEngine` public methods and the shared master/music buses remain in place.
- The new composition is the default. The former 128-bar composition remains in `scheduleLegacyMusicBar()` and can be selected for rollback by setting `musicUseLegacy = true` before `startMusic()`.
- Music continues to use the existing `playMusicNote`, `playMusicKick`, and `playMusicNoise` synthesis helpers. This keeps CPU and asset cost within the existing procedural approach.

## Musical specification

- Tempo: 160 BPM, constant.
- Meter: 4/4.
- Bar duration: 1.5 seconds.
- Key centre: E minor.
- Intro: 2 bars / 3 seconds, played once per `startMusic()`. It includes kick, bass, a short rising lead figure and a snare/noise pickup. The hook fragment is audible during intro bar 2.
- Loop: 32 bars / 48 seconds. The scheduler advances on exact AudioContext bar times and wraps from bar 32 to bar 1 without adding a rest.
- Loop structure:
  - Bars 1–8, A: Em – C – G – B7; main hook.
  - Bars 9–16, A′: same harmonic cycle, altered bass rhythm and counter-arpeggio.
  - Bars 17–24, B: C – D – Em – B7; lifted secondary lead phrase, same continuous drums.
  - Bars 25–32, turnaround: Em – C – G – B7; hook returns, final bar adds a snare/noise run. B7 resolves to Em at loop restart.
- Layers in the procedural mix: four-on-the-floor kick, snare on beats 2 and 4, eighth-note hats, sawtooth bass, square-wave midrange lead, triangle arpeggio and quiet sustained chord colour.
- Loudness: retained the existing music bus gain target of 0.34 and master gain target of 0.24. No new loudness normalization or compressor was introduced.

## Game integration and deviations

- Existing call sites were preserved. In the current code, `startMusic()` is invoked by Bump & Jump; Elimination Cup and Endless do not start background music. This change does not broaden music playback to other modes.
- The current audio engine has one music bus, not independently mixable stem buses. The requested lap/state stem escalation is therefore not implemented; the arrangement is shipped as one complete procedural mix.
- There is no separate music ducking system in the current audio pipeline. Existing engine and sound-effect routing and gains were left unchanged.
- Existing pause behavior calls `stopMusic()`; resume calls `startMusic()`. Consequently, resuming restarts the two-bar intro rather than seeking to the paused bar. This preserves the current public game/audio lifecycle and avoids introducing a new pause-state interface.
- The old composition is retained in source for rollback; no prior music implementation or asset was deleted.

## Verification limits

- Automated regression checks validate the tempo, loop length, intro scheduling, wrap logic, continuous kick scheduling, harmony and legacy fallback.
- Static/source checks cannot establish that the rendered seam is click-free or that the lead remains perceptually audible over engine/SFX on physical devices. Those require browser/device listening tests.
- Ten consecutive loop cycles and real-time audio mix testing remain manual verification items.
