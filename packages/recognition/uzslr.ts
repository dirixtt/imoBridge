// Compatibility target: akkomron/uzslr-isolated-dynamic, inferencing/.
// See docs/uzslr.md for input orientation, model provenance and limits.
// Accept only the selected landmark groups. Pose and iris points never enter x.
import type { Point } from "./index";

export type UzFrame = {
  face: readonly Point[] | null;
  left: readonly Point[] | null;
  right: readonly Point[] | null;
};
const lips = [
  0, 61, 185, 40, 39, 37, 267, 269, 270, 409, 291, 146, 91, 181, 84, 17, 314,
  405, 321, 375, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 95, 88, 178, 87,
  14, 317, 402, 318, 324, 308,
];
const hands = Array.from({ length: 21 }, (_, i) => i);
const faceEnd = [
  1, 2, 98, 327, 33, 7, 163, 144, 145, 153, 154, 155, 133, 246, 161, 160, 159,
  158, 157, 173, 263, 249, 390, 373, 374, 380, 381, 382, 362, 466, 388, 387,
  386, 385, 384, 398,
];
const nodes = lips.length + 2 * hands.length + faceEnd.length;
const stride = nodes * 2;
const frames = 32;

export const uzInput = {
  version: "uzslr-23c8bdc-preprocess-v1",
  shape: [1, frames, 3 * stride],
  maskShape: [1, frames],
  classes: 50,
} as const;

function select(frame: UzFrame, target: Float32Array, start: number) {
  if (frame.face && ![468, 478].includes(frame.face.length))
    throw Error("Expected 468 or 478 face landmarks");
  for (const hand of [frame.left, frame.right]) {
    if (hand && hand.length !== 21) throw Error("Expected 21 hand landmarks");
  }
  let offset = start;
  function append(points: readonly Point[] | null, indices: number[]) {
    for (const i of indices) {
      if (points === null) {
        offset += 2;
        continue;
      }
      const point = points[i];
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y))
        throw Error("Invalid landmark");
      target[offset++] = point.x;
      target[offset++] = point.y;
    }
  }
  append(frame.face, lips);
  append(frame.left, hands);
  append(frame.right, hands);
  append(frame.face, faceEnd);
}

// Inputs are anatomically named groups from reference-oriented frames.
// Never substitute hand track slots for left/right. null means absent group.
export function prepareUzWindow(window: readonly UzFrame[]) {
  if (window.length !== frames) throw Error("Expected 32 complete frames");
  const xy = new Float32Array(frames * stride);
  for (let t = 0; t < frames; t++) select(window[t], xy, t * stride);
  for (const axis of [0, 1]) {
    let center = 0,
      mean = 0,
      squares = 0;
    for (let t = 0; t < frames; t++)
      center += xy[t * stride + lips.indexOf(17) * 2 + axis];
    center /= frames;
    // Per-axis population standard deviation, pooled over space and time.
    for (let i = axis; i < xy.length; i += 2) mean += xy[i];
    mean /= frames * nodes;
    for (let i = axis; i < xy.length; i += 2) squares += (xy[i] - mean) ** 2;
    const scale = Math.max(1e-6, Math.sqrt(squares / (frames * nodes)));
    for (let i = axis; i < xy.length; i += 2) xy[i] = (xy[i] - center) / scale;
  }
  const features = new Float32Array(frames * stride * 3);
  for (let i = 0; i < xy.length; i++) {
    const row = Math.floor(i / stride);
    const dest = row * stride * 3 + (i % stride);
    features[dest] = xy[i];
    if (row > 0) features[dest + stride] = xy[i] - xy[i - stride];
    if (row + 2 < frames)
      features[dest + 2 * stride] = xy[i + 2 * stride] - xy[i];
  }
  if (!features.every(Number.isFinite)) throw Error("Invalid model input");
  return { features, mask: new Uint8Array(frames).fill(1) };
}

// Explicitly separate absent-group zero filling from the capture policy.
export class UzWindow {
  private samples: UzFrame[] = [];
  private missing = 0;
  private last = -Infinity;
  reset() {
    this.samples = [];
    this.missing = 0;
    this.last = -Infinity;
  }
  push(time: number, frame: UzFrame) {
    if (!Number.isFinite(time)) {
      this.reset();
      return null;
    }
    if (time <= this.last || time - this.last > 800) this.reset();
    this.last = time;
    if (frame.left && frame.right) this.missing = 0;
    else if (!this.samples.length || ++this.missing > 5) {
      this.reset();
      return null;
    }
    this.samples.push(frame);
    if (this.samples.length > frames) this.samples.shift();
    if (
      this.samples.length !== frames ||
      !this.samples.some((sample) => sample.face)
    )
      return null;
    return prepareUzWindow(this.samples);
  }
}
