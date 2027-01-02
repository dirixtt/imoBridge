import { handDistance, type Observation } from "./live.ts";
import { pilotWidth } from "./pilot.ts";

// Time to read a new word, and how long the hands must rest before the cue.
const readMs = 1200;
const calmMs = 500;
// Hands back at rest for this long end the sign. A held final pose ends it too.
const restedMs = 600;
const heldMs = 1500;
const longestMs = 8000;
const gapMs = 1100;
const marginMs = 250;
// Distances in palm lengths, so they do not depend on how far the person stands.
const away = 0.9;
const loose = 0.5;
const still = 0.25;

export type Clip = { times: number[]; rows: Float32Array[] };
export type CapturePhase = "rest" | "go" | "signing";
export type CaptureEvent =
  CapturePhase | "short" | "long" | "interrupted" | { clip: Clip };

const hands = (row: Float32Array) => [0, 43].filter((at) => row[at + 42]);
const visible = (row: Float32Array) => !!(row[42] || row[85]);
const palm = (row: Float32Array, at: number) =>
  Math.hypot(((row[at] - row[at + 18]) * 16) / 9, row[at + 1] - row[at + 19]);

// Is some hand of this row away from every place where hands were seen?
// Two hands folded at the waist often count as one, so a changing number of
// hands says nothing by itself.
function far(row: Float32Array, places: Float32Array[], limit: number) {
  return hands(row).some((at) =>
    places.every((place) =>
      hands(place).every(
        (other) =>
          handDistance(row, at, place, other) >
          limit * Math.max(palm(row, at), palm(place, other)),
      ),
    ),
  );
}

// Cut one performance of a requested sign without any button. The signer
// rests, sees the cue, signs once and rests again.
export class SignCapture {
  private phase: CapturePhase = "rest";
  private rows: Observation[] = [];
  private since?: number;
  // The pose that later rows are compared with, and when it was taken.
  private pose?: Observation;
  private origin: Float32Array[] = [];
  private first = 0;
  private active = 0;

  reset() {
    this.phase = "rest";
    this.rows = this.origin = [];
    this.since = this.pose = undefined;
  }

  // The tracker stays silent while an empty picture does not change.
  idle(time: number): CaptureEvent {
    const last = this.rows.at(-1);
    if (this.phase === "rest" && last && !visible(last.row)) this.ready(time);
    return this.phase;
  }

  push(time: number, row: Float32Array): CaptureEvent {
    if (row.length !== pilotWidth || !row.every(Number.isFinite))
      throw Error("Invalid hand row");
    const last = this.rows.at(-1);
    if (last && time <= last.time) return this.phase;
    if (last && visible(last.row) && time - last.time > gapMs) {
      const signing = this.phase === "signing";
      this.reset();
      if (signing) return "interrupted";
    }
    this.rows.push({ time, row });
    this.since ??= time;
    const signing = this.phase === "signing";
    if (!this.pose || far(row, [this.pose.row], signing ? still : loose))
      this.pose = { time, row };
    if (!signing) {
      while (time - this.rows[0].time > calmMs) this.rows.shift();
      if (this.phase === "rest") {
        this.ready(time);
        return this.phase;
      }
      if (!far(row, this.origin, away)) {
        // Small shifts of posture add to the known places of rest.
        if (time - this.pose.time >= calmMs)
          this.origin = [...this.origin.slice(-19), row];
        return this.phase;
      }
      this.phase = "signing";
      this.first = this.active = time;
      return this.phase;
    }
    if (far(row, this.origin, away)) this.active = time;
    const rested = time - this.active >= restedMs;
    if (!rested && time - this.pose.time < heldMs)
      return time - this.first > longestMs ? this.fail("long") : this.phase;
    return this.cut(rested ? this.active : this.pose.time + marginMs);
  }

  private ready(time: number) {
    if (
      time - this.since! < readMs ||
      !this.pose ||
      time - this.pose.time < calmMs
    )
      return;
    this.origin = this.rows.map(({ row }) => row);
    this.phase = "go";
  }

  private fail(reason: "short" | "long") {
    this.reset();
    return reason;
  }

  private cut(end: number): CaptureEvent {
    const rows = this.rows.filter(
      ({ time }) => time >= this.first - marginMs && time <= end + marginMs,
    );
    const seen = rows.filter(({ row }) => visible(row)).length;
    if (end - this.first < 350 || seen < 5) return this.fail("short");
    this.reset();
    return {
      clip: {
        times: rows.map(({ time }) => Math.round(time - rows[0].time)),
        rows: rows.map(({ row }) => row),
      },
    };
  }
}

// Coordinates fit 16 bits at a ten-thousandth of the picture.
const scale = 10000;
export type StoredClip = { path: string; times: number[]; hands: string };
export type Recording = {
  format: "imobridge-signs-1";
  id: string;
  created: string;
  consent: { version: number; at: string };
  clips: Record<string, StoredClip>;
};

export function packRows(rows: Float32Array[]) {
  const view = new DataView(new ArrayBuffer(rows.length * pilotWidth * 2));
  rows.forEach((row, i) =>
    row.forEach((value, k) =>
      view.setInt16(
        (i * pilotWidth + k) * 2,
        Math.max(-32768, Math.min(32767, Math.round(value * scale))),
        true,
      ),
    ),
  );
  let text = "";
  for (const byte of new Uint8Array(view.buffer))
    text += String.fromCharCode(byte);
  return btoa(text);
}

// Each person gets another order, so unfinished sets still cover every word.
export function shuffled<T>(items: T[], seed: string) {
  let state = 2166136261;
  for (const char of seed)
    state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    const j = Math.floor(((state >>> 0) / 4294967296) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export function personCode(bytes: Uint8Array) {
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}
