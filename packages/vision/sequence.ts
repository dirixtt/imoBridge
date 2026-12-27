import type { Point } from "../recognition";
export type Detection = { points: Point[]; side: string; confidence: number };
type Track = Detection & { time: number };
export type Sample = {
  time: number;
  slots: [Detection | null, Detection | null];
};
const gap = 400;
function cost(d: Detection, old: Track | null, slot: number) {
  if (!old)
    return 0.42 + (slot === 0 ? d.points[0].x : 1 - d.points[0].x) * 0.02;
  // Association uses palm anchors, not fingers, which can move independently.
  let distance = 0;
  for (const k of [0, 5, 9, 13, 17]) {
    const a = d.points[k],
      b = old.points[k];
    distance += Math.hypot(a.x - b.x, a.y - b.y);
  }
  const sideMismatch =
    d.side !== old.side ? Math.min(d.confidence, old.confidence) : 0;
  return distance / 5 + sideMismatch * 0.22;
}
function smooth(raw: Detection, previous: Track | null, time: number) {
  if (!previous || cost(raw, previous, 0) > 0.4) return { ...raw, time };
  const alpha = 1 - Math.exp(-(time - previous.time) / 50);
  const points = raw.points.map((p, i) => {
    const q = previous.points[i];
    return {
      x: q.x + (p.x - q.x) * alpha,
      y: q.y + (p.y - q.y) * alpha,
      z: q.z + (p.z - q.z) * alpha,
    };
  });
  return { ...raw, points, time };
}

// Slot numbers are temporary local track IDs, never anatomical labels.
// Missing points remain null in the raw window, even during brief occlusions.
export class HandSequence {
  private tracks: (Track | null)[] = [null, null];
  private samples: Sample[] = [];
  reset() {
    this.samples = [];
    this.tracks = [null, null];
  }
  window(): readonly Sample[] {
    return this.samples.slice();
  }
  push(time: number, detected: Detection[]) {
    const last = this.samples.at(-1);
    if (last && (time <= last.time || time - last.time > gap)) this.reset();
    this.tracks = this.tracks.map((hand) =>
      hand && time - hand.time <= gap ? hand : null,
    );
    const [a, b] = detected.filter(
      (d) =>
        d.points.length === 21 &&
        d.points.every(
          (p) =>
            Number.isFinite(p.x) &&
            Number.isFinite(p.y) &&
            Number.isFinite(p.z),
        ),
    );
    const [first, second] = this.tracks;
    const slots: Sample["slots"] = [null, null];
    if (a) {
      const forward = cost(a, first, 0) + (b ? cost(b, second, 1) : 0);
      const swapped = cost(a, second, 1) + (b ? cost(b, first, 0) : 0);
      if (forward <= swapped) {
        slots[0] = a;
        slots[1] = b ?? null;
      } else {
        slots[1] = a;
        slots[0] = b ?? null;
      }
    }
    this.samples.push({ time, slots });
    if (this.samples.length > 32) this.samples.shift();
    return slots.map((d, i) => {
      if (!d) return null;
      const tracked = smooth(d, this.tracks[i], time);
      this.tracks[i] = tracked;
      return tracked.points;
    });
  }
}
