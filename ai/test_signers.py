"""Synthetic checks of the recording reader. No participant data."""
import base64
import json
from pathlib import Path
import tempfile
import unittest

import numpy as np

from signers import read


def sample(**changes):
    rows = np.zeros((20, 86))
    rows[3:17, :42] = 0.25
    rows[3:17, 42] = 1
    clip = {"path": "x/1-x", "times": [i * 80 for i in range(20)],
            "hands": base64.b64encode((rows * 10000).round().astype("<i2").tobytes()).decode()}
    return {"format": "imobridge-signs-1", "id": "K7M2QF", "created": "", "consent": {"version": 1, "at": ""},
            "clips": {"Rahmat": {**clip, **changes}}}


class Reader(unittest.TestCase):
    def load(self, data):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "a.txt"
            path.write_text(json.dumps(data))
            return read(path)

    def test_clock_and_margins(self):
        code, clips = self.load(sample())
        self.assertEqual(code, "K7M2QF")
        # 14 visible frames at 80 ms become nine at 125 ms, with no empty ends.
        self.assertEqual(clips["Rahmat"].shape, (9, 2, 43))
        self.assertTrue(clips["Rahmat"][:, 0, 42].all())
        self.assertAlmostEqual(float(clips["Rahmat"][0, 0, 0]), 0.25, places=4)

    def test_rejects_damaged_files(self):
        for bad in (sample(times=[0, 80]), sample(hands="!!"), sample(times=[i * -1 for i in range(20)]),
                    {**sample(), "format": "other"}, {**sample(), "id": "../x"}):
            with self.assertRaises(ValueError):
                self.load(bad)


if __name__ == "__main__":
    unittest.main()
