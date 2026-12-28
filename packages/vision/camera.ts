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
  rates?: {
    received: number | null;
    preview: number | null;
    analysisMs: number | null;
  };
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
  mode: "uzsl" | "personal" = "personal",
) {
  let worker: Worker | undefined,
    running = true,
    ready = false,
    busy = false,
    disposed = false;
  let animation = 0,
    latest = 0,
    consumed = 0,
    lastVideoTime = -1,
    lastCapture = -Infinity,
    idleSince = Infinity,
    epoch = 0;
  const videoFrames = typeof video.requestVideoFrameCallback === "function";
  let wake: ReturnType<typeof setTimeout> | undefined;
  let interval: ReturnType<typeof setInterval> | undefined;
  let started = 0,
    received = 0,
    preview = 0,
    completed = 0,
    elapsed = 0;
  let current: Tracking = { status: "loading", hands: [], fps: null };
  function measure() {
    const now = performance.now();
    const frames = video.getVideoPlaybackQuality?.().totalVideoFrames;
    if (started && running && !disposed) {
      const rate = (n: number) => {
        // A single completion in a two-second window must not read as a
        // stalled stream or as a full frame per second due to timer jitter.
        const fps = (n * 1000) / (now - started);
        return fps < 2 ? Math.round(fps * 10) / 10 : Math.round(fps);
      };
      current = {
        ...current,
        fps: ready ? rate(completed) : null,
        rates: {
          received: frames >= received ? rate(frames - received) : null,
          preview: videoFrames ? rate(preview) : null,
          analysisMs: completed ? Math.round(elapsed / completed) : null,
        },
      };
      report(current);
    }
    started = now;
    received = frames;
    preview = completed = elapsed = 0;
  }
  function startMeter() {
    clearInterval(interval);
    started = 0;
    measure();
    interval = setInterval(measure, 2000);
  }
  function listen() {
    startMeter();
    schedule();
  }
  function stopListening() {
    if (videoFrames) video.cancelVideoFrameCallback(animation);
    else cancelAnimationFrame(animation);
    clearInterval(interval);
    clearTimeout(wake);
    wake = undefined;
    consumed = latest;
  }
  function schedule() {
    animation = videoFrames
      ? video.requestVideoFrameCallback(onFrame)
      : requestAnimationFrame(onFrame);
  }
  function onFrame() {
    if (disposed || !running) return;
    schedule();
    if (!videoFrames && video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;
    preview++;
    latest++;
    void pump();
  }
  const sequence = new HandSequence();
  let gate: PoseGate | undefined;
  let watchdog: ReturnType<typeof setTimeout>;
  function dispose() {
    disposed = true;
    sequence.reset();
    gate?.reset();
    stopListening();
    clearTimeout(watchdog);
    worker?.terminate();
  }
  function fail() {
    if (disposed) return;
    dispose();
    report({ fps: null, hands: [], status: "failure" });
  }
  // Retain just a frame counter while busy. Copy the newest video frame
  // as soon as the worker is free, without another display refresh.
  async function pump() {
    if (
      disposed ||
      !running ||
      !ready ||
      busy ||
      latest === consumed ||
      wake !== undefined ||
      video.readyState < 2
    )
      return;
    const now = performance.now();
    // Leave CPU headroom once hands have been absent for a full second.
    const limit = now - idleSince >= 1000 ? 12 : 15;
    const delay = 1000 / limit - (now - lastCapture);
    if (delay > 0) {
      wake = setTimeout(() => {
        wake = undefined;
        void pump();
      }, Math.ceil(delay));
      return;
    }
    consumed = latest;
    busy = true;
    lastCapture = now;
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
    worker = new Worker("/vision/worker.js", { name: mode });
    worker.onerror = fail;
    watchdog = setTimeout(fail, 60000);
    worker.onmessage = ({ data }: { data: Reply }) => {
      if (disposed) return;
      clearTimeout(watchdog);
      if (data.type === "failure") return fail();
      if (data.type === "ready") {
        ready = true;
        // Do not count model download time against the first analysis window.
        if (running) startMeter();
        if (data.gestures) gate = new PoseGate();
        current = {
          ...current,
          fps: null,
          hands: [],
          status: "ready",
          pose: gate ? { pending: null, phase: "ready" } : undefined,
        };
        report(current);
        void pump();
        return;
      }
      busy = false;
      if (data.type !== "result" || data.epoch !== epoch) return;
      const captured = lastCapture;
      idleSince = data.hands.length ? Infinity : Math.min(captured, idleSince);
      completed++;
      elapsed += performance.now() - captured;
      void pump();
      observe?.(
        captured,
        data.hands.map((d) => d.points),
        video.videoWidth / video.videoHeight,
      );
      current = {
        ...current,
        hands: sequence.push(captured, data.hands),
        pose: gate?.push(captured, data.poses),
      };
      report(current);
    };
    listen();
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
      idleSince = Infinity;
      current = { status: current.status, hands: [], fps: null };
      report(current);
      sequence.reset();
      gate?.reset();
      if (enabled) listen();
      else stopListening();
    },
  };
}
