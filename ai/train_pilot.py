"""Fit a motion baseline on isolated private clips. There is no evaluation split."""
from collections import Counter
from hashlib import sha256
import json
import os

import numpy as np
import onnx
import torch
from torch import nn
from pilot_sources import WORK

STEPS = 24
SEED = 2317
BACKGROUND = "__other__"


def prepare(track):
    """Trim undetected edges and take 24 nearest samples across the whole clip."""
    if track.ndim != 3 or track.shape[1:] != (2, 43) or not np.isfinite(track).all():
        raise ValueError("Invalid track")
    if not np.isin(track[:, :, -1], (0, 1)).all():
        raise ValueError("Invalid mask")
    seen = np.flatnonzero(track[:, :, 42].max(axis=1) > 0)
    if len(seen) < 8 or len(seen) / len(track) < 0.20:
        return None
    return track[np.floor(np.linspace(seen[0], seen[-1], STEPS) + 0.5).astype(int)]


class MotionBaseline(nn.Module):
    def __init__(self, count):
        super().__init__()
        self.register_buffer("aspect", torch.tensor([16 / 9, 1.0]))
        self.temporal = nn.Sequential(
            nn.Conv1d(172, 32, 3, padding=1), nn.ReLU(),
            nn.Conv1d(32, 24, 3, padding=1), nn.ReLU(),
            nn.AvgPool1d(6), nn.Flatten(), nn.Linear(96, count),
        )

    def features(self, hands):
        mask = hands[:, :, :, 42:43]
        xy = hands[:, :, :, :42].reshape(-1, STEPS, 2, 21, 2) * self.aspect
        wrist = xy[:, :, :, :1, :]
        rel = xy - wrist
        # Normalize finger geometry by distance from wrist to middle MCP.
        scale = torch.sqrt((rel[:, :, :, 9:10, :] ** 2).sum(-1, keepdim=True)).clamp(min=0.025)
        shape = (rel[:, :, :, 1:, :] / scale).clamp(-4, 4).flatten(3)
        center = (wrist.squeeze(3) - self.aspect * 0.5) * 2
        features = torch.cat([shape * mask, center * mask, mask], -1).flatten(2)
        delta = features - torch.cat(
            [features[:, :1], features[:, :-1]], 1)
        return torch.cat([features, delta], -1).transpose(1, 2)

    def forward(self, hands):
        return self.temporal(self.features(hands))


def dataset():
    rows = json.loads((WORK / "inventory.json").read_text(encoding="utf8"))
    kept, clips, labels, excluded, seen = [], [], [BACKGROUND], [], {}
    for row in rows:
        label = BACKGROUND if row["role"] == "other" else row["title"]
        key = row["decoded"]
        if key in seen:
            if seen[key] != label:
                raise ValueError("Conflicting labels for one decoded video")
            excluded.append([row["entry"], "duplicate"])
            continue
        seen[key] = label
        sequence = prepare(np.load(WORK / "landmarks" / (row["sha256"] + ".npy"), allow_pickle=False))
        if sequence is None:
            excluded.append([row["entry"], "insufficient hands"])
            continue
        if label not in labels:
            labels.append(label)
        kept.append([row["entry"], row["video"], label])
        clips.append(sequence)
    if len(labels) < 3 or not any(x[2] == BACKGROUND for x in kept):
        raise ValueError("Insufficient training classes or distractors")
    x = torch.from_numpy(np.stack(clips))
    y = torch.tensor([labels.index(row[2]) for row in kept])
    return x, y, labels, kept, excluded


def fit(x, y, classes):
    torch.manual_seed(SEED)
    model = MotionBaseline(classes)
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.003)
    criterion = nn.CrossEntropyLoss(weight=1 / torch.bincount(y).float())
    initial = float(criterion(model(x), y).detach())
    for _ in range(100):
        optimizer.zero_grad()
        loss = criterion(model(x), y)
        if not torch.isfinite(loss):
            raise ValueError("Invalid loss")
        loss.backward()
        optimizer.step()
    model.eval()
    with torch.no_grad():
        logits = model(x)
        end = float(criterion(logits, y))
    if end >= initial:
        raise ValueError("Training did not reduce loss")
    return model, initial, end, int((logits.argmax(dim=1) == y).sum())


def main():
    torch.set_num_threads(1)
    x, y, labels, kept, excluded = dataset()
    model, initial, end, matched = fit(x, y, len(labels))
    output = WORK / "model"
    output.mkdir(mode=0o700, exist_ok=True)
    path = output / "pilot.onnx"
    blank = torch.zeros(1, STEPS, 2, 43)
    torch.onnx.export(model, blank, path, input_names=["hands"], output_names=["logits"],
                      opset_version=17, dynamo=False)
    onnx.checker.check_model(str(path))
    manifest = dict(version="imobridge-poses-pilot-0.1", status="training-only", live=False,
                    source="SHAROIT PLYUS, imo-ishora.uz", labels=labels, steps=STEPS,
                    input="hands", shape=list(blank.shape), output="logits", fps=8,
                    sample="512x288 padded, unmirrored, trim absent edges, nearest half-up",
                    order="screen x ascending by wrist per frame, one hand occupies slot 0",
                    layout="21 MediaPipe xy then 1 presence flag, absent hand all zeros",
                    normalization="wrist-relative xy, aspect 16:9, middle MCP scale, first difference in graph",
                    thresholds=None,sha256=sha256(path.read_bytes()).hexdigest(),opset=17)
    (output / "manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding="utf8")
    report = dict(training_records=kept, excluded=excluded, counts=Counter(r[2] for r in kept),
                  signer_count=None, validation_clips=0, test_clips=0, seed=SEED,
                  steps=100, loss_before=initial, loss_after=end, training_matches=matched,
                  parameters=sum(p.numel() for p in model.parameters()), bytes=path.stat().st_size)
    (WORK / "fit.json").write_text(json.dumps(report, ensure_ascii=False,indent=2),encoding="utf8")
    # Explicit synthetic parity fixtures. No participant coordinates are exported.
    with torch.no_grad():
        generator = torch.Generator().manual_seed(843)
        sample = torch.rand(blank.shape,generator=generator)
        sample[:, :, :, -1] = 1
        sample[:, :9, 1] = 0
        reference = [dict(hands=v.flatten().tolist(), logits=model(v)[0].tolist()) for v in (blank,sample)]
    # Check trimming and temporal interpolation independently in Chromium.
    raw = np.random.default_rng(SEED).random((41, 2, 43), dtype=np.float32)
    raw[:, :, 42] = 1
    raw[:3] = 0
    raw[36:] = 0
    raw[13:16] = 0
    raw[20:22, 1] = 0
    reference.append(dict(raw=raw.flatten().tolist(), expected=prepare(raw).flatten().tolist()))
    (WORK / "synthetic-parity.json").write_text(json.dumps(reference),encoding="utf8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    os.umask(0o077)
    main()
