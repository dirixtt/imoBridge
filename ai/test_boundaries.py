"""Synthetic CPU checks. No access to participant recordings."""
import unittest

import torch

from train_boundaries import StartNet, allowed_pairs, sampler


class BoundaryTests(unittest.TestCase):
    def test_blocked_titles_exclude_alternate_recordings_too(self):
        labels = torch.tensor([*range(1, 21), 1, 2, 0])
        pairs = allowed_pairs(labels)
        titles = labels[pairs].tolist()
        for i in range(22):
            a, b, c = (int(labels[(i + k) % 22]) for k in (0, 7, 16))
            self.assertNotIn([a, b], titles)
            self.assertNotIn([b, c], titles)
        self.assertIn([1, 0], titles)
        self.assertTrue(all(a != b for a, b in titles))

    def test_windows_keep_missing_hands_zero_and_have_one_or_no_edge(self):
        torch.manual_seed(6)
        labels = torch.arange(35).remainder(21).repeat(2)
        tracks = [torch.rand(30, 2, 43) for _ in labels]
        for track in tracks:
            track[:, 0, 42] = 1
            track[:, 1] = 0
        rows, targets = sampler(tracks, labels)(16)
        self.assertEqual(rows.shape, (16, 24, 2, 43))
        self.assertFalse(rows[:, :, 1].any())
        self.assertEqual(targets.sum(1).tolist(), [0] * 4 + [1] * 12)
        scores = StartNet()(rows)
        self.assertEqual(scores.shape, targets.shape)
        self.assertTrue(((scores >= 0) & (scores <= 1)).all())
