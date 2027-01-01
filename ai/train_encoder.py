"""Pretrain a sign encoder on Slovo.

The default variant sees finger angles and is trained with live-camera damage
and a class margin. --plain trains the variant without them. The app uses both.

--holdout keeps 200 signs and half of the less frequent signers out of training
and reports 20-way accuracy on those unseen signs and unseen people.
"""
import argparse
from collections import Counter

import numpy as np
import torch
import torch.nn.functional as F

from pilot_sources import ROOT
from sign_encoder import SignEncoder, augment, STEPS

SEED = 2317
MARGIN = 0.15  # Keep each sign this much closer to its own class than to others.
OUT = ROOT / "private/encoder"


def evaluate(net, x, word, person, unseen, heldout):
    """One-example episodes. Examples and queries come from different people."""
    at = torch.linspace(0, x.shape[1] - 1, STEPS).round().long()
    net.eval()
    with torch.no_grad():
        z = torch.cat([net(b) for b in x[:, at].split(1024)])
    rng = np.random.default_rng(1)
    query = {w: np.flatnonzero((word == w) & heldout) for w in unseen}
    support = {w: np.flatnonzero((word == w) & ~heldout) for w in unseen}
    usable = [w for w in sorted(unseen) if len(query[w]) and len(support[w])]
    for shots in (1, 3):
        scores = []
        for _ in range(400):
            words = rng.permutation(usable)[:20]
            centers = []
            for w in words:
                people = rng.permutation(sorted(set(person[support[w]])))[:shots]
                picked = [rng.choice(support[w][person[support[w]] == p]) for p in people]
                centers.append(F.normalize(z[picked].mean(0), dim=0))
            centers = torch.stack(centers)
            scores.append(np.mean([((z[query[w]] @ centers.T).argmax(1) == i).float().mean().item()
                                   for i, w in enumerate(words)]))
        print(f"20 unseen signs, unseen people, {shots} example(s): {np.mean(scores):.3f} "
              f"(spread over episodes {np.std(scores):.3f})", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--holdout", action="store_true")
    parser.add_argument("--epochs", type=int, default=40)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--plain", action="store_true")
    args = parser.parse_args()
    margin = 0 if args.plain else MARGIN
    torch.set_num_threads(args.threads)
    torch.manual_seed(SEED)
    with np.load(ROOT / "private/slovo/slovo.npz") as data:
        x = torch.from_numpy(data["x"].astype(np.float32))
        word, person = data["word"], data["person"]
    rng = np.random.default_rng(0)
    rare = [p for p, _ in Counter(person).most_common()[7:]]
    people = set(rng.permutation(rare)[:len(rare) // 2]) if args.holdout else set()
    unseen = set(rng.permutation(sorted(set(word)))[:200]) if args.holdout else set()
    heldout = np.array([p in people for p in person])
    rows = np.flatnonzero(~heldout & np.array([w not in unseen for w in word]))
    names = {w: i for i, w in enumerate(sorted(set(word[rows])))}
    y = torch.tensor([names.get(w, -1) for w in word])
    net = SignEncoder(angles=not args.plain)
    head = torch.nn.Parameter(torch.randn(len(names), 192))
    steps, size = len(rows) // 256, 256
    opt = torch.optim.AdamW([*net.parameters(), head], 2e-3, weight_decay=0.05)
    plan = torch.optim.lr_scheduler.OneCycleLR(opt, 4e-3, total_steps=args.epochs * steps, pct_start=0.15)
    for epoch in range(args.epochs):
        net.train()
        order, total = torch.from_numpy(rng.permutation(rows)), 0
        for k in range(steps):
            i = order[k * size:(k + 1) * size]
            cosine = net(augment(x[i], camera=not args.plain)) @ F.normalize(head, dim=-1).T
            cosine = cosine - margin * F.one_hot(y[i], len(names))
            loss = F.cross_entropy(22 * cosine, y[i], label_smoothing=0.1)
            if not torch.isfinite(loss):
                raise ValueError("Training diverged")
            opt.zero_grad()
            loss.backward()
            opt.step()
            plan.step()
            total += loss.item()
        if epoch % 5 == 4 or epoch == args.epochs - 1:
            print(epoch + 1, round(total / steps, 3), flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    torch.save(net.state_dict(), OUT / (("holdout-" if args.holdout else "") + ("plain.pt" if args.plain else "fingers.pt")))
    if args.holdout:
        evaluate(net, x, word, person, unseen, heldout)


if __name__ == "__main__":
    main()
