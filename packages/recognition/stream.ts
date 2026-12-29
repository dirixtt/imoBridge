import {
  difference,
  rankTitles,
  resolveTitle,
  sample,
  type Candidate,
  type Observation,
  type Output,
  type Policy,
} from "./live.ts";
import { motionIssue, type MotionIssue } from "./phases.ts";
import { pilotWidth } from "./pilot.ts";

// stream-v4 uses the same 8 Hz clock and three endings as time-v3.
// Search once per window, then verify only the best plausible interval.
const spans = [1375, 1875, 2375, 2875, 3875, 4875, 5875, 7875, 9875];
type Scan = { windows: Observation[][]; end: number; terminal: boolean };
type Hit = {
  id: number;
  start: number;
  quality: number;
  scores: Candidate[];
  index: number;
};
type Check = {
  hit: Hit;
  first: Output;
  end: number;
  window: Observation[];
};
type Event = { scores: Candidate[]; title?: string; issue?: MotionIssue };
type Request = {
  samples: Float32Array[];
  order?: Float32Array;
  finish: (outputs: Output[], order?: number[]) => Event | null;
};

export class RollingSigns {
  private policy: Policy;
  private margin: number;
  private rows: (Observation & { moved: boolean })[] = [];
  private last = -Infinity;
  private due = -Infinity;
  private empty = -Infinity;
  private motion = -Infinity;
  private scanned = -Infinity;
  private consumed = -Infinity;
  private lastId = -1;
  private previous?: { id: number; end: number };
  private check?: Check;
  private atEnd?: Check;
  private closed = false;
  private epoch = 0;
  private inFlight = false;

  constructor(policy: Policy, margin: number) {
    this.margin = margin;
    this.policy = policy;
  }

  reset() {
    this.epoch++;
    this.rows = [];
    this.last =
      this.due =
      this.empty =
      this.motion =
      this.scanned =
      this.consumed =
        -Infinity;
    this.lastId = -1;
    this.previous = this.check = this.atEnd = undefined;
    this.closed = false;
    this.inFlight = false;
  }

  // Dropped frames and missing body references are not evidence of neutral.
  // Invalidate partial work but keep the repeat lock across tracker hiccups.
  interrupt() {
    const id = this.closed ? -1 : this.lastId;
    this.reset();
    this.lastId = id;
  }

  push(time: number, row: Float32Array) {
    if (
      !Number.isFinite(time) ||
      time <= this.last ||
      row.length !== pilotWidth ||
      !row.every(Number.isFinite) ||
      ![0, 1].includes(row[42]) ||
      ![0, 1].includes(row[85]) ||
      (Number.isFinite(this.last) && time - this.last > this.policy.gapMs)
    ) {
      this.interrupt();
      return "interrupted";
    }
    this.last = time;
    // Observe both edges of neutral before throttling classifier input.
    // Otherwise a complete release or a brief return can fall between samples.
    const present = !!(row[42] || row[85]);
    if (!present) {
      if (!Number.isFinite(this.empty)) this.empty = time;
      if (time - this.empty >= this.policy.neutralMs) {
        if (this.rows.length && time - this.empty > 1500) {
          this.reset();
          return "ready";
        }
        if (this.rows.length) this.closed = true;
        else this.lastId = -1;
      }
      return;
    }
    if (this.closed) {
      // Never join two sides of an observed neutral interval.
      this.reset();
      this.last = time;
    }
    this.empty = -Infinity;
    if (time < this.due) return;
    const period = 1000 / this.policy.fps;
    this.due = Math.max(time, this.due + period / 2) + period / 2;
    this.atEnd = undefined;
    const prev = this.rows.at(-1);
    // All overlapping intervals share these adjacent motion tests.
    const moved = !!prev && difference(prev.row, row) > 0.012;
    if (moved) this.motion = time;
    this.rows.push({ time, row, moved });
    while (this.rows.length > 82 || time - this.rows[0].time > 10125)
      this.rows.shift();
    if (!prev) return "collecting";
  }

