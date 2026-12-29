"""Export a small experimental dictionary classifier. Only for authorized training."""
import os
import json
from hashlib import sha256

import numpy as np
import torch
import onnx

from pilot_sources import EXPANDED, WORK
from train_pilot import STEPS, SEED, MotionBaseline, dataset, prepare


def variants(x):
    """Small camera shifts, speed differences and edge trims on training clips."""
    n = len(x)
    ends = torch.rand(n, 2) * 0.14
    t = torch.linspace(0, 1, STEPS)[None, :]
    times = ends[:, :1] + (1 - ends.sum(1, keepdim=True)) * t.pow(0.85 + torch.rand(n, 1) * 0.3)
    result = x[torch.arange(n)[:, None], (times * (STEPS - 1)).round().long()].clone()
    pts = result[..., :42].unflatten(-1, (21, 2))
    scale = 0.82 + torch.rand(n, 1, 1, 1, 1) * 0.36
    offset = (torch.rand(n, 1, 1, 1, 2) - 0.5) * 0.19
    pts.copy_(((pts - 0.5) * scale + 0.5 + offset) * result[..., 42:, None])
    return result


class LiveNet(MotionBaseline):
    def __init__(self, classes):
        super().__init__(classes)
        self.register_buffer("centers", torch.zeros(classes, 96))

    def embed(self, hands):
        return self.temporal[:-1](self.features(hands))

    def forward(self, hands):
        z = self.embed(hands)
        logits = self.temporal[-1](z)
        unit = torch.nn.functional.normalize(z, dim=-1)
        return logits, unit @ self.centers.T


def main():
    if not EXPANDED:
        raise SystemExit("Set IMOBRIDGE_PILOT=v2 to use the expanded inventory.")
    torch.set_num_threads(1)
    torch.manual_seed(SEED)
    x, y, labels, kept, skipped = dataset()
    if len(labels) != 21:
        raise ValueError("Check missing or ambiguous titles before release")
    rows = json.loads((WORK / "inventory.json").read_text(encoding="utf8"))
    tracks = []
    for entry, video, _ in kept:
        row = next(r for r in rows if r["entry"] == entry and r["video"] == video)
        track = np.load(WORK / "landmarks" / (row["sha256"] + ".npy"), allow_pickle=False)
        seen = np.flatnonzero(track[:, :, 42].max(axis=1))
        tracks.append(track[seen[0]:seen[-1]+1])
    # Change boundaries before temporal resampling. Preserve whole recordings as
    # the units of training and never use these crops as independent evaluation.
    def crop(start, end, stride=1):
        samples = [prepare(t[start:len(t)-end:stride]) for t in tracks]
        return torch.stack([x[i] if v is None else torch.from_numpy(v) for i,v in enumerate(samples)])
    crops = torch.stack([crop(a,b,k) for k in [1,2] for a in range(4) for b in range(5)])
    indices = torch.arange(len(x))
    def draw():
        return crops[torch.randint(len(crops),(len(x),)), indices]
    net = LiveNet(len(labels))
    opt = torch.optim.AdamW(net.parameters(), lr=0.002)
    criterion = torch.nn.CrossEntropyLoss(weight=1 / torch.bincount(y).float().sqrt())
    for _ in range(290):
        opt.zero_grad()
        scores, _ = net(torch.cat([x, draw(), variants(draw()), variants(draw())]))
        loss = criterion(scores, y.repeat(4))
        if not torch.isfinite(loss):
            raise ValueError("Training diverged")
        loss.backward()
        opt.step()
    net.eval()
    with torch.no_grad():
        z = torch.nn.functional.normalize(net.embed(crops.flatten(0,1)),dim=-1).view(len(crops),len(x),-1).mean(0)
        means = torch.stack([z[y == i].mean(0) for i in range(len(labels))])
        net.centers.copy_(torch.nn.functional.normalize(means, dim=-1))
        logits, sim = net(x)
        # Reject low similarity even for large logits. Training-only estimate,
        # never an accuracy estimate or a substitute for a signer-held-out set.
        cutoffs = [1.] + [round(max(0.84, min(0.945, float(sim[y != i, i].max()) + 0.01, float(sim[y == i, i].min()) - 0.04)), 5)
                          for i in range(1, len(labels))]
        ok = (logits.argmax(1) == y) & (logits.softmax(-1).max(1).values >= 0.90)
        ok &= sim[torch.arange(len(y)), y] >= torch.tensor(cutoffs)[y]
        print("training only", len(x), "targets", int((y > 0).sum()),
              "accepted correct targets", int(ok.sum()), "excluded", skipped)
    dest = WORK / "model"
    dest.mkdir(exist_ok=True, mode=0o700)
    model = dest / "uzsl-v2.onnx"
    blank = torch.zeros(1, STEPS, 2, 43)
    torch.onnx.export(net, blank, model, input_names=["hands"], output_names=["logits", "similarity"],
                      opset_version=17, dynamo=False)
    onnx.checker.check_model(str(model))
    paths = [""] + [next(r["path"] for r in rows if r["title"] == label) for label in labels[1:]]
    manifest = dict(version="uzsl-v2", status="experimental", labels=labels, paths=paths,
                    source="SHAROIT PLYUS, https://imo-ishora.uz/dictionary",
                    shape=list(blank.shape), fps=8, input="hands", outputs=["logits", "similarity"],
                    sampling="Unmirrored 16:9 padded xy, 24 nearest frames, trim missing edges",
                    order="Wrist x increasing, single hand first. Each slot has 21 xy and a presence bit, missing slots zero",
                    normalization="Wrist relative, x scaled by 16/9, middle MCP scale and first difference in graph",
                    confidence=0.90, similarity=cutoffs, stable=3, neutralMs=375, gapMs=550,
                    reviewGapMs=1100, decisionVersion="time-v3",
                    review=dict(minFrames=6, sparseSimilarity=0.92, minDurationMs=1000,
                                confidence=0.6, similaritySlack=0.06),
                    sha256=sha256(model.read_bytes()).hexdigest(), opset=17)
    (dest / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False)+"\n", encoding="utf8")
    (WORK / "fit.json").write_text(json.dumps(dict(kept=kept, excluded=skipped, training_only=True,
        validation=0, test=0, accepted_correct=int(ok.sum()), seed=SEED), ensure_ascii=False), encoding="utf8")
    # Synthetic interoperability test only. No recorded coordinates leave the workspace.
    with torch.no_grad():
        seq = torch.rand_like(blank)
        seq[..., -1] = 1
        fixtures = []
        for v in [blank, seq]:
            logits, sim = net(v)
            fixtures.append(dict(hands=v.flatten().tolist(), logits=logits[0].tolist(), similarity=sim[0].tolist()))
    raw = np.random.default_rng(SEED).random((41, 2, 43), dtype=np.float32)
    raw[:, :, 42] = 1
    raw[:3] = raw[36:] = raw[13:16] = 0
    raw[20:22, 1] = 0
    sample = dict(raw=raw.flatten().tolist(), expected=prepare(raw).flatten().tolist())
    (WORK / "sampler.json").write_text(json.dumps(sample), encoding="utf8")
    (WORK / "synthetic.json").write_text(json.dumps(fixtures), encoding="utf8")


if __name__ == "__main__":
    os.umask(0o077)
    main()
