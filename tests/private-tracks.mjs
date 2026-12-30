// Private offline replay helpers. Never emit or persist source observations.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-web";
import { packContext } from "../packages/recognition/context.ts";
import { packHands } from "../packages/recognition/live.ts";
import baseline from "../packages/recognition/uzsl-model.json" with { type: "json" };

if (process.env.PRIVATE_DIAGNOSTIC !== "1" || !process.env.PRIVATE_TRACKS)
  throw Error("Private clip directory and opt-in required");

const records = JSON.parse(
  execFileSync(
    ".venv/bin/python",
    [
      "-c",
      `
import numpy as np,json,os
records=json.load(open("private/uzsl-v2/sources.json"))
inventory=json.load(open("private/uzsl-v2/inventory.json"))
assert len(records) == len(inventory) == 35 and len({r["decoded"] for r in inventory}) == 35
data=[]
for i,r in enumerate(records):
 assert inventory[i]["sha256"] == r["sha256"]
 with np.load(os.path.join(os.environ["PRIVATE_TRACKS"],f"{i}.npz"),allow_pickle=False) as d:
  data.append([r["title"] if r["role"]=="target" else None,d["hands"].tolist(),d["anchors"].tolist()])
print(json.dumps(data,allow_nan=False))
`,
    ],
    { maxBuffer: 16e6 },
  ),
);
assert.equal(records.filter(([label]) => label).length, 22);
ort.env.wasm.numThreads = 1;

function load(digest) {
  const bytes = readFileSync("apps/web/public/uzsl/" + digest + ".onnx");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), digest);
  return ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] });
}

function pack(policy, pairs, refs) {
  const rows = pairs.map((pair, i) => {
    const hands = pair
      .filter((slot) => slot[42])
      .map((slot) =>
        Array.from({ length: 21 }, (_, j) => ({
          x: slot[2 * j],
          y: slot[2 * j + 1],
          z: 0,
        })),
      );
    if (policy === baseline) return packHands(hands, 16 / 9);
    const anchors = refs[i - (i % 2)].map(([x, y, visibility]) => ({
      x,
      y,
      visibility,
    }));
    return packContext(hands, 16 / 9, anchors);
  });
  assert.ok(rows.every(Boolean));
  const visible = (row) => row[42] || row[85];
  assert.ok(rows.some(visible));
  return rows.slice(rows.findIndex(visible), rows.findLastIndex(visible) + 1);
}

export { load, pack, records };