  private scan(): Scan | undefined {
    const rows = this.rows;
    const last = rows.at(-1);
    if (!last || !Number.isFinite(this.motion)) return;
    const still = last.time - this.motion >= 375;
    const terminal = this.closed || still;
    const end = last.time;
    if (still && !this.closed && end - this.motion > 1250) return;
    if (end <= this.scanned || (!this.closed && end - this.scanned < 250))
      return;
    const clip = rows.filter(
      (r) => r.time <= end && r.time > this.consumed - 250,
    );
    if (clip.length < 8 || end - clip[0].time < 1000) return;
    this.scanned = end;
    const starts = new Set([0]);
    for (const span of spans) {
      const i = clip.findIndex((r) => r.time >= end - span);
      if (i >= 0) starts.add(i);
    }
    // A brief hold followed by motion is an additional candidate boundary.
    // The hold by itself never splits a sign.
    for (let i = clip.length - 8; i >= 3; i--) {
      if (clip[i].moved && !clip[i - 1].moved && !clip[i - 2].moved) {
        starts.add(i - 1);
        break;
      }
    }
    // The first row of a window cannot count motion from outside it.
    let changes = 0,
      thirdFromLast = 0;
    for (let i = clip.length - 1; i > 0; i--) {
      if (clip[i].moved && ++changes === 3) {
        thirdFromLast = i;
        break;
      }
    }
    const windows = Array.from(starts)
      .filter(
        (i) =>
          i < thirdFromLast &&
          clip.length - i >= 8 &&
          end - clip[i].time >= 1000,
      )
      .map((i) => clip.slice(i));
    if (windows.length) return { windows, end, terminal };
  }

  // Only one inference message may be outstanding. Results from a reset,
  // a previous camera or a stale observation must never enter the draft.
  next(): Request | undefined {
    if (this.inFlight) return;
    // A neutral ending can promote the last candidate to verification.
    // Never run the same scan twice or reuse a result for a later endpoint.
    const check = this.check ?? (this.closed ? this.atEnd : undefined);
    if (check) this.atEnd = undefined;
    this.check = undefined;
    const scan = check ? undefined : this.scan();
    if (!check && !scan) return;
    const epoch = this.epoch;
    const samples = check
      ? [125, 250].map((delta) => sample(check.window, check.end - delta))
      : scan!.windows.map((w) => sample(w, scan!.end));
    this.inFlight = true;
    let done = false;
    return {
      samples,
      // Verify the exact candidate that won the search. Its original buffer
      // was transferred to the worker, so sample the same immutable rows.
      order: check ? sample(check.window, check.end) : undefined,
      finish: (outputs, order) => {
        if (done || this.epoch !== epoch) return null;
        done = true;
        this.inFlight = false;
        const ranked = outputs.map((o) => rankTitles([o], this.policy));
        if (
          outputs.length !== samples.length ||
          ranked.some((scores) => !scores.length)
        )
          throw Error("Invalid stream outputs");
        const end = check?.end ?? scan!.end;
        if (this.last - end > 1500) {
          this.previous = undefined;
          return null;
        }
        return check
          ? this.verify(check, outputs, order)
          : this.choose(scan!, outputs, ranked);
      },
    };
  }

  private choose(
    { windows, end, terminal }: Scan,
    outputs: Output[],
    ranked: Candidate[][],
  ): Event | null {
    const hits = outputs
      .map((o, index) => {
        const scores = ranked[index];
        const { id, score } = scores[0];
        const quality = score * 0.25 + o.similarity[id] * 0.75;
        return { scores, id, index, quality, start: windows[index][0].time };
      })
      .sort((a, b) => b.quality - a.quality);
    const eligible = hits.filter(
      (h) =>
        h.id !== 0 &&
        h.scores[0].score >= this.policy.confidence &&
        outputs[h.index].similarity[h.id] >=
          Math.max(0.945, this.policy.similarity[h.id]),
    );
    const best = eligible[0];
    const conflict = eligible.find((h) => h.id !== best?.id);
    if (
      !best ||
      best.id === this.lastId ||
      (conflict && best.quality - conflict.quality < 0.012)
    ) {
      this.previous = undefined;
      return { scores: hits[0].scores };
    }
    const previous = this.previous;
    this.previous = { id: best.id, end };
    // One confident frame is insufficient. Require supporting evidence at
    // another endpoint, or verify at the actual end of a moving segment.
    const supported =
      previous &&
      previous.id === best.id &&
      end - previous.end <= 750 &&
      end - previous.end >= 120 &&
      previous.end > best.start;
    const candidate = {
      hit: best,
      end,
      first: outputs[best.index],
      window: windows[best.index],
    };
    if (!supported && !terminal) {
      if (end === this.rows.at(-1)?.time) this.atEnd = candidate;
      return { scores: best.scores };
    }
    this.check = candidate;
    return null;
  }

  private verify(
    { hit, end, first }: Check,
    tail: Output[],
    order?: number[],
  ): Event {
    const views = [first, ...tail];
    const scores = rankTitles(views, this.policy);
    const result = resolveTitle(views, this.policy, true);
    if (
      !result ||
      views.some((o) => o.similarity[hit.id] < 0.94) ||
      hit.id === this.lastId
    )
      return { scores };
    const issue = motionIssue(
      hit.id,
      order,
      this.policy.labels.length,
      this.margin,
    );
    if (issue) return { scores, issue };
    this.consumed = end;
    this.previous = undefined;
    this.lastId = hit.id;
    return { scores, title: this.policy.labels[hit.id] };
  }
}
