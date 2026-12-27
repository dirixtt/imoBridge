import type { Prediction } from "./index";

// Google MediaPipe Gesture Recognizer float16 v1. These are physical poses,
// never UzSL label IDs. See docs/gestures.md for the model and gate contract.
export const poses = [
  "Open_Palm",
  "Closed_Fist",
  "Thumb_Up",
  "Thumb_Down",
  "Pointing_Up",
  "Victory",
  "ILoveYou",
] as const;
export type Pose = (typeof poses)[number];
export type PoseState = {
  pending: Pose | null;
  phase: "ready" | "holding" | "blocked" | "review" | "uncertain";
};
// Conservative starting values. No signer calibration data is available.
export const limits = {
  score: 0.75,
  frames: 3,
  dwellMs: 250,
  gapMs: 800,
} as const;
function valid(p: Prediction) {
  return (
    Number.isFinite(p.confidence) &&
    p.confidence >= limits.score &&
    p.confidence <= 1
  );
}
function classify(hands: Prediction[]) {
  if (!hands.length || hands.every((p) => valid(p) && p.labelId === "None"))
    return "neutral";
  const id = poses.find((name) => name === hands[0].labelId);
  if (
    !id ||
    hands.length > 2 ||
    !hands.every((p) => valid(p) && p.labelId === id)
  )
    return "uncertain";
  return id;
}

export class PoseGate {
  private previous = -Infinity;
  private since = 0;
  private count = 0;
  private candidate: ReturnType<typeof classify> | null = null;
  private pending: Pose | null = null;
  private blocked = false;
  // A deliberate repeat, camera pause or new session starts from scratch.
  reset() {
    this.previous = -Infinity;
    this.pending = this.candidate = null;
    this.blocked = false;
    this.count = 0;
  }
  dismiss() {
    this.pending = null;
    this.blocked = true;
    this.candidate = null;
  }
  push(time: number, hands: Prediction[]): PoseState {
    const pose = classify(hands);
    if (
      this.candidate !== pose ||
      time <= this.previous ||
      time - this.previous > limits.gapMs
    ) {
      this.candidate = pose;
      this.count = 0;
      this.since = time;
    }
    this.previous = time;
    this.count++;
    const stable =
      this.count >= limits.frames && time - this.since >= limits.dwellMs;
    if (stable && pose === "neutral") this.blocked = false;
    if (this.pending) return { pending: this.pending, phase: "review" };
    if (this.blocked) return { pending: null, phase: "blocked" };
    if (pose === "neutral") return { pending: null, phase: "ready" };
    if (pose === "uncertain") return { pending: null, phase: "uncertain" };
    if (!stable) return { pending: null, phase: "holding" };
    this.pending = pose;
    this.blocked = true;
    return { pending: pose, phase: "review" };
  }
}
