"""Independent NumPy input check for the UzSLR inference layout. No models or I/O."""
import numpy as np

# Global IDs in the reference layout after dropping body visibility channels.
ORDER = [
    0, 61, 185, 40, 39, 37, 267, 269, 270, 409, 291, 146, 91, 181, 84, 17,
    314, 405, 321, 375, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 95,
    88, 178, 87, 14, 317, 402, 318, 324, 308,
    *range(522, 543), *range(501, 522),
    1, 2, 98, 327, 33, 7, 163, 144, 145, 153, 154, 155, 133, 246, 161, 160,
    159, 158, 157, 173, 263, 249, 390, 373, 374, 380, 381, 382, 362, 466,
    388, 387, 386, 385, 384, 398,
]


def prepare(packed):
    """32 rows of face xyz, pose xyzv, right xyz, left xyz. Missing groups use zeros."""
    raw = np.asarray(packed, dtype=np.float32)
    if raw.shape != (32, 1662) or not np.isfinite(raw).all():
        raise ValueError("Expected finite 32 x 1662 input")
    points = np.concatenate((
        raw[:, :1404].reshape(32, 468, 3),
        raw[:, 1404:1536].reshape(32, 33, 4)[:, :, :3],
        raw[:, 1536:].reshape(32, 42, 3),
    ), axis=1)
    xy = points[:, ORDER, :2].astype(np.float64)
    relative = xy - points[:, 17, :2].mean(axis=0, dtype=np.float64)
    positions = (relative / np.maximum(relative.std(axis=(0, 1)), 1e-6)).astype(np.float32)
    a = positions.reshape(32, 236)
    previous = np.diff(a, axis=0, prepend=a[:1])
    forward = np.pad(a[2:] - a[:-2], ((0, 2), (0, 0)))
    return np.concatenate([a, previous, forward], axis=1)[None], np.ones((1, 32), dtype=bool)
