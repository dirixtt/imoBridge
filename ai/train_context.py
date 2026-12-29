"""Train a review-only UzSL model with shoulder and face references."""
from hashlib import sha256
import json
import os
from pathlib import Path
import numpy as np
import onnx
import torch
from torch import nn

from train_live import LiveNet
from train_pilot import prepare, STEPS, SEED
from pilot_sources import ROOT
from extract_context import WORK, HAND, POSE


def normalize(pair, anchors):
    """Mirrors packContext for the training canvas at 16:9."""
    aspect = 16 / 9
    if (anchors.shape != (5, 3) or not np.isfinite(anchors).all()
            or (anchors[:, 2] < .5).any() or (anchors < 0).any() or (anchors > 1).any()):
        return None
    nose, a, b, left, right = anchors[:, :2].astype(float)
    dx = abs(left[0]-right[0])*aspect
    dy = (left[1]-right[1])*(1 if left[0] >= right[0] else -1)
    x, y = (2*nose+3*a+3*b)/8
    if dx < .12 or abs(dy) > dx or (left[1]+right[1])/2-y < .04:
        return None
    scale = .5/(dx*dx+dy*dy)
    out = np.zeros_like(pair)
    for i, hand in enumerate(pair):
        if not hand[-1]:
            continue
        px, py = hand[:-1].reshape(21, 2).astype(float).T
        u, v = (px-x)*aspect, py-y
        out[i, :42:2] = .5+(u*dx+v*dy)*scale/aspect
        out[i, 1:42:2] = .34+(v*dx-u*dy)*scale
        out[i, 42] = 1
    return out[np.argsort(np.where(out[:, 42], out[:, 0], np.inf), kind="stable")]


def dataset(labels):
    directory = Path(os.environ["PRIVATE_TRACKS"])
    records = json.loads((ROOT / "private/uzsl-v2/sources.json").read_text())
    inventory = json.loads((ROOT / "private/uzsl-v2/inventory.json").read_text())
    tracks, ids, seen = [], [], set()
    for i, r in enumerate(records):
        if inventory[i]["sha256"] != r["sha256"] or inventory[i]["decoded"] in seen:
            raise ValueError("Recheck duplicate or changed recording")
        seen.add(inventory[i]["decoded"])
        with np.load(directory / f"{i}.npz", allow_pickle=False) as data:
            hands, anchors = data["hands"], data["anchors"]
        # Pose is updated every 250 ms at 8 Hz. Never bridge missing anchors.
        frames = [normalize(row, anchors[j-j%2]) for j,row in enumerate(hands)]
        if any(row is None for row in frames):
            raise ValueError(f"Check missing anchors at clip {i}")
        track = np.stack(frames)
        if prepare(track) is None:
            raise ValueError(f"Check hands at clip {i}")
        visible = np.flatnonzero(track[:, :, 42].max(1))
        tracks.append(track[visible[0]:visible[-1]+1])
        ids.append(labels.index(r["title"]) if r["role"]=="target" else 0)
    if set(ids) != set(range(len(labels))):
        raise ValueError("Class missing")
    return tracks, torch.tensor(ids)


def vary(batch):
    """In-plane translations after normalization model residual pose jitter."""
    n = len(batch)
    t = torch.linspace(0, 1, STEPS)[None, :] ** (.78+.48*torch.rand(n, 1))
    pos = (t*(STEPS-1)).round().long()
    out = batch[torch.arange(n)[:,None], pos].clone()
    xy = out[..., :42].unflatten(-1, (21, 2))
    origin = torch.tensor([.5, .34])
    xy.copy_((xy-origin)*(.85+.30*torch.rand(n,1,1,1,1))+origin)
    xy.add_((torch.rand(n,1,1,1,2)-.5)*.06)
    xy.add_(torch.randn(n,STEPS,1,1,2)*.004)
    xy.add_(torch.randn_like(xy)*.0015)
    xy.mul_(out[...,42:,None])
    return out


