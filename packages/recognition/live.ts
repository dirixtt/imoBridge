import type { Point } from "./index";
import { pilotWidth } from "./pilot.ts";

export type Policy = {
  labels: string[];
  similarity: number[];
  confidence: number;
  stable: number;
  fps: number;
  neutralMs: number;
  gapMs: number;
  review: {
    minFrames: number;
    sparseSimilarity: number;
    minDurationMs: number;
    confidence: number;
    similaritySlack: number;
  };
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

export type Decision = { word: string } | { suggestion: string } | null;

// A dictionary suggestion always needs a click. A different winning class
// or a background vote vetoes even the suggestion.
export function resolveTitle(
  results: Output[],
  policy: Policy,
  reviewOnly: boolean,
): Decision {
  let strong = 0;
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
      (reviewOnly && similarity[id] < policy.review.sparseSimilarity) ||
      probability < policy.review.confidence ||
      !(similarity[id] >= policy.similarity[id] - policy.review.similaritySlack)
    )
      return null;
    if (
      probability >= policy.confidence &&
      similarity[id] >= policy.similarity[id]
    )
      strong++;
    winner = id;
  }
  const title = policy.labels[winner];
  if (!title || strong < 2) return null;
  if (!reviewOnly && strong === policy.stable) return { word: title };
  return { suggestion: title };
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

type Observation = { time: number; row: Float32Array };
export type Segment =
  | "ready"
  | "collecting"
  | "release"
  | "unknown"
  | "short"
  | "interrupted"
  | { samples: Float32Array[]; reviewOnly: boolean };

// Compare adjacent endings on the model's clock, not the camera's frame
// count. At 3 FPS dropping two entire observations used to remove 667 ms.
// Always copy the nearest real observation, including missing-hand masks.
function sample(rows: Observation[], end: number) {
  const out = new Float32Array(24 * pilotWidth);
  const start = rows[0].time;
  let pos = 0;
  for (let i = 0; i < 24; i++) {
    const target = start + ((end - start) * i) / 23;
    while (
      pos + 1 < rows.length &&
      rows[pos].time + rows[pos + 1].time <= 2 * target
    )
      pos++;
    out.set(rows[pos].row, i * pilotWidth);
  }
  return out;
}

export class IsolatedSigns {
  private rows: Observation[] = [];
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
    if (time <= this.last || time - this.last > this.policy.gapMs) {
      // A stalled stream cannot end a sign. Ignore its remaining movement
      // until the user returns to neutral.
      const interrupted = this.rows.length > 0;
      if (!this.locked || time <= this.last) {
        const locked = this.locked;
        this.reset();
        this.locked = interrupted || locked;
      }
      if (interrupted) {
        this.last = time;
        if (!row[42] && !row[85]) this.emptySince = time;
        return "interrupted";
      }
    }
    this.last = time;
    if (time < this.next) return null;
    const period = 1000 / this.policy.fps;
    this.next = Math.max(time, this.next + period / 2) + period / 2;
    const present = !!(row[42] || row[85]);
    if (!present) {
      if (this.emptySince === -Infinity) this.emptySince = time;
      if (time - this.emptySince < this.policy.neutralMs) {
        if (this.rows.length) this.rows.push({ time, row });
        return null;
      }
      if (this.locked) {
        this.locked = false;
        return "ready";
      }
      if (!this.rows.length) return null;
      return this.finish();
    }
    this.emptySince = -Infinity;
    if (this.locked) return null;
    this.rows.push({ time, row });
    if (
      time - this.rows[0].time > 12000 ||
      this.rows.length > this.policy.fps * 12
    ) {
      this.rows = [];
      this.locked = true;
      return "release";
    }
    return this.rows.length === 1 ? "collecting" : null;
  }

  // An explicit end is useful when a resting hand stays in view. Require
  // neutral before collecting again so the tail cannot become a second word.
  complete(): Segment | null {
    if (this.locked || !this.rows.length) return null;
    this.locked = true;
    return this.finish();
  }

  private finish(): Segment {
    const rows = this.rows;
    this.rows = [];
    const visible = ({ row }: Observation) => !!(row[42] || row[85]);
    while (rows.length && !visible(rows[rows.length - 1])) rows.pop();
    const count = rows.filter(visible).length;
    const review = this.policy.review;
    if (count < review.minFrames || count < rows.length * 0.2) return "short";
    const end = rows[rows.length - 1].time;
    const reviewOnly = count < 8 + this.policy.stable - 1;
    if (reviewOnly && end - rows[0].time < review.minDurationMs) return "short";
    const motion = rows
      .slice(1)
      .filter(({ row }, i) => difference(row, rows[i].row) > 0.012).length;
    if (motion < 3) return "unknown";
    const samples = Array.from({ length: this.policy.stable }, (_, k) =>
      sample(rows, end - (k * 1000) / this.policy.fps),
    );
    return { samples, reviewOnly };
  }
}
