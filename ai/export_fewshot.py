"""Build the browser classifier from both encoders and one dictionary entry per word.

Needs private/encoder/plain.pt and fingers.pt, the v3 inventory and its landmark arrays.
Words are compared with the dictionary views by cosine similarity, so adding
another recording of a word never requires training the encoder again.
"""
from hashlib import sha256
import json
import os
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper
import torch
import torch.nn.functional as F
from torch import nn

from dictionary_signs import views
from pilot_sources import INVENTORY, ROOT
from sign_encoder import STEPS, SignEncoder

PACKAGE = ROOT / "packages/recognition"
SCALE = 16
REJECT = 0.45


class Pair(nn.Module):
    """Both encoders side by side. Their mistakes differ, so the mean cosine is
    steadier than either one."""

    def __init__(self):
        super().__init__()
        self.parts = nn.ModuleList()
        for name in ("plain", "fingers"):
            part = SignEncoder(angles=name == "fingers")
            part.load_state_dict(torch.load(ROOT / f"private/encoder/{name}.pt", weights_only=True))
            self.parts.append(part)

    def forward(self, hands):
        return torch.cat([part(hands) for part in self.parts], -1) / len(self.parts) ** 0.5


class FewShot(nn.Module):
    def __init__(self, encoder, centers):
        super().__init__()
        self.encoder = encoder
        self.words, self.count = centers.shape[:2]
        self.register_buffer("centers", centers.flatten(0, 1))

    def forward(self, hands):
        cosine = self.encoder(hands) @ self.centers.T
        best = cosine.reshape(-1, self.words, self.count).amax(-1)
        # Class zero is a constant, so an unfamiliar movement can win as other.
        similarity = torch.cat([torch.full_like(best[:, :1], REJECT), best], 1)
        return similarity * SCALE, similarity


def halve(path):
    """Store weights as float16 and cast on load. Inference stays float32."""
    model = onnx.load(path)
    graph, casts = model.graph, []
    for tensor in list(graph.initializer):
        if tensor.data_type != TensorProto.FLOAT or np.prod(tensor.dims) < 256:
            continue
        small = numpy_helper.from_array(numpy_helper.to_array(tensor).astype(np.float16), tensor.name + "_half")
        casts.append(helper.make_node("Cast", [small.name], [tensor.name], to=TensorProto.FLOAT))
        graph.initializer.remove(tensor)
        graph.initializer.append(small)
    nodes = casts + list(graph.node)
    del graph.node[:]
    graph.node.extend(nodes)
    onnx.checker.check_model(model)
    onnx.save(model, path)


def references(encoder, records, labels):
    """Mean vectors of every dictionary recording, by word."""
    tracks = Path(os.environ["PRIVATE_TRACKS"])
    found = {label: [] for label in labels}
    with torch.no_grad():
        for i, record in enumerate(records):
            if record["role"] != "target":
                continue
            with np.load(tracks / f"{i}.npz", allow_pickle=False) as data:
                groups = views(data["hands"], data["anchors"])
            found[record["title"]] += [F.normalize(encoder(torch.from_numpy(g)).mean(0), dim=0) for g in groups]
    return found


def main():
    encoder = Pair().eval()
    policy = json.loads((PACKAGE / "uzsl-model.json").read_text())
    labels, paths = policy["labels"], policy["paths"]
    records = json.loads(INVENTORY.read_text(encoding="utf8"))
    # Keep released class numbers and append new words.
    for record in records:
        if record["role"] == "target" and record["title"] not in labels:
            labels.append(record["title"])
            paths.append(record["path"])
    found = references(encoder, records, labels[1:])
    with torch.no_grad():
        most = max(map(len, found.values()))
        # Repeat a word's own views to fill the fixed shape.
        centers = torch.stack([torch.stack([v[k % len(v)] for k in range(most)]) for v in found.values()])
        model = FewShot(encoder, centers).eval()
        close = centers.flatten(0, 1) @ centers.flatten(0, 1).T
    out = ROOT / "private/encoder/uzsl-v7.onnx"
    torch.onnx.export(model, torch.zeros(2, STEPS, 2, 43), out, input_names=["hands"],
                      output_names=["logits", "similarity"], opset_version=17, dynamo=False,
                      dynamic_axes={k: {0: "batch"} for k in ("hands", "logits", "similarity")})
    halve(out)
    digest = sha256(out.read_bytes()).hexdigest()
    (PACKAGE / "uzsl-v7.bin").write_bytes(out.read_bytes())
    gates = json.loads((ROOT / "ai/fewshot_gates.json").read_text())
    for name in ("model", "context"):
        file = PACKAGE / f"uzsl-{name}.json"
        contract = json.loads(file.read_text())
        for old in ("prototypePolicy", "pairedLabels"):
            contract.pop(old, None)
        contract.update(
            labels=labels, paths=paths,
            version="uzsl-v7-fewshot" + ("-context" if name == "context" else ""),
            source="SHAROIT PLYUS, https://imo-ishora.uz/dictionary. Encoder pretrained on Slovo, "
                   "https://github.com/hukenovs/slovo",
            sampling="One performance of a sign, 24 nearest frames over time",
            sha256=digest, similarity=[1.0] + [gates["similarity"]] * (len(labels) - 1),
            confidence=gates["confidence"], streamSimilarity=gates["stream"],
            phrase=gates["phrase"],
            decisionVersion="fewshot-v2", review=gates["review"])
        if name == "model":
            contract["normalization"] = "Wrist-relative shape, clip-centred path in palm units, in graph"
        file.write_text(json.dumps(contract, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
    names = [w for w in labels[1:] for _ in range(most)]
    pairs = sorted({(round(float(close[i, j]), 2), *sorted((names[i], names[j]))) for i in range(len(names))
                    for j in range(i) if names[i] != names[j]}, reverse=True)
    print(digest, out.stat().st_size, "bytes", most, "views per word. Closest words:", pairs[:8])


if __name__ == "__main__":
    main()
