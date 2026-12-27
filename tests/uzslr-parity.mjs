// Synthetic fixture only. Compare 32 * 708 features, not model predictions.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import assert from "node:assert/strict";

const rows = Array.from({ length: 32 }, (_, t) => {
  const row = Array.from(
    { length: 1662 },
    (_, i) => ((i * 13 + t * (i % 29) + 37) % 1009) / 1009,
  );
  if (t === 9) row.fill(0, 1536, 1599);
  if (t === 11) row.fill(0, 1599);
  if (t === 13) row.fill(0, 0, 1404);
  return row;
});
const expected = JSON.parse(
  execFileSync(
    process.env.PYTHON || "python",
    [
      "-c",
      [
        "from ai.uzslr_reference import prepare",
        "import sys,json",
        "features,mask=prepare(json.load(sys.stdin))",
        "print(json.dumps([features.flatten().tolist(),mask.astype(int).flatten().tolist()]))",
      ].join("\n"),
    ],
    { input: JSON.stringify(rows), encoding: "utf8", maxBuffer: 2048 * 1024 },
  ),
);
const { outputText } = ts.transpileModule(
  readFileSync("packages/recognition/uzslr.ts", "utf8"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  },
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  const page = await browser.newPage();
  const [actual, valid] = await page.evaluate(
    async ({ source, packed }) => {
      const url = URL.createObjectURL(
        new Blob([source], { type: "text/javascript" }),
      );
      const { prepareUzWindow } = await import(url);
      URL.revokeObjectURL(url);
      function points(v, offset, n) {
        const group = Array.from({ length: n }, (_, i) => ({
          x: v[offset + 3 * i],
          y: v[offset + 3 * i + 1],
          z: v[offset + 3 * i + 2],
        }));
        return group.every((p) => !p.x && !p.y && !p.z) ? null : group;
      }
      const frames = packed.map((v) => ({
        face: points(v, 0, 468),
        right: points(v, 1536, 21),
        left: points(v, 1599, 21),
      }));
      const { features, mask } = prepareUzWindow(frames);
      return [Array.from(features), Array.from(mask)];
    },
    { source: outputText, packed: rows },
  );
  assert.deepEqual(valid, expected[1]);
  assert.equal(actual.length, 32 * 708);
  assert.equal(expected[0].length, actual.length);
  const max = actual.reduce(
    (error, v, i) => Math.max(error, Math.abs(expected[0][i] - v)),
    0,
  );
  assert.ok(max <= 1e-5, "Preprocessing mismatch: " + max);
  console.log({
    chromium: browser.version(),
    values: actual.length,
    mask: valid.length,
    maxAbsoluteError: max,
  });
} finally {
  await browser.close();
}
