import { PoseGate, type PoseState } from "../recognition/poses.ts";
import type { Point, Prediction } from "../recognition";
import { HandSequence, type Detection } from "./sequence.ts";
export type CameraState =
  | "off"
  | "opening"
  | "live"
  | "paused"
  | "denied"
  | "missing"
  | "busy"
  | "lost"
  | "insecure"
  | "unsupported";
export function cameraError(name: string): CameraState {
  switch (name) {
    case "SecurityError":
    case "NotAllowedError":
      return "denied";
    case "NotFoundError":
    case "OverconstrainedError":
      return "missing";
    case "NotReadableError":
    case "AbortError":
      return "busy";
    default:
      return "lost";
  }
}
export function release(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => {
    track.onended = null;
    track.stop();
  });
}
export type Tracking = {
  fps: number | null;
  hands: (Point[] | null)[];
  pose?: PoseState;
  status: "loading" | "ready" | "failure";
};
type Reply =
  | { type: "ready"; gestures: boolean }
  | { type: "failure" }
  | { type: "result"; hands: Detection[]; poses: Prediction[]; epoch: number };
export function trackVideo(
  video: HTMLVideoElement,
  report: (frame: Tracking) => void,
  observe?: (time: number, hands: Point[][], aspect: number) => void,
) {
  let worker: Worker | undefined,
    running = true,
    ready = false,
    busy = false,
    disposed = false;
  let animation = 0,
    lastVideoTime = -1,
    lastCapture = -Infinity,
    epoch = 0;
  let completions: number[] = [];
  const sequence = new HandSequence();
  let gate: PoseGate | undefined;
  let watchdog: ReturnType<typeof setTimeout>;
  function dispose() {
    disposed = true;
    sequence.reset();
    gate?.reset();
    cancelAnimationFrame(animation);
    clearTimeout(watchdog);
    worker?.terminate();
  }
  function fail() {
    if (disposed) return;
    dispose();
    report({ fps: null, hands: [], status: "failure" });
  }
  async function tick(now: number) {
    if (disposed || !running) return;
    animation = requestAnimationFrame(tick);
    if (
      !ready ||
      busy ||
      video.readyState < 2 ||
      video.currentTime === lastVideoTime ||
      now - lastCapture < 1000 / 15
    )
      return;
    busy = true;
    lastCapture = now;
    lastVideoTime = video.currentTime;
    const id = epoch;
    try {
      const ratio = Math.min(
        1,
        640 / Math.max(video.videoWidth, video.videoHeight),
      );
      const frame = await createImageBitmap(
        video,
        ratio < 1
          ? {
              resizeWidth: Math.max(1, Math.round(video.videoWidth * ratio)),
              resizeHeight: Math.max(1, Math.round(video.videoHeight * ratio)),
              resizeQuality: "low",
            }
          : {},
      );
      if (disposed || id !== epoch) {
        frame.close();
        busy = false;
        return;
      }
      worker!.postMessage({ frame, time: now, epoch: id }, [frame]);
      watchdog = setTimeout(fail, 10000);
    } catch {
      fail();
    }
  }
  try {
    worker = new Worker("/vision/worker.js");
    worker.onerror = fail;
    watchdog = setTimeout(fail, 60000);
    worker.onmessage = ({ data }: { data: Reply }) => {
      if (disposed) return;
      clearTimeout(watchdog);
      if (data.type === "failure") return fail();
      if (data.type === "ready") {
        ready = true;
        if (data.gestures) gate = new PoseGate();
        report({
          fps: null,
          hands: [],
          status: "ready",
          pose: gate ? { pending: null, phase: "ready" } : undefined,
        });
        return;
      }
      busy = false;
      if (data.type !== "result" || data.epoch !== epoch) return;
      const end = performance.now();
      observe?.(
        lastCapture,
        data.hands.map((d) => d.points),
        video.videoWidth / video.videoHeight,
      );
      completions.push(end);
      while (completions.length > 2 && completions[1] < end - 1500)
        completions.shift();
      const span = end - completions[0];
      report({
        hands: sequence.push(lastCapture, data.hands),
        pose: gate?.push(lastCapture, data.poses),
        status: "ready",
        fps:
          span >= 500
            ? Math.round(((completions.length - 1) * 1000) / span)
            : null,
      });
    };
    animation = requestAnimationFrame(tick);
  } catch {
    fail();
  }
  return {
    dispose,
    resolvePose(repeat: boolean) {
      if (!gate || disposed) return;
      if (repeat) gate.reset();
      else gate.dismiss();
    },
    enable(enabled: boolean) {
      if (disposed || enabled === running) return;
      running = enabled;
      epoch++;
      completions = [];
      sequence.reset();
      gate?.reset();
      cancelAnimationFrame(animation);
      if (enabled) animation = requestAnimationFrame(tick);
    },
  };
}
