import test from "node:test";
import assert from "node:assert/strict";
import { handOverlay } from "../packages/vision/overlay.ts";

// Synthetic landmarks. No device or recordings.
test("overlay batches both hands and catches slow movement since the last paint", () => {
  const hand = (x) => Array.from({ length: 21 }, () => ({ x, y: 0.4, z: 0 }));
  let clears = 0,
    dots = 0,
    strokes = 0;
  const context = {
    clearRect() {
      clears++;
    },
    arc() {
      dots++;
    },
    stroke() {
      strokes++;
    },
    moveTo() {},
    lineTo() {},
    beginPath() {},
    fill() {},
  };
  const canvas = { width: 640, height: 480, getContext: () => context };
  const draw = handOverlay();
  draw(canvas, [hand(0.1), hand(0.6)]);
  assert.deepEqual([clears, dots, strokes], [1, 42, 4]);
  draw(canvas, [hand(0.101), hand(0.6)]);
  assert.equal(clears, 1);
  draw(canvas, [hand(0.102), hand(0.6)]);
  assert.equal(clears, 2);
  draw(canvas, [null, hand(0.6)]);
  assert.equal(clears, 3);
  draw(canvas, [null, null]);
  draw(canvas, [null, null]);
  assert.equal(clears, 4);
  draw(null, [hand(0.2)]);
  draw(canvas, [hand(0.2)]);
  draw({ ...canvas }, [hand(0.2)]);
  assert.equal(clears, 6);
});
