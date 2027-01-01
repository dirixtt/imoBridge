"""Convert the public Slovo hand landmarks to the app's hand tensor.

Slovo: Russian Sign Language Dataset, Kapitanov et al., arXiv:2305.14527,
https://github.com/hukenovs/slovo. Read its license before redistribution.
Put slovo_mediapipe.json and annotations.csv in private/slovo first.
"""
import csv
import json

import numpy as np

from pilot_sources import ROOT

WORK = ROOT / "private/slovo"
FRAMES = 48


def clip_rows(frames, aspect):
    """Same 16:9 canvas and wrist order as packHands in live.ts."""
    sx, sy = min(1, aspect * 9 / 16), min(1, 16 / (9 * aspect))
    rows = np.zeros((len(frames), 2, 43), np.float32)
    for i, frame in enumerate(frames):
        for j, hand in enumerate(sorted(frame.values(), key=lambda h: h[0]["x"])[:2]):
            xy = np.array([(p["x"], p["y"]) for p in hand], np.float32)
            rows[i, j, :42] = ((xy - 0.5) * [sx, sy] + 0.5).ravel()
            rows[i, j, 42] = 1
    return rows[np.round(np.linspace(0, len(rows) - 1, FRAMES)).astype(int)]


def main():
    with open(WORK / "annotations.csv", encoding="utf8") as file:
        notes = {r["attachment_id"]: r for r in csv.DictReader(file, delimiter="\t")}
    text = (WORK / "slovo_mediapipe.json").read_text()
    # Decode one clip at a time. The whole object needs far more memory.
    decoder = json.JSONDecoder()
    x, words, people = [], [], []
    pos = text.index("{") + 1
    while True:
        key, pos = decoder.raw_decode(text, pos)
        frames, pos = decoder.raw_decode(text, text.index("[", pos))
        note = notes.get(key)
        if note and note["text"] != "no_event" and len(frames) >= 5:
            x.append(clip_rows(frames, float(note["width"]) / float(note["height"])).astype(np.float16))
            words.append(note["text"])
            people.append(note["user_id"])
        while text[pos] in " \n":
            pos += 1
        if text[pos] == "}":
            break
        pos += 1
        while text[pos] in " \n":
            pos += 1
    np.savez(WORK / "slovo.npz", x=np.stack(x), word=np.array(words), person=np.array(people))
    print(len(x), "clips", len(set(words)), "signs", len(set(people)), "people")


if __name__ == "__main__":
    main()
