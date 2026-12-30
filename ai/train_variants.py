"""Fit regularized UzSL class prototypes on the authorized training inventory.

Keep the temporal network and logits frozen. Never count two forms recorded
for one title as independent validation examples.
"""
from hashlib import sha256
import json
import os

import numpy as np
import onnx
import torch
from torch import nn
from torch.nn.functional import normalize

from pilot_sources import ROOT
from train_context import ContextNet
from train_live import LiveNet
from train_phases import raw_and_context
from train_pilot import SEED, STEPS, prepare

OUT = ROOT / "private/uzsl-variants"
# Only the project's original pinned exports have the initializer layout below.
SOURCES = {
    "model": ("uzsl-v2/model/uzsl-v2.onnx",
              "53be913dd4473c940ae12b420467585d70417cec1ea7b3a65be3ca39e094de8a"),
    "context": ("uzsl-context/context.onnx",
                "37d446e7246ac2e95116665a3f5a91c95fcb17aadc237580689bad7460786834"),
}
FLOOR = 0.945


def load_frozen(kind, classes):
    file, digest = SOURCES[kind]
    data = (ROOT / "private" / file).read_bytes()
    if sha256(data).hexdigest() != digest:
        raise ValueError("Unexpected parent model")
    net = (LiveNet if kind == "model" else ContextNet)(classes)
    initializers = onnx.load_model_from_string(data).graph.initializer
    weights = {a.name: torch.from_numpy(onnx.numpy_helper.to_array(a).copy())
               for a in initializers}
    (matrix,) = [v for k, v in weights.items() if k.startswith("onnx::MatMul")]
    weights["centers"] = matrix.T
    net.load_state_dict({key: weights[key] for key in net.state_dict()})
    return net.eval().requires_grad_(False)


def fit_centers(centers, embeddings, labels):
    """Keep one shared center unless it poorly represents two distinct forms."""
    first, second = centers.clone(), centers.clone()
    variants = []
    for i in range(1, len(centers)):
        samples = embeddings[labels == i]
        if len(samples) == 1:
            continue
        if len(samples) != 2:
            raise ValueError("Review the inventory before fitting new variants")
        if (normalize(samples, dim=-1) @ centers[i]).min() >= FLOOR:
            continue
        # Shrink each recording's average toward the original common direction.
        first[i], second[i] = normalize(samples + centers[i], dim=-1).unbind()
        variants.append(i)
    return first, second, variants


class VariantNet(nn.Module):
    def __init__(self, net, first, second):
        super().__init__()
        self.net = net
        self.register_buffer("first", first)
        self.register_buffer("second", second)

    def forward(self, hands):
        z = self.net.embed(hands)
        unit = normalize(z, dim=-1)
        similarity = torch.maximum(unit @ self.first.T, unit @ self.second.T)
        return self.net.temporal[-1](z), similarity


@torch.no_grad()
def fit(kind, tracks, ids, labels):
    def crop(track, a, b, stride):
        cut = prepare(track[a:len(track)-b:stride])
        return prepare(track) if cut is None else cut

    net = load_frozen(kind, len(labels))
    # Average 40 training views per source, then weight every source equally.
    crops = np.stack([
        np.stack([crop(t.numpy(), a, b, stride) for t in tracks])
        for stride in (1, 2) for a in range(4) for b in range(5)
    ])
    z = net.embed(torch.from_numpy(crops).flatten(0, 1))
    means = normalize(z, dim=-1).view(len(crops), len(ids), -1).mean(0)
    first, second, variants = fit_centers(net.centers, means, ids)
    model = VariantNet(net, first, second).eval()
    contract = json.loads((ROOT / f"packages/recognition/uzsl-{kind}.json").read_text())
    # This export has fixed axes. Only export_batch publishes a dynamic axis.
    contract.pop("batchAxis", None)
    contract.pop("maxBatch", None)
    if contract["labels"] != labels or len(ids) != len(tracks):
        raise ValueError("Label mismatch")
    dest = OUT / f"{kind}.onnx"
    blank = torch.zeros(1, STEPS, 2, 43)
    torch.onnx.export(model, blank, dest, input_names=["hands"],
                      output_names=["logits", "similarity"], opset_version=17, dynamo=False)
    onnx.checker.check_model(str(dest))
    # Do not expand automatic acceptance with the broader representation.
    for i in variants:
        contract["similarity"][i] = max(FLOOR, contract["similarity"][i])
    contract.update(
        version="uzsl-v3" if kind == "model" else "uzsl-context-v2",
        sha256=sha256(dest.read_bytes()).hexdigest(),
        prototypePolicy="Paired centers regularized toward the pooled center, max cosine",
        pairedLabels=[labels[i] for i in variants],
    )
    (OUT / f"uzsl-{kind}.json").write_text(
        json.dumps(contract, ensure_ascii=False, indent=2) + "\n"
    )
    fixtures = []
    for sample in (blank, torch.rand_like(blank)):
        sample[..., 42] = (sample[..., 42] > 0.25).float()
        sample[..., :42] *= sample[..., 42:]
        logits, sim = model(sample)
        old, old_sim = net(sample)
        torch.testing.assert_close(logits, old)
        shared = [i for i in range(len(labels)) if i not in variants]
        torch.testing.assert_close(sim[:, shared], old_sim[:, shared])
        fixtures.append(dict(hands=sample.flatten().tolist(), logits=logits[0].tolist(),
                             similarity=sim[0].tolist()))
    (OUT / f"{kind}-synthetic.json").write_text(json.dumps(fixtures))
    print(kind, len(tracks), "training clips, paired titles", contract["pairedLabels"])


def main():
    torch.set_num_threads(1)
    torch.manual_seed(SEED)
    OUT.mkdir(mode=0o700, exist_ok=True)
    labels = json.loads((ROOT / "packages/recognition/uzsl-model.json").read_text())["labels"]
    tracks, ids = raw_and_context(labels)
    if len(tracks) != 70 or not torch.equal(ids[:35], ids[35:]):
        raise ValueError("Expected both representations of the same 35 training clips")
    fit("model", tracks[:35], ids[:35], labels)
    fit("context", tracks[35:], ids[35:], labels)


if __name__ == "__main__":
    os.umask(0o077)
    main()
