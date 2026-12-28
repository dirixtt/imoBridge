import test from "node:test";
import assert from "node:assert/strict";
import { packContext } from "../packages/recognition/context.ts";
import { resolveTitle } from "../packages/recognition/live.ts";
import context from "../packages/recognition/uzsl-context.json" with { type: "json" };
import legacy from "../packages/recognition/uzsl-model.json" with { type: "json" };

const points = [
  [0.5, 0.2],
  [0.48, 0.25],
  [0.52, 0.25],
  [0.65, 0.4],
  [0.35, 0.4],
].map(([x, y]) => ({ x, y, visibility: 1 }));
const hand = Array.from({ length: 21 }, (_, i) => ({
  x: 0.5 + i * 0.002,
  y: 0.24 + i * 0.001,
  z: 0,
}));
test("synthetic location is invariant to phone aspect, scale, tilt and framing", () => {
  const base = packContext([hand], 1, points);
  const a = 0.19,
    s = 0.82,
    ratio = 9 / 16;
  function transform(p) {
    const u = p.x - 0.5,
      v = p.y - 0.5;
    return {
      ...p,
      x: 0.56 + (s * (Math.cos(a) * u - Math.sin(a) * v)) / ratio,
      y: 0.47 + s * (Math.sin(a) * u + Math.cos(a) * v),
    };
  }
  const portrait = packContext(
    [hand.map(transform)],
    ratio,
    points.map(transform),
  );
  assert.equal(base[42], 1);
  assert.ok(base.slice(43).every((x) => x === 0));
  assert.deepEqual(portrait, base);
  const lower = packContext(
    [hand.map((p) => ({ ...p, y: p.y + 0.2 }))],
    1,
    points,
  );
  assert.ok(lower[1] - base[1] > 0.3);
});
test("lost or degenerate landmarks are distinct from visible neutral", () => {
  for (const anchors of [
    undefined,
    [],
    points.map((p) => ({ ...p, visibility: 0.3 })),
    points.map((p) => ({ ...p, x: 0.4 })),
    points.map((p) => ({ ...p, y: NaN })),
  ])
    assert.equal(packContext([hand], 1, anchors), null);
  assert.deepEqual(packContext([], 1, points), new Float32Array(86));
});
test("context retains the dictionary but can never auto-insert", () => {
  assert.deepEqual(context.labels, legacy.labels);
  assert.deepEqual(context.paths, legacy.paths);
  assert.notEqual(context.sha256, legacy.sha256);
  const result = {
    logits: context.labels.map((_, i) => (i === 1 ? 30 : 0)),
    similarity: context.labels.map(() => 1),
  };
  assert.deepEqual(resolveTitle(Array(3).fill(result), context, false), {
    suggestion: "Salomlashish",
  });
});
