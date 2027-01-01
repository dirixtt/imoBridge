import {
  difference,
  maxSignMs,
  rankTitles,
  sample,
  type Candidate,
  type Observation,
  type Output,
  type Policy,
} from "./live.ts";
import { pilotWidth } from "./pilot.ts";

// Lengths of a sign to try at every endpoint, in model frames.
const lengths = [6, 8, 10, 12, 14, 18, 22];
const scanMs = 250;
// A word is fixed once the best split has kept its end for this long.
const settleMs = 625;
// Hands out of view for this long end the phrase.
const leaveMs = 250;

type Hit = { start: number; gain: number; id: number; output: Output };
type Row = Observation & { moved: boolean; hits: Hit[] };
export type Word = { title: string; certain: boolean; options: string[] };
type Result = { scores: Candidate[]; words: Word[] };
type Request = {
  samples: Float32Array[];
  finish: (outputs: Output[]) => Result | null;
};

// Split a phrase into signs without asking for a pause. Every interval that
// resembles a word earns its similarity above a floor, multiplied by its
// length. The split with the highest total wins.
export class PhraseSigns {
  private policy: Policy;
  private rows: Row[] = [];
  private last = -Infinity;
  private due = -Infinity;
  private empty = -Infinity;
  private scanned = -Infinity;
  private fixed = -Infinity;
  private previous?: { id: number; end: number };
  private held?: number;
  private closed = false;
  private epoch = 0;
  private inFlight = false;

  constructor(policy: Policy) {
    this.policy = policy;
  }

  reset() {
    this.epoch++;
    this.rows = [];
    this.last = this.due = this.empty = this.scanned = this.fixed = -Infinity;
    this.previous = this.held = undefined;
    this.closed = this.inFlight = false;
  }

  // Lost frames are not a pause between signs. Drop the partial movement, and
  // do not write the last word again if the same sign is still going on.
  interrupt() {
    const held = this.closed ? undefined : (this.previous?.id ?? this.held);
    this.reset();
    this.held = held;
  }

  push(time: number, row: Float32Array) {
    if (
      !Number.isFinite(time) ||
      time <= this.last ||
      row.length !== pilotWidth ||
      !row.every(Number.isFinite) ||
      (Number.isFinite(this.last) && time - this.last > this.policy.gapMs)
    ) {
      this.interrupt();
      return "interrupted";
    }
    this.last = time;
    const present = !!(row[42] || row[85]);
    if (!present) {
      if (!Number.isFinite(this.empty)) this.empty = time;
      if (time - this.empty < leaveMs) return;
      if (this.rows.length) this.closed = true;
      if (time - this.empty < 1500 || !this.rows.length) return;
      this.reset();
      this.last = time;
      return "ready";
    }
    if (this.closed) {
      // The hands came back. A phrase never continues across the gap.
      this.reset();
      this.last = time;
    }
    this.empty = -Infinity;
    if (time < this.due) return;
    const period = 1000 / this.policy.fps;
    this.due = Math.max(time, this.due + period / 2) + period / 2;
    const prev = this.rows.at(-1);
    const moved = !!prev && difference(prev.row, row) > 0.012;
    this.rows.push({ time, row, moved, hits: [] });
    while (time - this.rows[0].time > 2 * maxSignMs) this.rows.shift();
    if (!prev) return "collecting";
  }

  // The last interval may already be scored when the hands leave.
  flush(): Word[] {
    const at = this.rows.at(-1);
    if (!this.closed || this.inFlight || !at || at.time > this.scanned)
      return [];
    return this.settle();
  }

  // Only one request may be outstanding. A reply from before a reset is stale.
  next(): Request | undefined {
    const at = this.rows.at(-1);
    if (this.inFlight || !at || at.time <= this.scanned) return;
    if (!this.closed && at.time - this.scanned < scanMs) return;
    this.scanned = at.time;
    const period = 1000 / this.policy.fps;
    const windows: Row[][] = [];
    for (const length of lengths) {
      const from = at.time - (length - 0.5) * period;
      if (this.rows[0].time > from + period) break;
      const clip = this.rows.filter(
        (r) => r.time >= from && r.time > this.fixed,
      );
      // Resting hands are not a sign.
      const moves = clip.slice(1).filter((r) => r.moved).length;
      if (
        clip.length >= 5 &&
        moves >= 3 &&
        clip.length !== windows.at(-1)?.length
      )
        windows.push(clip);
    }
    if (!windows.length) return;
    const epoch = this.epoch;
    this.inFlight = true;
    let done = false;
    return {
      samples: windows.map((clip) => sample(clip, at.time)),
      finish: (outputs) => {
        if (done || epoch !== this.epoch) return null;
        done = true;
        this.inFlight = false;
        const ranked = outputs.map((o) => rankTitles([o], this.policy));
        if (
          outputs.length !== windows.length ||
          ranked.some((scores) => !scores.length)
        )
          throw Error("Invalid phrase outputs");
        const { floor, margin } = this.policy.phrase!;
        let top = 0;
        outputs.forEach((output, i) => {
          const [first, second] = output.similarity
            .map((value, id) => ({ value, id }))
            .slice(1)
            .sort((a, b) => b.value - a.value);
          if (first.value > outputs[top].similarity[this.best(outputs[top])])
            top = i;
          const lead = first.value - (second?.value ?? 0);
          const gain =
            (first.value - floor + Math.min(0, lead - margin)) *
            windows[i].length;
          if (gain > 0)
            at.hits.push({
              start: windows[i][0].time,
              gain,
              id: first.id,
              output,
            });
        });
        return { scores: ranked[top], words: this.settle() };
      },
    };
  }

  private best({ similarity }: Output) {
    return similarity.reduce(
      (best, value, id) => (id && value > similarity[best] ? id : best),
      1,
    );
  }

  private settle(): Word[] {
    const rows = this.rows.filter((r) => r.time > this.fixed);
    const totals = [0];
    const back: (Hit | undefined)[] = [undefined];
    const index = new Map(rows.map((r, i) => [r.time, i]));
    rows.forEach((row, i) => {
      totals[i + 1] = totals[i];
      for (const hit of row.hits) {
        const start = index.get(hit.start);
        if (start !== undefined && totals[start] + hit.gain > totals[i + 1]) {
          totals[i + 1] = totals[start] + hit.gain;
          back[i + 1] = hit;
        }
      }
    });
    const path: { hit: Hit; end: number }[] = [];
    for (let i = rows.length; i > 0;) {
      const hit = back[i];
      if (!hit) i--;
      else {
        path.unshift({ hit, end: rows[i - 1].time });
        i = index.get(hit.start)!;
      }
    }
    const words: Word[] = [];
    for (const { hit, end } of path) {
      if (!this.closed && this.scanned - end < settleMs) break;
      // Two halves of one sign are one word.
      const split =
        hit.id === this.held ||
        (this.previous?.id === hit.id && hit.start - this.previous.end <= 300);
      this.held = undefined;
      if (!split) {
        const options = rankTitles([hit.output], this.policy, 4)
          .filter(({ id, score }) => id && id !== hit.id && score >= 0.02)
          .map(({ id }) => this.policy.labels[id])
          .slice(0, 2);
        words.push({
          title: this.policy.labels[hit.id],
          certain: !options.length,
          options,
        });
      }
      this.previous = { id: hit.id, end };
      this.fixed = end;
    }
    return words;
  }
}
