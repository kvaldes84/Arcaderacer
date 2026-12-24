# Original Race Soundtrack — Production Notes

## Current candidate

- Original composition and synthesis; no external recordings, commercial samples, SoundFonts, or generative-service output.
- Tempo: 156 BPM, 4/4.
- Arrangement: two-bar intro followed by a 32-bar loop (49.231 seconds).
- Tonal center: E minor; progression uses Em7, Cmaj7, Gmaj7, and D-add9 colors.
- Sound palette: synthesized four-on-the-floor drums, syncopated bass, stereo arpeggio, melodic lead, and sustained synth harmony.
- Audio: stereo, 44.1 kHz; game intro and loop are OGG/Vorbis. A combined OGG preview is generated for listening; the 24-bit WAV loop and full WAV preview are retained as downloadable CI artifacts, not committed into the game repository.
- Target peak: -1 dBFS before OGG encoding.

## Rights and provenance

The composition and synthesis code are original to this project. The renderer uses NumPy, SciPy, and SoundFile only as software dependencies; no third-party musical recordings or sample libraries are embedded in the output. Suno free-plan output and paid fal music generation are excluded from this release workflow.

## Integration constraints

- Keep the existing AudioEngine public methods and event hooks.
- Keep the current theme available for rollback until the new theme passes listening and in-game tests.
- Do not change game modes, UI, engine audio, SFX, or their mix routing.
- Preserve current music start/stop call sites unless separately approved.
- The two-bar intro should play once per music start; the 32-bar loop should repeat without restarting the intro.
- Pause/resume behavior must be tested against the existing behavior before changing it.

## Verification gates

1. Listen to the full preview and the loop on headphones and phone speakers.
2. Verify the OGG loop boundary, no audible click or silence, and no drift over ten repeats.
3. Check perceived loudness against engine audio and SFX in-game; do not infer balance from file peak alone.
4. Verify start, stop, pause, resume, mute, and repeated mode entry.
5. Run the full existing test suite and a production build.
6. Keep the feature on this branch until all checks pass; do not merge or deploy automatically.

## Current status

The first sample-free candidate is integrated on the feature branch and has a combined OGG preview for listening. It is not accepted as the final in-game master. Runtime listening, loop-boundary listening, in-game mix, and live-device checks remain open gates.
