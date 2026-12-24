#!/usr/bin/env python3
"""Render Arcaderacer's original, sample-free race theme.\n\nThe script is deterministic and is also run in GitHub Actions to build the game assets.

All musical material and synthesis are original. No external recordings,
SoundFonts, sample packs, or generative-service outputs are used.
"""
from pathlib import Path
import math
import subprocess
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt

SR = 44100
BPM = 156.0
BEAT = 60.0 / BPM
BAR = BEAT * 4
LOOP_BARS = 32
INTRO_BARS = 2
OUT = Path("assets/audio")
OUT.mkdir(parents=True, exist_ok=True)
RNG = np.random.default_rng(20261223)
TOTAL = int(round((LOOP_BARS + INTRO_BARS) * BAR * SR))
LEFT = np.zeros(TOTAL, dtype=np.float64)
RIGHT = np.zeros(TOTAL, dtype=np.float64)

def add(signal, seconds, pan=0.0, gain=1.0):
    start = int(round(seconds * SR))
    if start >= TOTAL:
        return
    if start < 0:
        signal, start = signal[-start:], 0
    count = min(len(signal), TOTAL - start)
    if count <= 0:
        return
    sample = signal[:count] * gain
    LEFT[start:start+count] += sample * math.sqrt((1-pan) * 0.5)
    RIGHT[start:start+count] += sample * math.sqrt((1+pan) * 0.5)

def envelope(count, attack=0.003, decay=0.2, sustain=0.0):
    t = np.arange(count) / SR
    a = np.minimum(1.0, t / max(attack, 1e-5))
    d = np.exp(-np.maximum(0, t-attack) / max(decay, 1e-4))
    return a * d * (1-sustain) + sustain * a

