import type { Point } from "./index";
import { pilotWidth, preparePilot } from "./pilot.ts";

export type Policy = {
  labels: string[];
  similarity: number[];
  confidence: number;
  stable: number;
  fps: number;
  neutralMs: number;
  gapMs: number;
};
export type Output = { logits: number[]; similarity: number[] };

// Only the image presented to the user is mirrored. Recreate the 16:9
// training canvas without stretching the coordinates of a phone camera.
export function packHands(hands: Point[][], aspect: number) {
  const row = new Float32Array(pilotWidth);
  if (!Number.isFinite(aspect) || aspect <= 0) return row;
  const sx = Math.min(1, (aspect * 9) / 16);
  const sy = Math.min(1, 16 / (9 * aspect));
  hands
    .filter(
      (h) =>
        h.length === 21 &&
        h.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)),
    )
    .sort((a, b) => a[0].x - b[0].x)
    .slice(0, 2)
    .forEach((hand, slot) => {
      const pos = slot * 43;
      hand.forEach((p, i) => {
        row[pos + 2 * i] = (p.x - 0.5) * sx + 0.5;
        row[pos + 2 * i + 1] = (p.y - 0.5) * sy + 0.5;
      });
      row[pos + 42] = 1;
    });
  return row;
}

export function agreedLabel(results: Output[], policy: Policy) {
  if (results.length !== policy.stable) return null;
  let winner = -1;
  for (const { logits, similarity } of results) {
    if (
      logits.length !== policy.labels.length ||
      similarity.length !== logits.length ||
      !logits.every(Number.isFinite) ||
      !similarity.every(Number.isFinite)
    )
      return null;
    const max = Math.max(...logits);
    const id = logits.indexOf(max);
    const probability = 1 / logits.reduce((s, v) => s + Math.exp(v - max), 0);
    if (
      id === 0 ||
      (winner !== -1 && winner !== id) ||
      probability < policy.confidence ||
      !(similarity[id] >= policy.similarity[id])
    )
      return null;
    winner = id;
  }
  return policy.labels[winner] ?? null;
}

function difference(a: Float32Array, b: Float32Array) {
  let sum = 0,
    count = 0;
  for (const i of [0, 43]) {
    if (!a[i + 42] || !b[i + 42]) continue;
    for (let k = i; k < i + 42; k += 2) {
      sum += Math.hypot(((a[k] - b[k]) * 16) / 9, a[k + 1] - b[k + 1]);
      count++;
    }
  }
  return count ? sum / count : 0;
}

export type Segment =
  "ready" | "collecting" | "release" | "unknown" | Float32Array[];
export class IsolatedSigns {
  private rows: Float32Array[] = [];
  private last = -Infinity;
  private next = -Infinity;
  private emptySince = -Infinity;
  private locked = false;
  private policy: Policy;
  constructor(policy: Policy) {
    this.policy = policy;
  }

  reset() {
    this.rows = [];
    this.last = this.next = this.emptySince = -Infinity;
    this.locked = false;
  }

  push(time: number, row: Float32Array): Segment | null {
    if (
      !Number.isFinite(time) ||
      row.length !== pilotWidth ||
      !row.every(Number.isFinite)
    ) {
      this.reset();
      return "ready";
    }
    if (time <= this.last || time - this.last > this.policy.gapMs) this.reset();
    this.last = time;
    if (time < this.next) return null;
    const period = 1000 / this.policy.fps;
    this.next = Math.max(time, this.next + period / 2) + period / 2;
    const present = !!(row[42] || row[85]);
    if (!present) {
      if (this.emptySince === -Infinity) this.emptySince = time;
      if (time - this.emptySince < this.policy.neutralMs) {
        if (this.rows.length) this.rows.push(row);
        return null;
      }
      if (this.locked) {
        this.locked = false;
        return "ready";
      }
      if (!this.rows.length) return null;
      while (
        this.rows.length &&
        !this.rows.at(-1)![42] &&
        !this.rows.at(-1)![85]
      )
        this.rows.pop();
      return this.finish();
    }
    this.emptySince = -Infinity;
    if (this.locked) return null;
    this.rows.push(row);
    if (this.rows.length > this.policy.fps * 12) {
      this.rows = [];
      this.locked = true;
      return "release";
    }
    return this.rows.length === 1 ? "collecting" : null;
  }

  private finish(): Segment {
    const rows = this.rows;
    this.rows = [];
    // Reject a still hand and isolated jumps. Compare three adjacent endings.
    const motion = rows
      .slice(1)
      .filter((r, i) => difference(r, rows[i]) > 0.012).length;
    if (
      motion < 3 ||
      rows.filter((r) => r[42] || r[85]).length < 8 + this.policy.stable - 1
    )
      return "unknown";
    const raw = new Float32Array(rows.length * pilotWidth);
    rows.forEach((r, i) => raw.set(r, i * pilotWidth));
    const votes = [];
    for (let k = 0; k < this.policy.stable; k++) {
      const seq = preparePilot(raw.subarray(0, raw.length - k * pilotWidth));
      if (!seq) return "unknown";
      votes.push(seq);
    }
    return votes;
  }
}
