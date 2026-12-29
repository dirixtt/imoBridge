"""CPU-only training checks using synthetic inputs, no recordings."""
import unittest

import torch

from train_phases import STEPS, shuffled_windows
from train_variants import fit_centers


class PhaseTrainingTests(unittest.TestCase):
    def test_every_reordering_contains_a_backwards_transition(self):
        torch.manual_seed(12)
        sizes = [8, 9, 17, 32, 55, 80, 96]
        originals = [torch.arange(n) for n in sizes]
        examples = shuffled_windows(originals, copies=100)
        self.assertEqual(examples.shape, (100, len(sizes), STEPS))
        self.assertTrue((examples.diff(dim=-1) < 0).any(-1).all())
        for i, n in enumerate(sizes):
            self.assertTrue(((examples[:, i] >= 0) & (examples[:, i] < n)).all())
            torch.testing.assert_close(originals[i], torch.arange(n))

    def test_only_disparate_forms_get_two_centers(self):
        centers = torch.eye(4)
        examples = torch.tensor([
            [0, 0, 0, 1], [0, 1, 0, 0], [0, 1, 0, 0],
            [0.6, 0, 0.8, 0], [-0.6, 0, 0.8, 0], [1, 0, 0, 0],
        ])
        labels = torch.tensor([0, 1, 1, 2, 2, 3])
        first, second, variants = fit_centers(centers, examples, labels)
        self.assertEqual(variants, [2])
        shared = [0, 1, 3]
        for result in (first, second):
            torch.testing.assert_close(result[shared], centers[shared])
            torch.testing.assert_close(result.norm(dim=-1), torch.ones(4))
        forms = examples[labels == 2]
        best = torch.maximum(forms @ first[2], forms @ second[2])
        self.assertTrue((best > forms @ centers[2]).all())
        # Regularization keeps each prototype distinct from the training form.
        self.assertTrue((best < 1).all())

    def test_unreviewed_inventory_is_rejected(self):
        with self.assertRaises(ValueError):
            fit_centers(torch.eye(2), torch.ones(3, 2), torch.ones(3))


if __name__ == "__main__":
    unittest.main()
