"""Original soundtrack for the reel, synthesised from scratch. 120 BPM, one bar = 2 s.

python3 media/reel/music.py → media/reel/out/music.wav
"""
import pathlib
import wave

import numpy as np

SR = 48000
LENGTH = 34
rng = np.random.default_rng(7)
N = SR * LENGTH
dry = np.zeros((N + SR * 4, 2))
wet = np.zeros_like(dry)
duck = np.ones(len(dry))


def hz(note):
    return 440 * 2 ** ((note - 69) / 12)


def put(at, sound, gain=1.0, pan=0.0, send=0.2):
    i = int(at * SR)
    sound = sound[: len(dry) - i]
    pair = np.stack([sound * np.cos((pan + 1) * np.pi / 4), sound * np.sin((pan + 1) * np.pi / 4)], 1) * gain * 1.4
    dry[i : i + len(sound)] += pair
    wet[i : i + len(sound)] += pair * send


def span(seconds):
    return np.arange(int(seconds * SR)) / SR


def band(x, low, high):
    """Zero-phase band-pass with soft edges."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    gain = 1 / (1 + (f / high) ** 4)
    if low:
        gain *= 1 - 1 / (1 + (f / low) ** 4)
    return np.fft.irfft(np.fft.rfft(x) * gain, len(x))


def pad(notes, seconds, bright=1100):
    t = span(seconds + 0.9)
    out = np.zeros(len(t))
    for n in notes:
        for cents in (-7, 0, 6):
            f = hz(n) * 2 ** (cents / 1200)
            phase = rng.random()
            out += 2 * ((f * t + phase) % 1) - 1
    env = np.minimum(1, t / 0.35) * np.clip((seconds + 0.9 - t) / 0.9, 0, 1) ** 1.5
    return band(out, 90, bright) * env / (len(notes) * 3)


def pluck(note, decay=0.35, bright=3.0):
    t = span(decay * 5)
    f = hz(note)
    mod = bright * np.exp(-t / (decay * 0.35)) * np.sin(2 * np.pi * f * 2 * t)
    return np.sin(2 * np.pi * f * t + mod) * np.exp(-t / decay) * np.minimum(1, t / 0.003)


def bell(note, decay=1.1):
    t = span(decay * 4)
    f = hz(note)
    return sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / (decay * d)) for r, a, d in [(1, 1, 1), (2.01, 0.45, 0.6), (3.98, 0.22, 0.3), (6.8, 0.1, 0.15)]) * np.minimum(1, t / 0.002)


def kick():
    t = span(0.4)
    return np.sin(2 * np.pi * (47 * t + 3.9 * (1 - np.exp(-t / 0.028)))) * np.exp(-t / 0.13)


def bass(note, seconds):
    t = span(seconds)
    f = hz(note)
    x = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t) + 0.14 * np.sin(6 * np.pi * f * t)
    return np.tanh(x * 1.3) * np.minimum(1, t / 0.008) * np.clip((seconds - t) / 0.06, 0, 1)


def noise(seconds, low, high):
    x = band(rng.standard_normal(int(seconds * SR)), low, high)
    return x / np.abs(x).max()


def hat(open_=False):
    d = 0.11 if open_ else 0.03
    x = noise(0.3, 7000, 15000)
    return x * np.exp(-span(0.3) / d)


def clap():
    x = noise(0.35, 900, 5200)
    t = span(0.35)
    env = sum(np.where(t >= o, np.exp(-(t - o) / d), 0) for o, d in [(0, 0.008), (0.011, 0.008), (0.022, 0.09)])
    return x * env


def whoosh(seconds):
    t = span(seconds) / seconds
    low = noise(seconds, 200, 1400)
    high = noise(seconds, 1500, 8000)
    return (low * (1 - t) + high * t) * t**2.6 * np.clip((1 - t) / 0.03, 0, 1)


def boom():
    t = span(2.4)
    return np.sin(2 * np.pi * (38 * t + 5 * (1 - np.exp(-t / 0.07)))) * np.exp(-t / 0.55) + 0.22 * noise(2.4, 60, 2600) * np.exp(-t / 0.22)


def tick():
    return noise(0.05, 2200, 6500) * np.exp(-span(0.05) / 0.006)


# One chord per bar: root for the bass, then the voicing.
Bm, G, D, A, Em = (35, [59, 62, 66, 69]), (31, [59, 62, 67, 69]), (38, [57, 62, 66, 69]), (33, [57, 61, 64, 69]), (40, [59, 64, 67, 71])
bars = [Bm, G, Em, A, D, G, Bm, G, D, A, Bm, G, A, Em, A, D, D]

for i, (root, chord) in enumerate(bars):
    at = i * 2
    quiet = i < 4 or i in (13, 14)
    put(at, pad(chord, 2, [700, 900, 1000, 800][i] if i < 4 else 1000 if quiet else 1900), 0.5 if quiet else 0.42, send=0.5)
    if i >= 4 and i not in (13, 14):
        for step in (0, 0.75, 1, 1.5):
            put(at + step, bass(root + (12 if step == 0.75 else 0), 0.24 if step else 0.6), 0.3, send=0.02)
    if i in (13, 14):
        put(at, bass(root if root < 38 else root - 12, 1.9), 0.13, send=0.05)

# Arpeggio: sparse at first, steady sixteenths in the demo, gone by the last bar.
for i, (_, chord) in enumerate(bars[:16]):
    notes = [chord[0], chord[2], chord[3], chord[1] + 12, chord[2] + 12, chord[3], chord[1] + 12, chord[2]]
    dense = 4 <= i < 13 or i == 15
    for k in range(16 if dense else 8):
        at = i * 2 + k * (0.125 if dense else 0.25)
        if 6 <= at < 8 and rng.random() < (at - 6) / 1.7:
            continue  # the melody falls apart with the hand
        put(at, pluck(notes[k % 8] + 12, 0.16 if dense else 0.3, 2.2), (0.085 if dense else 0.12) * (1.25 if k % 4 == 0 else 0.85), pan=0.55 * np.sin(k * 1.9), send=0.45)

# Drums: logo, demo and vocabulary, then the last two bars.
for beat in np.arange(8, 34, 0.5):
    if 26 <= beat < 30 or beat >= 33:
        continue
    if beat < 12 and (beat * 2) % 2:
        continue
    put(beat, kick(), 0.62, send=0.03)
    i = int(beat * SR)
    d = span(0.3)
    duck[i : i + len(d)] = np.minimum(duck[i : i + len(d)], 0.45 + 0.55 * d / 0.3)
for beat in np.arange(12, 26, 0.25):
    half = (beat * 4) % 2
    put(beat, hat(open_=bool(half)), 0.07 if half else 0.045, pan=0.25, send=0.1)
for beat in [*np.arange(10.5, 26, 1), 30.5, 31.5, 32.5]:
    put(beat, clap(), 0.16, pan=-0.08, send=0.25)

# Picture cues.
for k, note in enumerate((66, 69, 74)):
    put(0.1 + k * 0.5, bell(note, 0.7), 0.11, send=0.7)
for k, note in enumerate((64, 67, 71, 70)):
    put(4 + k * 0.5, bell(note, 0.7), 0.1, send=0.7)
put(6.0, whoosh(2.0), 0.3, send=0.3)
put(11.2, whoosh(0.9), 0.2, send=0.3)
put(21.2, whoosh(0.85), 0.22, send=0.3)
put(25.3, whoosh(0.7), 0.15, send=0.3)
put(29.0, whoosh(1.0), 0.28, send=0.3)
for at, gain in ((8, 0.75), (22, 0.45), (30, 0.75)):
    put(at, boom(), gain, send=0.25)
for k, note in enumerate((62, 66, 69, 74, 78)):  # five fingers, five bars
    put(8 + k * 0.05, bell(note + 12), 0.1, pan=-0.6 + k * 0.3, send=0.6)
    put(30 + k * 0.05, bell(note + 12, 1.6), 0.1, pan=-0.6 + k * 0.3, send=0.7)
for at in (13.62, 21.0, 32.0):
    put(at, tick(), 0.4, send=0.15)
for at, notes in ((16, (78, 85)), (18, (81, 86)), (20, (83, 90))):  # recognised words
    for k, note in enumerate(notes):
        put(at + k * 0.09, bell(note, 0.6), 0.14, pan=0.2 * k, send=0.5)
    put(at + 0.62, pluck(notes[0] - 12, 0.12, 1.2), 0.15, send=0.2)
last = -1
for at in np.arange(22.15, 24, 1 / 120):  # counter, same curve as the picture
    value = round(90 * (1 - (1 - (at - 22.15) / 1.85) ** 2.2))
    if value // 3 != last:
        last = value // 3
        put(at, tick(), 0.16, pan=0.3 * (-1) ** last, send=0.1)
for note in (69, 76, 81):
    put(24, bell(note, 0.9), 0.1, send=0.6)
t = span(0.12)  # lock
put(27.9, tick(), 0.5, send=0.2)
put(28.0, np.sin(2 * np.pi * 170 * t) * np.exp(-t / 0.025) + 0.7 * noise(0.12, 900, 4200) * np.exp(-t / 0.012), 0.5, send=0.3)
for note in (71, 78):
    put(28.0, bell(note, 1.0), 0.09, send=0.7)
put(33.0, bell(74, 1.4), 0.1, send=0.8)

# Sidechain, stereo reverb, fade, gentle limiting.
smooth = np.convolve(duck, np.ones(240) / 240, "same")[:, None]
t = span(2.6)
size = 2 ** int(np.ceil(np.log2(len(wet) + len(t))))
for ch in (0, 1):
    room = band(rng.standard_normal(len(t)), 250, 6500) * np.exp(-t / 0.55) * np.minimum(1, t / 0.012)
    room /= np.sqrt((room**2).sum())
    wet[:, ch] = np.fft.irfft(np.fft.rfft(wet[:, ch], size) * np.fft.rfft(room, size), size)[: len(wet)]
kicks = np.minimum(1, smooth + 0.0)
mix = (dry * (0.55 + 0.45 * kicks) + wet * 0.55 * kicks)[:N]
end = np.arange(N) / SR
mix *= np.clip((LENGTH - end) / 0.7, 0, 1)[:, None] ** 1.4
mix = np.tanh(mix / np.percentile(np.abs(mix), 99.9) * 1.1)
mix *= 0.72 / np.abs(mix).max()

path = pathlib.Path(__file__).parent / "out" / "music.wav"
path.parent.mkdir(exist_ok=True)
with wave.open(str(path), "wb") as f:
    f.setnchannels(2)
    f.setsampwidth(2)
    f.setframerate(SR)
    f.writeframes((mix * 32767).astype("<i2").tobytes())
