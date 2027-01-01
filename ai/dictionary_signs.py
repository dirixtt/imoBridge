"""Split dictionary recordings into single performances of a sign.

Every inspected SHAROIT PLYUS clip shows the sign twice with a rest at the
waist in between. Treating the whole clip as one sign teaches a movement that
nobody makes at the camera.
"""
import numpy as np

from sign_encoder import STEPS

RATIO = np.array([16 / 9, 1])


def _active(hands, anchors, limit):
    shoulders = np.median(np.abs(anchors[:, 3, 0] - anchors[:, 4, 0]) * RATIO[0])
    frames = [[h[:42].reshape(21, 2) * RATIO for h in pair if h[42]] for pair in hands]
    rest = next((f for f in frames[:3] if len(f) == 2), None) or next(f for f in frames if f)
    moved = []
    for f in frames:
        far = max((min(np.linalg.norm(a - b, axis=1).mean() for b in rest) for a in f), default=0)
        moved.append(far / shoulders > limit)
    return moved


def performances(hands, anchors):
    """Frame ranges away from the opening rest pose."""
    found = []
    for limit in (0.22, 0.18, 0.26, 0.14, 0.32, 0.1):
        on, found, i = _active(hands, anchors, limit), [], 0
        while i < len(on):
            if not on[i]:
                i += 1
                continue
            j = i
            while any(on[j + 1:j + 3]):
                j += 1
            if j - i >= 4:
                found.append((max(0, i - 1), min(len(on), j + 2)))
            i = j + 1
        if len(found) == 2:
            break
    return found


def without_resting_hand(clip):
    """The same performance as seen by a camera that cuts off the waist."""
    both = clip[:, :, 42].sum(1) == 2
    if both.sum() < 4:
        return clip
    wrist = clip[both][:, :, :2]
    travel = np.abs(np.diff(wrist, axis=0)).sum((0, 2))
    quiet = int(travel.argmin())
    height = np.median(wrist[:, :, 1], axis=0)
    if travel[quiet] >= 0.45 * travel[1 - quiet] or height[quiet] - height[1 - quiet] <= 0.03:
        return clip
    place, out = np.median(wrist[:, quiet], axis=0), np.zeros_like(clip)
    for t, pair in enumerate(clip):
        seen = [h for h in pair if h[42]]
        if seen:
            out[t, 0] = max(seen, key=lambda h: np.linalg.norm(h[:2] - place))
    return out


def resample(clip):
    return clip[np.floor(np.linspace(0, len(clip) - 1, STEPS) + 0.5).astype(int)]


def views(hands, anchors):
    """Two groups of views, with and without the resting hand."""
    groups = [[], []]
    for start, end in performances(hands, anchors):
        for before, after in ((0, 0), (2, 0), (0, 2), (2, 2), (-1, -1)):
            a, b = max(0, start - before), min(len(hands), end + after)
            if b - a < 5:
                continue
            clip = hands[a:b]
            groups[0].append(resample(clip))
            groups[1].append(resample(without_resting_hand(clip)))
    return [np.stack(g) for g in groups]
