"""Train a veto for out-of-order motion on the authorized UzSL inventory.

All clips here are training data. Phase labels describe transformations of
time, not linguistic annotations. Never use this script for a signer split.
"""

from hashlib import sha256
import json
import os
from pathlib import Path

import numpy as np
import onnx
import torch
from torch import nn

from pilot_sources import ROOT
from train_context import dataset
from train_pilot import SEED, STEPS

OUT = ROOT / "private/uzsl-variants"
REJECT = ["reversed", "reordered", "fragment"]


class PhaseNet(nn.Module):
    def __init__(self, classes):
        super().__init__()
        self.register_buffer("aspect", torch.tensor([16 / 9, 1.0]))
        self.temporal = nn.Sequential(
            nn.Conv1d(212, 48, 5, padding=2),
            nn.ReLU(),
            nn.Conv1d(48, 32, 3, padding=1),
            nn.ReLU(),
            # Retain four ordered groups of six observations each.
            nn.AvgPool1d(6),
            nn.Flatten(),
            nn.Linear(128, 80),
            nn.ReLU(),
            nn.Linear(80, classes),
        )

    def forward(self, hands):
        mask = hands[..., 42:43]
        xy = hands[..., :42].reshape(-1, STEPS, 2, 21, 2) * self.aspect
        relative = xy - xy[..., :1, :]
        scale = (
            relative[..., 9:10, :]
            .square()
            .sum(-1, keepdim=True)
            .sqrt()
            .clamp(min=0.025)
        )
        shape = (relative[..., 1:, :] / scale).clamp(-4, 4).flatten(3)
        # Signed trajectories of wrist and fingertips relative to this clip.
        points = xy[:, :, :, [0, 4, 8, 12, 16, 20]].flatten(3)
        center = (points * mask).sum(1, keepdim=True) / mask.sum(1, keepdim=True).clamp(
            min=1
        )
        features = torch.cat([shape * mask, (points - center) * mask * 6, mask], dim=-1)
        # Do not treat a hand appearing or disappearing as a velocity.
        delta = (features[:, 1:] - features[:, :-1]) * mask[:, 1:] * mask[:, :-1]
        delta = torch.cat([delta[:, :1] * 0, delta], 1)
        return self.temporal(
            torch.cat([features, delta], -1).flatten(2).transpose(1, 2)
        )


def raw_and_context(labels):
    context, y = dataset(labels)
    raw = []
    for i in range(len(y)):
        with np.load(
            Path(os.environ["PRIVATE_TRACKS"]) / f"{i}.npz", allow_pickle=False
        ) as d:
            pair = d["hands"]
        seen = np.flatnonzero(pair[:, :, 42].max(1))
        raw.append(pair[seen[0] : seen[-1] + 1])
    return [torch.from_numpy(x) for x in raw + context], y.repeat(2)


def pool(tracks, low, high, copies=36):
    batches = []
    for x in tracks:
        span = low + (high - low) * torch.rand(copies, 1)
        start = (1 - span) * torch.rand(copies, 1)
        t = torch.linspace(0, 1, STEPS)[None, :] ** (
            0.75 + 0.55 * torch.rand(copies, 1)
        )
        t = (start + t * span) * (len(x) - 1)
        # Some phone captures have fewer distinct observations.
        stride = torch.randint(1, 3, (copies, 1))
        idx = ((t / stride).round() * stride).long().clamp(max=len(x) - 1)
        batches.append(x[idx])
    return torch.stack(batches, 1)


def vary(x):
    x = x.clone()
    xy = x[..., :42].unflatten(-1, (21, 2))
    xy.mul_(0.8 + 0.4 * torch.rand(len(x), 1, 1, 1, 1))
    xy.add_(torch.randn(len(x), STEPS, 1, 1, 2) * 0.003)
    xy.add_(torch.randn_like(xy) * 0.001)
    xy.mul_(x[..., 42:, None])
    return x