def wave(freq, duration, kind="saw", phase=0.0):
    count = max(1, int(round(duration * SR)))
    t = np.arange(count) / SR
    angle = 2*np.pi*freq*t + phase
    if kind == "saw":
        y = sum(((-1)**(h+1))*np.sin(angle*h)/h for h in range(1, 17))
        return y * (2/np.pi)
    if kind == "square":
        y = sum(np.sin(angle*h)/h for h in range(1, 16, 2))
        return y * (4/np.pi)
    if kind == "tri":
        y = sum(((-1)**((h-1)//2))*np.sin(angle*h)/(h*h) for h in range(1, 16, 2))
        return y * (8/(np.pi*np.pi))
    return np.sin(angle)

def hz(midi):
    return 440.0 * 2**((midi-69)/12)

def synth(midi, duration, kind="saw", attack=0.008, decay=0.22,
          sustain=0.2, cutoff=None, vibrato=0.0, detune=0.0):
    count = max(1, int(round(duration * SR)))
    t = np.arange(count) / SR
    frequency = hz(midi)
    if vibrato:
        angle = 2*np.pi*frequency*t + (vibrato*2*np.pi*frequency/5.2)*np.sin(2*np.pi*5.2*t)
        if kind == "saw":
            y = sum(((-1)**(h+1))*np.sin(angle*h)/h for h in range(1, 13)) * (2/np.pi)
        elif kind == "square":
            y = sum(np.sin(angle*h)/h for h in range(1, 12, 2)) * (4/np.pi)
        else:
            y = np.sin(angle)
    elif detune:
        y = 0.5*wave(frequency, duration, kind) + 0.5*wave(frequency*2**(detune/1200), duration, kind, 0.15)
    else:
        y = wave(frequency, duration, kind)
    y *= envelope(count, attack, decay, sustain)
    if cutoff:
        y = sosfilt(butter(3, cutoff, fs=SR, output="sos"), y)
    return y

def kick():
    duration = 0.23
    count = int(duration * SR)
    t = np.arange(count) / SR
    frequency = 48 + 105*np.exp(-t/0.026)
    phase = 2*np.pi*np.cumsum(frequency)/SR
    y = np.sin(phase)*np.exp(-t/0.075)
    n = int(0.012*SR)
    click = RNG.normal(0, 1, n)*np.exp(-np.arange(n)/(0.002*SR))
    y[:n] += 0.12*click
    return y

def snare():
    duration = 0.19
    count = int(duration*SR)
    t = np.arange(count)/SR
    noise = sosfilt(butter(2, [900, 9000], btype="bandpass", fs=SR, output="sos"), RNG.normal(0, 1, count))
    tone = np.sin(2*np.pi*(185-45*t)*t)
    return (noise*0.72 + tone*0.3)*np.exp(-t/0.065)

def hat(duration=0.055, open_hat=False):
    count = int(duration*SR)
    t = np.arange(count)/SR
    noise = sosfilt(butter(2, 6500, btype="highpass", fs=SR, output="sos"), RNG.normal(0, 1, count))
    return noise*np.exp(-t/(0.11 if open_hat else 0.018))

CHORDS = [[52,55,59,62], [48,52,55,59], [55,59,62,66], [50,54,57,62]]
ROOTS = [40,36,43,38]
HOOKS = [
    [(0,76,.42),(.75,79,.24),(1.5,83,.42),(2.5,86,.24),(3,83,.42),(3.5,79,.24)],
    [(0,74,.30),(.5,76,.30),(1.5,79,.42),(2.5,83,.30),(3,81,.30),(3.5,79,.34)],
    [(0,76,.30),(.5,79,.30),(1,83,.30),(2,86,.42),(3,88,.22),(3.5,86,.30)],
    [(0,83,.32),(.5,81,.28),(1.5,79,.34),(2,76,.32),(3,74,.28),(3.5,71,.30)],
]

# Two-bar filtered intro, then the full 32-bar repeating arrangement.
for intro_bar in range(INTRO_BARS):
    t0 = intro_bar*BAR
    for index, midi in enumerate(CHORDS[0]):
        add(synth(midi, BAR*1.02, "tri", .12, .8, .65, 850, detune=7),
            t0, -0.35 if index%2 == 0 else 0.35, 0.07)
    if intro_bar == 1:
        count = int(BAR*SR)
        noise = sosfilt(butter(2, [500,8000], btype="bandpass", fs=SR, output="sos"), RNG.normal(0,1,count))
        add(noise*np.linspace(0,.075,count)**1.4, t0, 0, .28)

loop_offset = INTRO_BARS*BAR
for bar_index in range(LOOP_BARS):
    t0 = loop_offset + bar_index*BAR
    section = bar_index//8
    chord_index = (bar_index//4)%4
    chord = CHORDS[chord_index]
    root = ROOTS[chord_index]

    for quarter in range(4):
        add(kick(), t0+quarter*BEAT, 0, .82 if section < 3 else .90)
    for quarter in (1,3):
        add(snare(), t0+quarter*BEAT, .02, .25 if section == 0 else .34)
    for eighth in range(8):
        if section == 0 and eighth%2 == 0:
            continue
        add(hat(), t0+eighth*BEAT/2, -.18 if eighth%2 else .18,
            .055 if section < 2 else .075)
    for quarter in (.5,2.5):
        add(hat(.12, True), t0+quarter*BEAT, .22, .035 if section < 2 else .055)

    bass_steps = [0,None,7,12,0,None,10,7]
    for eighth, interval in enumerate(bass_steps):
        if interval is None:
            continue
        add(synth(root+interval, BEAT*.43, "square", .004, .13, .12, 620),
            t0+eighth*BEAT/2, -.04, .19 if section < 2 else .22)
    for quarter in (0,2):
        add(synth(root-12, BEAT*.78, "sine", .008, .32, .32, 130),
            t0+quarter*BEAT, 0, .18)

    if section >= 1:
        arp = [12,19,24,19,14,19,24,19]
        for eighth, interval in enumerate(arp):
            if (eighth+bar_index)%4 == 0:
                continue
            midi = chord[eighth%4]+interval
            add(synth(midi, BEAT*.19, "tri", .003, .09, .08, 4800, vibrato=.001),
                t0+eighth*BEAT/2, -.45 if eighth%2 == 0 else .45,
                .07 if section < 3 else .085)

    lead_active = section >= 1 and not (section == 1 and bar_index%8 < 2)
    if lead_active:
        phrase = HOOKS[(bar_index//2)%4]
        for beat_position, midi, length in phrase:
            if section == 2 and bar_index%4 == 0 and beat_position == 0:
                continue
            if section == 3 and midi >= 83:
                midi += 12
            add(synth(midi, BEAT*length, "saw", .006, .16, .18, 3600, vibrato=.003, detune=6),
                t0+beat_position*BEAT, .12, .085 if section < 3 else .092)

    pad_gain = [.055,.070,.078,.075][section]
    for index, midi in enumerate(chord):
        add(synth(midi, BAR*.92, "tri", .09, .8, .78,
                  1500 if section < 2 else 2200, detune=9),
            t0, -.52 if index%2 == 0 else .52, pad_gain*.45)

    if bar_index%8 == 7 and bar_index != LOOP_BARS-1:
        for hit in range(4):
            add(snare(), t0+3*BEAT+hit*BEAT/4, 0, .10+hit*.025)

# Subtle stereo delay and conservative bus saturation.
delay = int(.285*SR)
left_copy, right_copy = LEFT.copy(), RIGHT.copy()
LEFT[delay:] += left_copy[:-delay]*.105
RIGHT[delay:] += right_copy[:-delay]*.105
delay2 = int(.57*SR)
LEFT[delay2:] += right_copy[:-delay2]*.045
RIGHT[delay2:] += left_copy[:-delay2]*.045
mix = np.stack([LEFT, RIGHT], axis=1)
for channel in range(2):
    mix[:,channel] = sosfilt(butter(2, 28, btype="highpass", fs=SR, output="sos"), mix[:,channel])
mix = np.tanh(mix*1.25)
mix *= (10**(-1/20))/max(float(np.max(np.abs(mix))), 1e-9)

intro_samples = int(round(INTRO_BARS*BAR*SR))
loop_samples = int(round(LOOP_BARS*BAR*SR))
intro = mix[:intro_samples].copy()
loop = mix[intro_samples:intro_samples+loop_samples].copy()
guard = int(.004*SR)
loop[:guard] *= np.linspace(0,1,guard)[:,None]
loop[-guard:] *= np.linspace(1,0,guard)[:,None]

sf.write(OUT/"arcaderacer-race-theme-loop.ogg", loop, SR, format="OGG", subtype="VORBIS")
sf.write(OUT/"arcaderacer-race-theme-intro.ogg", intro, SR, format="OGG", subtype="VORBIS")
sf.write(OUT/"arcaderacer-race-theme-loop.wav", loop, SR, subtype="PCM_24")
sf.write(OUT/"arcaderacer-race-theme-preview.wav", np.concatenate([intro,loop]), SR, subtype="PCM_16")
sf.write(OUT/"arcaderacer-race-theme-preview.ogg", mix, SR, format="OGG", subtype="VORBIS")
print(f"Rendered {BPM:.0f} BPM; {LOOP_BARS} bars / {len(loop)/SR:.3f}s loop; {INTRO_BARS}-bar intro.")
