"""Learn candidate starts between dictionary signs, never a word or phrase.

Inputs are 24 adjacent, unmirrored tracker observations at up to 8 Hz.
Artificial joins are training examples only. There are no held-out signers.
"""

from hashlib import sha256
import json
import os

import onnx
import torch
from torch import nn

from pilot_sources import ROOT
from train_phases import raw_and_context
from train_pilot import SEED, STEPS

OUT = ROOT / "private/uzsl-boundaries"


class StartNet(nn.Module):
    def __init__(self):
        super().__init__()
        self.register_buffer("aspect", torch.tensor([16 / 9, 1.0]))
        self.filters = nn.Sequential(
            nn.Conv1d(78, 24, 3, padding=1),
            nn.ReLU(),
            nn.Conv1d(24, 16, 5, padding=2),
            nn.ReLU(),
            nn.Conv1d(16, 1, 3, padding=1),
            nn.Sigmoid(),
        )

    def forward(self, hands):
        mask = hands[..., 42:]
        xy = hands[..., :42].reshape(-1, STEPS, 2, 21, 2) * self.aspect
        points = xy[:, :, :, [0, 4, 8, 12, 16, 20]]
        # Wrist position and five fingertip offsets, in canvas-height units.
        wrist = points[..., :1, :]
        features = torch.cat([(wrist - self.aspect * 0.5) * 2,
                              (points[..., 1:, :] - wrist) * 6], dim=-2)
        features = torch.cat([features.flatten(3) * mask, mask], -1)
        both = mask[:, 1:] * mask[:, :-1]
        delta = (features[:, 1:] - features[:, :-1]) * both
        delta = torch.cat([delta[:, :1] * 0, delta], 1)
        x = torch.cat([features, delta, delta.abs()], -1).flatten(2)
        return self.filters(x.transpose(1, 2)).squeeze(1)


def allowed_pairs(labels):
    # Exclude the ordered pairs used in the 22 replay chains, including
    # alternative recordings of the same title. The source clips still overlap.
    targets = labels[labels > 0].tolist()
    blocked = set()
    for i, title in enumerate(targets):
        second = targets[(i + 7) % len(targets)]
        third = targets[(i + 16) % len(targets)]
        blocked.update([(title, second), (second, third)])
    return torch.tensor([
        (i, j) for i, a in enumerate(labels.tolist())
        for j, b in enumerate(labels.tolist())
        if a != b and (a, b) not in blocked
    ])


def sampler(tracks, labels):
    count = len(tracks) // 2
    if len(tracks) != 70 or not torch.equal(labels[:count], labels[count:]):
        raise ValueError("Expected paired representations of the training inventory")
    pairs = allowed_pairs(labels[:count])
    visible = [t[t[..., 42].amax(1) > 0] for t in tracks]
    lengths = torch.tensor([len(t) for t in visible])
    padded = nn.utils.rnn.pad_sequence(visible, batch_first=True)

    def batch(n):
        chosen = pairs[torch.randint(len(pairs), (n,))]
        # Keep the two representations separate within every example.
        a, b = (chosen + count * torch.randint(2, (n, 1))).unbind(1)
        edge = torch.randint(6, STEPS - 4, (n, 1))
        blend = torch.randint(0, 5, (n, 1))
        blend[::3] = 0
        t = torch.arange(STEPS)[None, :]
        start = torch.randint(0, 4, (n, 1))
        stop = lengths[a, None] - 1 - torch.randint(0, 4, (n, 1))
        speed = 0.55 + torch.rand(n, 2) * 1.15
        left = stop + ((t - edge + blend + 1).clamp(max=0) * speed[:, :1]).round().long()
        right = start + ((t - edge).clamp(min=0) * speed[:, 1:]).round().long()
        x = padded[a[:, None], left.clamp(min=0)]
        y = padded[b[:, None], torch.minimum(right, lengths[b, None] - 1)]
        mix = ((t - edge + blend + 1) / (blend + 1)).clamp(0, 1)[..., None, None]
        # Only blend present slots. Missing hands always retain a binary mask.
        both = (x[..., 42:] * y[..., 42:]) > 0
        sample = torch.where(both, torch.lerp(x, y, mix), torch.where(mix < 0.5, x, y))
        target = (t == edge).float()
        # One quarter of the batch consists of uninterrupted motion.
        m = n // 4
        pos = torch.rand(m, 1) * (lengths[a[:m], None] - STEPS).clamp(min=0)
        idx = torch.minimum((pos + t).long(), lengths[a[:m], None] - 1)
        sample[:m] = padded[a[:m, None], idx]
        target[:m] = 0
        xy = sample[..., :42].unflatten(-1, (21, 2))
        xy.sub_(0.5).mul_(0.8 + 0.4 * torch.rand(n, 1, 1, 1, 1)).add_(0.5)
        xy.add_((torch.rand(n, 1, 1, 1, 2) - 0.5) * 0.15)
        xy.add_(torch.randn(n, STEPS, 1, 1, 2) * 0.004)
        xy.mul_(sample[..., 42:, None])
        return sample, target

    return batch


def main():
    torch.set_num_threads(1)
    torch.manual_seed(SEED)
    policy = json.loads((ROOT / "packages/recognition/uzsl-model.json").read_text())
    tracks, ids = raw_and_context(policy["labels"])
    batch = sampler(tracks, ids)
    net = StartNet()
    opt = torch.optim.AdamW(net.parameters(), lr=0.003)
    for i in range(400):
        x, target = batch(96)
        scores = net(x)
        loss = nn.functional.binary_cross_entropy(scores, target, weight=1 + 6 * target)
        if not torch.isfinite(loss):
            raise ValueError("Nonfinite loss")
        opt.zero_grad()
        loss.backward()
        opt.step()
        if i in (0, 199, 399):
            print("training step", i+1, "loss", float(loss.detach()), flush=True)
    OUT.mkdir(mode=0o700, exist_ok=True)
    net.eval()
    blank = torch.zeros((1, STEPS, 2, 43))
    dest = OUT / "starts.onnx"
    torch.onnx.export(net, blank, dest, input_names=["hands"], output_names=["starts"],
                      opset_version=17, dynamo=False)
    onnx.checker.check_model(str(dest))
    contract = dict(
        version="uzsl-starts-v1", status="experimental", source=policy["source"],
        input="hands", output="starts", shape=list(blank.shape), fps=8,
        sampling="24 consecutive visible hand rows, left padded with zero rows",
        order=policy["order"], normalization="Both input modes. Wrist, tips and masked deltas",
        threshold=0.55, endThreshold=0.9, lookahead=4, opset=17, sha256=sha256(dest.read_bytes()).hexdigest(),
    )
    (OUT / "manifest.json").write_text(json.dumps(contract, indent=2, ensure_ascii=False)+"\n")
    # Synthetic interoperability checks only.
    with torch.no_grad():
        sample = torch.rand_like(blank)
        sample[..., 42] = 1
        sample[:, :7] = 0
        fixtures = [dict(hands=x.flatten().tolist(), starts=net(x)[0].tolist())
                    for x in [blank, sample, sample.flip(1)]]
        (OUT / "synthetic.json").write_text(json.dumps(fixtures))


if __name__ == "__main__":
    os.umask(0o077)
    main()
