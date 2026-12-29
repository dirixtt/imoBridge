import {
  difference,
  moving,
  rankTitles,
  resolveTitle,
  sample,
  type Candidate,
  type Observation,
  type Output,
  type Policy,
} from "./live.ts";
import { pilotWidth } from "./pilot.ts";

// stream-v1 uses the same 8 Hz clock and three endings as time-v2.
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
  samples: Float32Array[];
};
type Event = { scores: Candidate[]; title?: string };
type Request = {
  samples: Float32Array[];
  finish: (outputs: Output[]) => Event | null;
};

export class RollingSigns {
  private policy: Policy;
  private rows: Observation[] = [];
  private last = -Infinity;
  private due = -Infinity;
  private empty = -Infinity;
  private motion = -Infinity;
  private scanned = -Infinity;
  private consumed = -Infinity;
  private lastId = -1;
  private previous?: { id: number; end: number };
  private check?: Check;
  private closed = false;
  private epoch = 0;
  private inFlight = false;

  constructor(policy: Policy) {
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
    this.previous = this.check = undefined;
    this.closed = false;
    this.inFlight = false;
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
      this.reset();
      return "interrupted";
    }
    this.last = time;
    if (time < this.due) return;
    const period = 1000 / this.policy.fps;
    this.due = Math.max(time, this.due + period / 2) + period / 2;
    const present = !!(row[42] || row[85]);
    if (!present) {
      if (!Number.isFinite(this.empty)) this.empty = time;
      if (time - this.empty >= this.policy.neutralMs) {
        if (this.rows.length && time - this.empty > 1500) {
          this.reset();
          return "ready";
        }
        if (this.rows.length) this.closed = true;
      }
      return;
    }
    if (this.closed) {
      // Never join two sides of an observed neutral interval.
      this.reset();
      this.last = time;
      this.due = time + period;
    }
    this.empty = -Infinity;
    const prev = this.rows.at(-1);
    if (prev && difference(prev.row, row) > 0.012) this.motion = time;
    this.rows.push({ time, row });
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
    if (end < this.scanned || (!this.closed && end - this.scanned < 250))
      return;
    const clip = rows.filter(
      (r) => r.time <= end && r.time > this.consumed - 250,
    );
    if (clip.length < 8 || end - clip[0].time < 1000) return;
    this.scanned = this.closed ? end + 1 : end;
    const starts = new Set([0]);
    for (const span of spans) {
      const i = clip.findIndex((r) => r.time >= end - span);
      if (i >= 0) starts.add(i);
    }
    // A brief hold followed by motion is an additional candidate boundary.
    // The hold by itself never splits a sign.
    for (let i = clip.length - 8; i >= 3; i--) {
      if (
        difference(clip[i - 1].row, clip[i].row) > 0.012 &&
        difference(clip[i - 2].row, clip[i - 1].row) <= 0.012 &&
        difference(clip[i - 3].row, clip[i - 2].row) <= 0.012
      ) {
        starts.add(i - 1);
        break;
      }
    }
    const windows = Array.from(starts, (i) => clip.slice(i)).filter(
      (w) => w.length >= 8 && end - w[0].time >= 1000 && moving(w),
    );
    if (windows.length) return { windows, end, terminal };
  }

  // Only one inference message may be outstanding. Results from a reset,
  // a previous camera or a stale observation must never enter the draft.
  next(): Request | undefined {
    if (this.inFlight) return;
    const check = this.check;
    this.check = undefined;
    const scan = check ? undefined : this.scan();
    if (!check && !scan) return;
    const epoch = this.epoch;
    const samples = check
      ? check.samples
      : scan!.windows.map((w) => sample(w, scan!.end));
    this.inFlight = true;
    let done = false;
    return {
      samples,
      finish: (outputs) => {
        if (done || this.epoch !== epoch) return null;
        done = true;
        this.inFlight = false;
        if (
          outputs.length !== samples.length ||
          outputs.some((o) => !rankTitles([o], this.policy).length)
        )
          throw Error("Invalid stream outputs");
        const end = check?.end ?? scan!.end;
        if (this.last - end > 1500) {
          this.previous = undefined;
          return null;
        }
        return check
          ? this.verify(check, outputs)
          : this.choose(scan!, outputs);
      },
    };
  }

  private choose(
    { windows, end, terminal }: Scan,
    outputs: Output[],
  ): Event | null {
    const hits = outputs
      .map((o, index) => {
        const scores = rankTitles([o], this.policy);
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
    if (!supported && !terminal) return { scores: best.scores };
    this.check = {
      hit: best,
      end,
      first: outputs[best.index],
      samples: [125, 250].map((delta) =>
        sample(windows[best.index], end - delta),
      ),
    };
    return null;
  }

  private verify({ hit, end, first }: Check, tail: Output[]): Event {
    const views = [first, ...tail];
    const scores = rankTitles(views, this.policy);
    const result = resolveTitle(views, this.policy, true);
    if (
      !result ||
      views.some((o) => o.similarity[hit.id] < 0.94) ||
      hit.id === this.lastId
    )
      return { scores };
    this.consumed = end;
    this.previous = undefined;
    this.lastId = hit.id;
    return { scores, title: this.policy.labels[hit.id] };
  }
}