class ContextNet(LiveNet):
    """Emphasize hand paths relative to the reference in addition to finger shape."""
    def features(self, hands):
        original = super().features(hands)
        coords = hands[..., :42].unflatten(-1, (21, 2))
        tips = coords[:, :, :, [4, 8, 12, 16, 20]]
        relative = (tips-self.origin)*self.aspect*4*hands[..., 42:, None]
        return torch.cat([original, relative.flatten(2).transpose(1, 2)], 1)

    def __init__(self, classes):
        super().__init__(classes)
        self.register_buffer("origin", torch.tensor([.5, .34]))
        self.temporal[0] = nn.Conv1d(192, 32, 3, padding=1)


def main():
    torch.set_num_threads(1)
    torch.manual_seed(SEED)
    policy = json.loads((ROOT / "packages/recognition/uzsl-model.json").read_text())
    labels = policy["labels"]
    tracks, y = dataset(labels)
    def crop(a,b,k):
        clips = []
        for track in tracks:
            cut = prepare(track[a:len(track)-b:k])
            clips.append(prepare(track) if cut is None else cut)
        return torch.from_numpy(np.stack(clips))
    crops = torch.stack([crop(a,b,k) for k in [1,2] for a in range(4) for b in range(5)])
    indices = torch.arange(len(y))
    def draw():
        return crops[torch.randint(len(crops),(len(y),)),indices]
    net = ContextNet(len(labels))
    opt = torch.optim.AdamW(net.parameters(), lr=.002)
    loss_fn = nn.CrossEntropyLoss(weight=torch.bincount(y).float().rsqrt())
    for epoch in range(360):
        opt.zero_grad()
        scores, _ = net(torch.cat([crops[0], draw(), vary(draw()), vary(draw())]))
        loss = loss_fn(scores,y.repeat(4))
        if not torch.isfinite(loss):
            raise ValueError("Diverged")
        loss.backward()
        opt.step()
    net.eval()
    with torch.no_grad():
        z = nn.functional.normalize(net.embed(crops.flatten(0,1)),dim=-1).view(len(crops),len(y),-1).mean(0)
        means = torch.stack([z[y == i].mean(0) for i in range(len(labels))])
        net.centers.copy_(nn.functional.normalize(means, dim=-1))
        logits, sim = net(crops[0])
        print("In-sample only",len(y), "top1",int((logits.argmax(1)==y).sum()),
              "min target similarity",float(sim[indices,y][y>0].min()))
    model = WORK / "context.onnx"
    blank = torch.zeros(1, STEPS, 2, 43)
    torch.onnx.export(net, blank, model, input_names=["hands"], output_names=["logits","similarity"],
                      opset_version=17, dynamo=False)
    onnx.checker.check_model(str(model))
    policy.update(version="uzsl-context-v1", sha256=sha256(model.read_bytes()).hexdigest(),
                  handDigest=HAND, poseDigest=POSE, poseIntervalMs=250, manualOnly=True,
                  normalization="Pose 0,9,10 weighted 2:3:3 at (0.5,0.34), level shoulders 11,12 spanning half canvas height, min visibility 0.5. Graph adds five fingertip offsets per hand.",
                  sampling="Canonical 16:9 xy at 8 Hz, clip ends sampled by time-v3",
                  similarity=[1.]+[.92]*(len(labels)-1))
    (WORK/"manifest.json").write_text(json.dumps(policy,ensure_ascii=False,indent=2)+"\n")
    fixtures = []
    with torch.no_grad():
        for sample in [blank, torch.rand_like(blank)]:
            sample[...,42] = (sample[...,42]>.25).float()
            sample[...,:42] *= sample[...,42:]
            logits, sim = net(sample)
            fixtures.append(dict(hands=sample.flatten().tolist(),logits=logits[0].tolist(),similarity=sim[0].tolist()))
    (WORK/"synthetic.json").write_text(json.dumps(fixtures))
    print(policy["sha256"])


if __name__ == "__main__":
    os.umask(0o077)
    main()
