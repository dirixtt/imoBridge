import {
  difference,
  maxSignMs,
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

// stream-v6 keeps the 8 Hz clock and three endings. A transition may
// leave two plausible starts for the same sign at one endpoint.
const spans = [1375, 1875, 2375, 2875, 3875, 4875, 5875, 7875, 9875];
type Scan = {
  windows: Observation[][];
  end: number;
  terminal: boolean;
  retrospective: boolean;
};
type Hit = {
  id: number;
  start: number;
  quality: number;
  scores: Candidate[];
  index: number;
};
type Interval = {
  hit: Hit;
  first: Output;
  end: number;
  window: Observation[];
};
type Check = Interval & { alternate?: Interval };
type Event = { scores: Candidate[]; title?: string; issue?: MotionIssue };
type StartPolicy = {
  threshold: number;
  endThreshold: number;
  lookahead: number;
};
type Tracked = Observation & { moved: boolean; onset?: number };
type Request = {
  samples: Float32Array[];
  order?: Float32Array;
  trace?: Float32Array;
  finish: (
    outputs: Output[],
    order?: number[],
    starts?: number[],
  ) => Event | null;
};

export class RollingSigns {
  private policy: Policy;
  private margin?: number;
  private rows: Tracked[] = [];
  private onset?: StartPolicy;
  private last = -Infinity;
  private due = -Infinity;
  private empty = -Infinity;
  private motion = -Infinity;
  private pendingEnd?: number;
  private lastCut = -Infinity;
  private scanned = -Infinity;
  private consumed = -Infinity;
  private lastId = -1;
  private previous?: { id: number; end: number };
  private check?: Check;
  private atEnd?: Check;
  private closed = false;
  private epoch = 0;
  private inFlight = false;

  constructor(policy: Policy, margin?: number, onset?: StartPolicy) {
    this.margin = margin;
    this.onset = onset;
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
    this.pendingEnd = undefined;
    this.lastCut = -Infinity;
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
    while (
      this.rows.length > (this.policy.fps * maxSignMs) / 1000 + 1 ||
      time - this.rows[0].time > maxSignMs
    )
      this.rows.shift();
    if (!prev) return "collecting";
  }

  private scan(): Scan | undefined {
    const rows = this.rows;
    const last = rows.at(-1);
    if (!last || !Number.isFinite(this.motion)) return;
    const still = last.time - this.motion >= 375;
    // A strong transition may locate an ending that fell between scans.
    // Consume the single hint once. New motion takes priority over stale cuts.
    const cut = this.pendingEnd;
    this.pendingEnd = undefined;
    const retrospective =
      cut !== undefined &&
      cut > this.consumed + 1000 &&
      this.last - cut <= 1250 &&
      !this.closed;
    const terminal = this.closed || still || retrospective;
    const end = retrospective ? cut : last.time;
    if (!retrospective && still && !this.closed && end - this.motion > 1250)
      return;
    if (
      !retrospective &&
      (end <= this.scanned || (!this.closed && end - this.scanned < 250))
    )
      return;
    const clip = rows.filter(
      (r) => r.time <= end && r.time > this.consumed - 250,
    );
    if (clip.length < 8 || end - clip[0].time < 1000) return;
    if (!retrospective) this.scanned = end;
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
    // Search a learned start alongside the fixed spans. It cannot emit a
    // title, reset a repeat lock or bypass the three-ending and phase checks.
    if (this.onset && this.lastId > 0) {
      let strongest = this.onset.threshold,
        at = -1;
      for (let i = 1; i <= clip.length - 8; i++) {
        const score = clip[i].onset ?? 0;
        if (score >= strongest && end - clip[i].time >= 1000) {
          strongest = score;
          at = i;
        }
      }
      // The onset can mark part of the connecting movement. Cover a
      // quarter second on either side on the model clock. Keep the Set
      // deduplicated and apply the same length and motion tests below.
      if (at >= 0) {
        for (const i of [at - 2, at, at + 2]) {
          if (i > 0 && i <= clip.length - 8) starts.add(i);
        }
      }
    }
    // The first row of a window cannot count motion from outside it.
    // Three changes in a short, mostly held fragment can look like a whole
    // sign when a longer movement is slow. Count only changes inside the clip.
    let changes = 0,
      fourthFromLast = 0;
    for (let i = clip.length - 1; i > 0; i--) {
      if (clip[i].moved && ++changes === 4) {
        fourthFromLast = i;
        break;
      }
    }
    const windows = Array.from(starts)
      .filter(
        (i) =>
          i < fourthFromLast &&
          clip.length - i >= 8 &&
          end - clip[i].time >= 1000,
      )
      .map((i) => clip.slice(i));
    if (windows.length) return { windows, end, terminal, retrospective };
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
    // Consecutive observations preserve local changes in speed. The optional
    // start model shares the current worker request.
    const recent =
      scan && !scan.retrospective && this.onset && !this.closed
        ? this.rows.slice(-24)
        : [];
    const trace = recent.length ? new Float32Array(24 * pilotWidth) : undefined;
    recent.forEach((item, i) =>
      trace!.set(item.row, (24 - recent.length + i) * pilotWidth),
    );
    this.inFlight = true;
    let done = false;
    return {
      samples,
      trace,
      // Verify the exact candidate that won the search. Its original buffer
      // was transferred to the worker, so sample the same immutable rows.
      order: check ? sample(check.window, check.end) : undefined,
      finish: (outputs, order, starts) => {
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
        if (trace && this.onset) {
          if (
            !Array.isArray(starts) ||
            starts.length !== 24 ||
            !starts.every((x) => Number.isFinite(x) && x >= 0 && x <= 1)
          )
            throw Error("Invalid onset scores");
          // Only use positions with both history and lookahead. These
          // references identify the original rows even if capture moved on.
          for (let i = 4; i < recent.length - this.onset.lookahead; i++) {
            const score = starts[24 - recent.length + i];
            recent[i].onset = score;
            // Only the newest two eligible positions can propose an end.
            // A retrospective scan never generates another one.
            const cut = recent[i - 1].time;
            if (
              i >= recent.length - this.onset.lookahead - 2 &&
              score >= this.onset.endThreshold &&
              cut > this.lastCut + 1000 &&
              cut > this.consumed + 1000
            ) {
              this.pendingEnd = cut;
              this.lastCut = cut;
            }
          }
        }
        return check
          ? this.verify(check, outputs, order)
          : this.choose(scan!, outputs, ranked);
      },
    };
  }

  private choose(
    { windows, end, terminal, retrospective }: Scan,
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
          Math.max(
            this.policy.streamSimilarity ?? 0.945,
            this.policy.similarity[h.id],
          ),
    );
    const best = eligible[0];
    const conflict = eligible.find((h) => h.id !== best?.id);
    if (
      !best ||
      best.id === this.lastId ||
      (conflict && best.quality - conflict.quality < 0.012)
    ) {
      if (!retrospective) this.previous = undefined;
      return { scores: hits[0].scores };
    }
    const previous = this.previous;
    if (!retrospective) this.previous = { id: best.id, end };
    // One confident frame is insufficient. Require supporting evidence at
    // another endpoint, or verify at the actual end of a moving segment.
    const supported =
      previous &&
      previous.id === best.id &&
      end - previous.end <= 750 &&
      end - previous.end >= 120 &&
      previous.end > best.start;
    const interval = (hit: Hit): Interval => ({
      hit,
      end,
      first: outputs[hit.index],
      window: windows[hit.index],
    });
    const candidate: Check = interval(best);
    if (this.lastId > 0 && this.onset) {
      // A runner-up must independently beat any competing title. Never
      // change the proposed word or reuse endpoint support outside its span.
      const alternate = eligible.find(
        (h) =>
          h.id === best.id &&
          Math.abs(h.start - best.start) >= 250 &&
          best.quality - h.quality <= 0.02 &&
          (!conflict || h.quality - conflict.quality >= 0.012) &&
          (terminal || (previous && previous.end > h.start)),
      );
      if (alternate) candidate.alternate = interval(alternate);
    }
    if (!supported && !terminal) {
      if (end === this.rows.at(-1)?.time) this.atEnd = candidate;
      return { scores: best.scores };
    }
    this.check = candidate;
    return null;
  }

  private verify(
    { hit, end, first, alternate }: Check,
    tail: Output[],
    order?: number[],
  ): Event | null {
    const views = [first, ...tail];
    const scores = rankTitles(views, this.policy);
    const floor = this.policy.streamSimilarity ?? 0.945;
    const result = resolveTitle(views, this.policy, true);
    if (
      !result ||
      views.some((o) => o.similarity[hit.id] < floor - 0.005) ||
      hit.id === this.lastId
    )
      return { scores };
    // The phase model is optional. Without it no movement order is claimed.
    const issue =
      this.margin === undefined
        ? null
        : motionIssue(hit.id, order, this.policy.labels.length, this.margin);
    // Only a phase mismatch can trigger one new verification. The new
    // interval must pass all three endings and its own motion check.
    if (issue === "sequence" && alternate) {
      this.check = alternate;
      return null;
    }
    if (issue) return { scores, issue };
    this.atEnd = undefined;
    this.consumed = end;
    this.previous = undefined;
    this.lastId = hit.id;
    return { scores, title: this.policy.labels[hit.id] };
  }
}
