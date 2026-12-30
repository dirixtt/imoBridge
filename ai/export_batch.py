"""Expose independent windows on axis zero of the two approved UzSL graphs.

Only the pinned graphs below use batch-independent operators throughout with
an inferred leading dimension on Reshape. Never apply this to arbitrary ONNX.
"""
from hashlib import sha256
import json
import os
from pathlib import Path

import onnx

ROOT = Path(__file__).resolve().parents[1]
SOURCES = {
    "model": ("uzsl-v3", "817a9d1829c1970c3f3e5171f210fc1d8ffb37e40285c18596fd5ca69311ec5e"),
    "context": ("uzsl-context-v2", "5a7514a923104d0045593956abe907d40182142028eef51aa6650eb23b0d8df3"),
}


def export(kind, version, digest):
    source = ROOT / "private/uzsl-variants" / f"{kind}.onnx"
    data = source.read_bytes()
    if sha256(data).hexdigest() != digest:
        raise ValueError("Expected the original approved single-window graph")
    model = onnx.load_model_from_string(data)
    for value in [*model.graph.input, *model.graph.output]:
        axis = value.type.tensor_type.shape.dim[0]
        if axis.dim_value != 1:
            raise ValueError("Unexpected batch dimension")
        axis.dim_param = "windows"
    onnx.checker.check_model(model)
    out = ROOT / "private/uzsl-batch"
    out.mkdir(mode=0o700, exist_ok=True)
    data = model.SerializeToString()
    contract = f"uzsl-{kind}.json"
    policy = json.loads((ROOT / "packages/recognition" / contract).read_text())
    if policy["sha256"] not in (digest, sha256(data).hexdigest()):
        raise ValueError("Release and contract mismatch")
    policy.update(version=version + "-batch1", sha256=sha256(data).hexdigest(),
                  maxBatch=16, batchAxis=0)
    (out / f"{kind}.onnx").write_bytes(data)
    (out / contract).write_text(json.dumps(policy, ensure_ascii=False, indent=2) + "\n")
    print(policy["version"], policy["sha256"])


if __name__ == "__main__":
    os.umask(0o077)
    for key, (name, sha) in SOURCES.items():
        export(key, name, sha)
