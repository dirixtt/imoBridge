import type { Point } from "./index";
import { pilotWidth } from "./pilot.ts";

export type Policy = {
  labels: string[];
  manualOnly?: boolean;
  similarity: number[];
  // Floor for every view in rolling mode. Cosine scales differ by encoder.
  streamSimilarity?: number;
  // Cosine floor and lead over the next word for a sign inside a phrase.
  phrase?: { floor: number; margin: number };
  confidence: number;
  stable: number;
  fps: number;
  neutralMs: number;
  gapMs: number;
  reviewGapMs: number;
  review: {
    minFrames: number;
    sparseSimilarity: number;
    minDurationMs: number;
    confidence: number;
    similaritySlack: number;
    // Cosine floor and lead over the next word for a tentative title.
    likely?: { similarity: number; margin: number };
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

export type Candidate = { id: number; score: number };

// Model outputs are uncalibrated. Include the background class in the
// denominator and ranking. Never promote a preview to a text decision.
export function rankTitles(
  results: Output[],
  policy: Policy,
  limit = 3,
): Candidate[] {
  if (results.length !== 1 && results.length !== policy.stable) return [];
  const totals = policy.labels.map(() => 0);
  for (const { logits, similarity } of results) {
    if (
      logits.length !== totals.length ||
      similarity.length !== totals.length ||
      !logits.every(Number.isFinite) ||
      !similarity.every(Number.isFinite)
    )
      return [];
    const max = Math.max(...logits);
    const weights = logits.map((x) => Math.exp(x - max));
    const sum = weights.reduce((a, b) => a + b, 0);
    weights.forEach((w, id) => {
      totals[id] += w / sum;
    });
  }
  return totals
    .map((total, id) => ({ id, score: total / results.length }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

// Other is a constant, not a learned class, and a live camera scores below the
// dictionary recordings. Compare the words with each other when one of them is
// close enough, so that constant does not hide the closest title.
export function rankWords(results: Output[], policy: Policy) {
  const all = rankTitles(results, policy, policy.labels.length);
  const likely = policy.review.likely;
  if (!all.length || !likely) return { items: all.slice(0, 3) };
  const words = policy.labels
    .map((_, id) => ({
      id,
      mean: results.reduce((s, r) => s + r.similarity[id], 0) / results.length,
    }))
    .slice(1)
    .sort((a, b) => b.mean - a.mean);
  const [first, second] = words;
  if (first.mean < likely.similarity) return { items: all.slice(0, 3) };
  const items = all.filter(({ id }) => id > 0).slice(0, 3);
  const votes = results.filter(({ similarity }) =>
    similarity.every((x, id) => id === 0 || x <= similarity[first.id]),
  ).length;
  // The interface marks this title as uncertain.
  return first.mean - second.mean >= likely.margin &&
    votes * 3 >= results.length * 2
    ? { items, title: policy.labels[first.id] }
    : { items };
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
  if (!policy.manualOnly && !reviewOnly && strong === policy.stable)
    return { word: title };
  return { suggestion: title };
}

export function handDistance(
  a: Float32Array,
  i: number,
  b: Float32Array,
  j: number,
) {
  let sum = 0;
  for (let k = 0; k < 42; k += 2) {
    sum += Math.hypot(
      ((a[i + k] - b[j + k]) * 16) / 9,
      a[i + k + 1] - b[j + k + 1],
    );
  }
  return sum / 21;
}

// Wrist order can flip at a crossing, or when the leftmost hand disappears.
// Measure movement using the closest one-to-one pairing of visible hands.
// Never change the model's sorted input or fill an absent hand.
export function difference(a: Float32Array, b: Float32Array) {
  if ((!a[42] && !a[85]) || (!b[42] && !b[85])) return 0;
  const i = a[42] ? 0 : 43;
  const j = b[42] ? 0 : 43;
  const first = handDistance(a, i, b, j);
  const bothA = a[42] && a[85];
  const bothB = b[42] && b[85];
  if (bothA && bothB) {
    const direct = first + handDistance(a, 43, b, 43);
    const crossed = handDistance(a, 0, b, 43) + handDistance(a, 43, b, 0);
    return Math.min(direct, crossed) / 2;
  }
  if (bothA) return Math.min(first, handDistance(a, 43, b, j));
  if (bothB) return Math.min(first, handDistance(a, i, b, 43));
  return first;
}

export type Observation = { time: number; row: Float32Array };
export const maxSignMs = 16000;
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
export function sample(rows: Observation[], end: number) {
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

const visible = ({ row }: Observation) => !!(row[42] || row[85]);
export function moving(rows: Observation[]) {
  let changes = 0;
  for (let i = 1; i < rows.length; i++) {
    if (difference(rows[i].row, rows[i - 1].row) > 0.012 && ++changes >= 3)
      return true;
  }
  return false;
}

export class IsolatedSigns {
  private lastPreview = -Infinity;
  private hasGap = false;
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
    this.hasGap = false;
    this.lastPreview = -Infinity;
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
    // Slow cameras can exceed the normal gap between genuine captures.
    // Affected movements may only be reviewed, never inserted automatically.
    const gap = time - this.last;
    if (this.rows.length && gap > this.policy.gapMs) this.hasGap = true;
    if (time <= this.last || gap > this.policy.reviewGapMs) {
      // A stalled stream cannot end a sign. Ignore its remaining movement
      // until the user returns to neutral.
      const interrupted = this.rows.length > 0;
      const locked = this.locked;
      this.reset();
      this.locked = interrupted || locked;
      if (interrupted) {
        this.last = time;
        if (!row[42] && !row[85]) this.emptySince = time;
        return "interrupted";
      }
    }
    this.last = time;
    // A release is a wall-clock boundary. Look at every tracked frame,
    // including hand returns between two samples of the 8 Hz classifier.
    const present = !!(row[42] || row[85]);
    if (present) this.emptySince = -Infinity;
    else {
      if (this.emptySince === -Infinity) this.emptySince = time;
      if (time - this.emptySince >= this.policy.neutralMs) {
        this.next = -Infinity;
        if (this.locked) {
          this.locked = false;
          return "ready";
        }
        return this.rows.length ? this.finish() : null;
      }
      if (!this.rows.length) return null;
    }
    if (this.locked || time < this.next) return null;
    const period = 1000 / this.policy.fps;
    this.next = Math.max(time, this.next + period / 2) + period / 2;
    if (!present) {
      this.rows.push({ time, row });
      return null;
    }
    if (!this.rows.length) {
      this.lastPreview = -Infinity;
      this.hasGap = false;
    }
    this.rows.push({ time, row });
    if (
      time - this.rows[0].time > maxSignMs ||
      this.rows.length > (this.policy.fps * maxSignMs) / 1000 + 1
    ) {
      this.rows = [];
      this.locked = true;
      return "release";
    }
    return this.rows.length === 1 ? "collecting" : null;
  }

  // Preview the latest movement at most twice a second. Sampling a prefix
  // never consumes observations or changes the final three-view check.
  preview(time: number): Float32Array | null {
    if (
      this.rows.length < 4 ||
      time - this.lastPreview < 500 ||
      this.rows.at(-1)?.time !== time ||
      this.emptySince !== -Infinity
    )
      return null;
    const recent = this.rows.filter((r) => time - r.time <= 5500);
    if (recent.filter(visible).length < 4 || !moving(recent)) return null;
    this.lastPreview = time;
    return sample(recent, time);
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
    while (rows.length && !visible(rows[rows.length - 1])) rows.pop();
    const count = rows.filter(visible).length;
    const review = this.policy.review;
    if (count < review.minFrames || count < rows.length * 0.2) return "short";
    const end = rows[rows.length - 1].time;
    // Extended durations have no independent accuracy calibration.
    const reviewOnly =
      this.hasGap ||
      count < 8 + this.policy.stable - 1 ||
      end - rows[0].time >= 12000;
    if (reviewOnly && end - rows[0].time < review.minDurationMs) return "short";
    if (!moving(rows)) return "unknown";
    const samples = Array.from({ length: this.policy.stable }, (_, k) =>
      sample(rows, end - (k * 1000) / this.policy.fps),
    );
    return { samples, reviewOnly };
  }
}