def shuffled_windows(tracks, copies=72):
    """Produce partial rolling windows that cross a backwards time jump.

    Rearrange the original observations before sampling. Reject windows that
    land entirely inside a contiguous part of the movement.
    """
    batches = []
    for x in tracks:
        size = len(x)
        if size < 8:
            raise ValueError("At least eight observations required")
        # Alternate swapping middle blocks with rotating the whole clip.
        quarter = size // 4
        center = size // 2
        start = torch.full((copies, 1), quarter)
        end = torch.full((copies, 1), center + quarter)
        cut = torch.full((copies, 1), center)
        start[::2] = 0
        end[::2] = size
        cut[::6] = size * 2 // 3
        cut[2::6] = size // 3
        # Include uneven block lengths as well as exact quarters.
        cut[1::4] += torch.randint(-1, 2, cut[1::4].shape)
        jump = start + end - cut
        # Keep at least a quarter of each adjacent block on both sides.
        left = start + ((jump - start) * 0.75).long()
        right = end - ((end - jump) * 0.75).long()
        a = torch.minimum(left, (size * 0.44 * torch.rand(copies, 1)).long())
        b = torch.maximum(right, size - (size * 0.44 * torch.rand(copies, 1)).long())
        a[:16] = 0
        b[:16] = size
        positions = a + (b - 1 - a) * torch.linspace(0, 1, STEPS)
        stride = torch.randint(1, 3, (copies, 1))
        stride[:16] = 1
        pos = ((positions / stride).round() * stride).long().clamp(max=size - 1)
        idx = torch.where(
            (pos >= start) & (pos < end),
            start + (pos - jump) % (end - start),
            pos,
        )
        # For a short clip a large stride can miss the jump entirely.
        missing = (idx[:, 1:] >= idx[:, :-1]).all(1)
        if missing.any():
            sample = torch.linspace(0, size - 1, STEPS).round().long()
            idx[missing] = (sample + size // 2) % size
        batches.append(x[idx])
    return torch.stack(batches, 1)


def main():
    torch.set_num_threads(1)
    torch.manual_seed(SEED)
    policy = json.loads((ROOT / "packages/recognition/uzsl-model.json").read_text())
    labels = policy["labels"]
    tracks, y = raw_and_context(labels)
    target = y.nonzero().flatten()
    n = len(labels)
    full = pool(tracks, 0.70, 1.0)
    clean = torch.stack(
        [x[torch.linspace(0, len(x) - 1, STEPS).round().long()] for x in tracks]
    )
    full[:2] = clean
    backward = pool(tracks, 0.30, 1.0)
    partial = pool(tracks, 0.18, 0.45)
    shifts = torch.tensor(
        [[0, 2, 1, 3], [2, 3, 0, 1], [1, 0, 2, 3], [0, 1, 3, 2], [3, 1, 2, 0]]
    )

    def draw(data, idx):
        return data[torch.randint(len(data), (len(idx),)), idx]

    def batch():
        # Swap whole phases without reversing local motion inside them.
        order = shifts[torch.randint(len(shifts), (len(target),))]
        chunks = draw(full, target).unflatten(1, (4, 6))
        swapped = chunks[torch.arange(len(target))[:, None], order].flatten(1, 2)
        indices = torch.arange(len(y))
        x = torch.cat(
            [
                draw(full, indices),
                draw(full, target),
                draw(backward, target).flip(1),
                swapped,
                draw(partial, target),
            ]
        )
        ids = torch.cat(
            [y, y[target]] + [torch.full_like(target, n + i) for i in range(3)]
        )
        return vary(x), ids

    net = PhaseNet(n + 3)
    opt = torch.optim.AdamW(net.parameters(), lr=0.002)

    def update(x, ids):
        scores = net(x)
        weight = torch.bincount(ids).float().rsqrt()
        loss = nn.functional.cross_entropy(scores, ids, weight=weight)
        if not torch.isfinite(loss):
            raise ValueError("Nonfinite training loss")
        opt.zero_grad()
        loss.backward()
        opt.step()

    for _ in range(360):
        update(*batch())

    # Begin a fresh optimizer on the same fitted backbone.
    opt = torch.optim.AdamW(net.parameters(), lr=0.00035)
    torch.manual_seed(SEED + 1)

    # Retain the original mixture while adding shorter windows in which a
    # phase jump is visible. A contiguous crop alone is ambiguous.
    jumps = shuffled_windows(tracks)
    for _ in range(100):
        x, ids = batch()
        extra = torch.cat([draw(full, target), draw(jumps, target)])
        x = torch.cat([x, vary(extra)])
        ids = torch.cat([ids, y[target], torch.full_like(target, n + 1)])
        update(x, ids)
    net.eval()
    with torch.no_grad():
        for name, x in [
            ("forward", clean),
            ("reverse", clean.flip(1)),
            ("shift", clean.roll(12, 1)),
            ("swap", clean.unflatten(1, (4, 6))[:, [0, 2, 1, 3]].flatten(1, 2)),
        ]:
            winner = net(x).argmax(1)
            print(
                "training only",
                name,
                "same target",
                int((winner[target] == y[target]).sum()),
                "any target",
                int(((winner > 0) & (winner < n)).sum()),
            )
    OUT.mkdir(mode=0o700, parents=True, exist_ok=True)
    model = OUT / "phase.onnx"
    blank = torch.zeros(1, STEPS, 2, 43)
    torch.onnx.export(
        net,
        blank,
        model,
        input_names=["hands"],
        output_names=["order"],
        opset_version=17,
        dynamo=False,
    )
    onnx.checker.check_model(str(model))
    manifest = dict(
        version="uzsl-phases-v2",
        status="experimental",
        labels=labels + REJECT,
        shape=list(blank.shape),
        input="hands",
        output="order",
        fps=8,
        source=policy["source"],
        bins=4,
        stepsPerBin=6,
        margin=2,
        rollingMargin=2.75,
        sampling="Same full candidate as the base classifier, including hand masks",
        normalization="Wrist-relative shape, centered wrist and fingertip paths, signed changes",
        sha256=sha256(model.read_bytes()).hexdigest(),
        opset=17,
    )
    (OUT / "uzsl-phases.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
    )
    # Only synthetic fixtures may be compared outside private diagnostics.
    with torch.no_grad():
        sample = torch.rand_like(blank)
        sample[..., 42] = 1
        examples = [
            dict(hands=x.flatten().tolist(), order=net(x)[0].tolist())
            for x in (blank, sample, sample.flip(1))
        ]
        (OUT / "phases-synthetic.json").write_text(json.dumps(examples))


if __name__ == "__main__":
    os.umask(0o077)
    main()
