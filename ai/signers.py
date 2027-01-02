"""Read recordings sent from the /record page and test the model on those people.

Put the files in private/signers. They hold hand points only. Each person is
tested against the dictionary alone, then with everybody else's recordings
added as examples. A person's own recordings never count as their examples.
Words missing from the dictionary can only be tested with other people added.
"""
import base64
import json
import re
import sys
from pathlib import Path

import numpy as np

from dictionary_signs import resample, without_resting_hand

ROOT = Path(__file__).resolve().parents[1]
FOLDER = ROOT / "private/signers"
STEP = 125  # The app reads hands eight times a second.


def read(path):
    """Return the person's code and one array [frames, 2, 43] per word."""
    if path.stat().st_size > 20_000_000:
        raise ValueError("File too large")
    data = json.loads(path.read_text(encoding="utf8"))
    if data.get("format") != "imobridge-signs-1" or not re.fullmatch(r"[2-9A-Z]{6}", data["id"]):
        raise ValueError("Not a recording")
    if data["consent"]["version"] != 1:
        raise ValueError("Unknown consent version")
    clips = {}
    for title, clip in data["clips"].items():
        times = np.array(clip["times"], np.float64)
        rows = np.frombuffer(base64.b64decode(clip["hands"], validate=True), "<i2") / 10000
        rows = rows.reshape(len(times), 2, 43).astype(np.float32)
        if len(times) < 5 or times[0] != 0 or (np.diff(times) <= 0).any() or times[-1] > 12_000:
            raise ValueError("Invalid times")
        if not np.isin(rows[:, :, 42], (0, 1)).all():
            raise ValueError("Invalid presence")
        grid = np.arange(0, times[-1] + 1, STEP)
        clip = rows[np.abs(times[None] - grid[:, None]).argmin(1)]
        # Margins around the sign may be empty.
        seen = np.flatnonzero(clip[:, :, 42].any(1))
        clip = clip[seen[0]:seen[-1] + 1]
        if len(clip) >= 4:
            clips[title] = clip
    return data["id"], clips


def views(clip):
    return np.stack([resample(clip), resample(without_resting_hand(clip))])


def main():
    import torch
    from export_fewshot import INVENTORY, PACKAGE, Pair, references

    people = {}
    for file in sorted(FOLDER.glob("*.txt")):
        try:
            code, clips = read(file)
        except (ValueError, KeyError, TypeError) as error:
            print("skipped", file.name, error)
            continue
        if code in people:
            print("replaced an earlier file of", code)
        people[code] = clips
    if not people:
        sys.exit("No recordings in private/signers")
    labels = json.loads((PACKAGE / "uzsl-model.json").read_text())["labels"][1:]
    fresh = json.loads((PACKAGE / "new-words.json").read_text(encoding="utf8"))
    encoder = Pair().eval()
    base = references(encoder, json.loads(INVENTORY.read_text(encoding="utf8")), labels)
    with torch.no_grad():
        vectors = {code: {w: encoder(torch.from_numpy(views(c))) for w, c in clips.items() if w in base or w in fresh}
                   for code, clips in people.items()}
    counts = {w: sum(w in v for v in vectors.values()) for w in fresh}
    print("new words by number of people:", ", ".join(f"{w} {n}" for w, n in counts.items()))
    for code, mine in vectors.items():
        others = [v for other, v in vectors.items() if other != code]
        for name, extra in (("dictionary only", []), ("with other people", others)):
            if name != "dictionary only" and not others:
                continue
            names = labels + [w for w in fresh if any(w in v for v in extra)]
            centers = [torch.cat(([torch.stack(base[w])] if w in base else []) + [v[w] for v in extra if w in v])
                       for w in names]
            ranks, wrong = [], []
            for w, z in mine.items():
                if w not in names:
                    continue
                score = torch.stack([(z[0] @ c.T).max() for c in centers])
                order = score.argsort(descending=True).tolist()
                ranks.append(order.index(names.index(w)))
                if ranks[-1]:
                    wrong.append(f"{w} as {names[order[0]]}")
            if not ranks:
                print(f"{code} {name}: no words to test")
                continue
            ranks = np.array(ranks)
            print(f"{code} {name}: {len(ranks)} signs, first {np.mean(ranks == 0):.0%}, "
                  f"in top three {np.mean(ranks < 3):.0%}")
        print("  confused:", ", ".join(wrong) or "none")


if __name__ == "__main__":
    main()
