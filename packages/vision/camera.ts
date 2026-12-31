import handsPolicy from "../recognition/uzsl-model.json" with { type: "json" };
import contextPolicy from "../recognition/uzsl-context.json" with { type: "json" };
import type { Anchor } from "../recognition/context";
import { PoseGate, type PoseState } from "../recognition/poses.ts";
import type { Point, Prediction } from "../recognition";
import { HandSequence, type Detection } from "./sequence.ts";
import { cameraRateRecovery } from "./camera-rate.ts";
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
    classifierMs?: number;
    saving?: boolean;
    startup?: "waiting" | "first";
    timing?: {
      prepareMs: number;
      computeMs: number;
      context?: { handsMs: number; bodyMs: number };
      firstMs?: number;
    };
  };
  hands: (Point[] | null)[];
  anchors?: Anchor[];
  pose?: PoseState;
  status: "loading" | "ready" | "failure";
};
type Reply =
  | { type: "pageCanvas" }
  | {
      type: "ready";
      gestures: boolean;
      videoFrame?: boolean;
      idleProbe?: boolean;
    }
  | { type: "unchanged"; epoch: number }
  | { type: "bitmapRequired"; epoch: number }
  | { type: "failure" }
  | {
      type: "result";
      anchors?: Anchor[];
      computeMs?: number;
      bodyMs?: number;
      handsMs?: number;
      hands: Detection[];
      poses: Prediction[];
      epoch: number;
    };
export function trackVideo(
  video: HTMLVideoElement,
  report: (frame: Tracking) => void,
  observe?: (
    time: number,
    hands: Point[][],
    aspect: number,
    anchors?: Anchor[],
  ) => void,
  mode: "uzsl" | "context" | "personal" = "personal",
) {
  let pageCamera: Awaited<
    ReturnType<typeof import("./page-camera").createPageCamera>
  >;
  let worker: Worker | undefined,
    running = true,
    ready = false,
    busy = false,
    idleProbe = false,
    direct = false,
    disposed = false;
  let animation = 0,
    latest = 0,
    consumed = 0,
    lastVideoTime = -1,
    lastCapture = -Infinity,
    idleSince = Infinity,
    epoch = 0;
  const videoFrames = typeof video.requestVideoFrameCallback === "function";
  const recovery = cameraRateRecovery(video);
  let wake: ReturnType<typeof setTimeout> | undefined;
  let interval: ReturnType<typeof setInterval> | undefined;
  let started = 0,
    received = 0,
    preview = 0,
    completed = 0,
    skipped = 0,
    captureMs = 0,
    prepareTotal = 0,
    computeTotal = 0,
    classifierTotal = 0,
    classifierRuns = 0,
    bodyTotal = 0,
    handsTotal = 0,
    bodyRuns = 0,
    firstResult = true,
    firstMs: number | undefined,
    timed = 0,
    elapsed = 0;
  const startupGap =
    mode === "personal"
      ? Infinity
      : mode === "context"
        ? contextPolicy.gapMs
        : handsPolicy.gapMs;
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
          ...(classifierRuns
            ? {
                classifierMs:
                  Math.round((classifierTotal * 10) / classifierRuns) / 10,
              }
            : {}),
          ...(skipped && completed && Number.isFinite(idleSince)
            ? { saving: true }
            : {}),
          // Count every completed analysis. Identify a cold interval so the UI
          // can explain startup separately from sustained tracking speed.
          ...(ready && firstResult && busy
            ? { startup: "waiting" as const }
            : firstMs !== undefined && firstMs > startupGap
              ? { startup: "first" as const }
              : {}),
          ...(timed
            ? {
                timing: {
                  prepareMs: Math.round((prepareTotal * 10) / timed) / 10,
                  computeMs: Math.round((computeTotal * 10) / timed) / 10,
                  // The body graph runs less often. Report cost per invocation.
                  ...(bodyRuns
                    ? {
                        context: {
                          handsMs: Math.round(handsTotal / timed),
                          bodyMs: Math.round(bodyTotal / bodyRuns),
                        },
                      }
                    : {}),
                  ...(firstMs !== undefined ? { firstMs } : {}),
                },
              }
            : {}),
        },
      };
      const rates = current.rates;
      if (ready && rates && !rates.startup)
        recovery.sample(rates.received, rates.preview, rates.analysisMs);
      else recovery.reset();
      report(current);
    }
    started = now;
    received = frames;
    preview = completed = skipped = elapsed = 0;
    prepareTotal = computeTotal = timed = bodyTotal = handsTotal = bodyRuns = 0;
    classifierTotal = classifierRuns = 0;
    firstMs = undefined;
  }
  function startMeter() {
    recovery.reset();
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
    if (disposed) return;
    disposed = true;
    sequence.reset();
    gate?.reset();
    stopListening();
    clearTimeout(watchdog);
    worker?.terminate();
    pageCamera?.close();
  }
  function fail() {
    if (disposed) return;
    dispose();
    report({ fps: null, hands: [], status: "failure" });
  }
  function send(frame: ImageBitmap | VideoFrame, time: number, id: number) {
    try {
      const checkIdle = idleProbe && time - idleSince >= 1000;
      worker!.postMessage({ frame, time, epoch: id, checkIdle }, [frame]);
    } catch (error) {
      frame.close();
      throw error;
    }
    captureMs = performance.now() - time;
    // The first task also compiles the CPU graph on slower browsers.
    watchdog = setTimeout(fail, firstResult ? 30000 : 10000);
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
      if (pageCamera) {
        const result = pageCamera.analyze(video, ratio, now, id);
        captureMs = Math.max(0, performance.now() - now - result.computeMs);
        receive(result);
        return;
      }
      // WebCodecs can transfer the current video image without building an
      // intermediate bitmap on the UI thread. Keep the original resize path.
      if (direct && ratio === 1) {
        try {
          const frame = new VideoFrame(video);
          if (
            frame.displayWidth === video.videoWidth &&
            frame.displayHeight === video.videoHeight &&
            !("rotation" in frame && frame.rotation) &&
            !("flip" in frame && frame.flip)
          ) {
            send(frame, now, id);
            return;
          }
          frame.close();
        } catch {
          // Constructor or structured transfer unavailable on this device.
        }
        direct = false;
      }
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
        void pump();
        return;
      }
      send(frame, now, id);
    } catch {
      fail();
    }
  }
  async function startPageCamera() {
    worker?.terminate();
    worker = undefined;
    watchdog = setTimeout(fail, 60000);
    try {
      const { createPageCamera } = await import("./page-camera.ts");
      if (disposed) return;
      const camera = await createPageCamera(mode, () => disposed);
      if (!camera) return;
      if (disposed) {
        camera.close();
        return;
      }
      pageCamera = camera;
      receive({ type: "ready", gestures: mode === "personal" });
    } catch {
      fail();
    }
  }
  function receive(data: Reply) {
    if (disposed) return;
    clearTimeout(watchdog);
    if (data.type === "pageCanvas") return void startPageCamera();
    if (data.type === "failure") return fail();
    if (data.type === "ready") {
      idleProbe = mode !== "personal" && data.idleProbe === true;
      direct =
        mode !== "personal" &&
        data.videoFrame === true &&
        typeof VideoFrame === "function";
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
    if (data.type === "bitmapRequired") {
      direct = false;
      void pump();
      return;
    }
    if (data.epoch !== epoch) {
      void pump();
      return;
    }
    if (data.type === "unchanged") {
      skipped++;
      void pump();
      return;
    }
    const cold = firstResult;
    firstResult = false;
    const captured = lastCapture;
    const latency = performance.now() - captured;
    const staleStart = cold && latency > startupGap && latest !== consumed;
    idleSince = data.hands.length ? Infinity : Math.min(captured, idleSince);
    completed++;
    if (typeof data.computeMs === "number" && Number.isFinite(data.computeMs)) {
      prepareTotal += captureMs;
      computeTotal += data.computeMs;
      let serialBody = 0;
      if (
        typeof data.bodyMs === "number" &&
        data.bodyMs >= 0 &&
        data.bodyMs <= data.computeMs
      ) {
        serialBody = data.bodyMs;
        bodyTotal += data.bodyMs;
        bodyRuns++;
      }
      // In parallel mode the two execution intervals can overlap. Older
      // cached workers supply only the total and serial pose duration.
      handsTotal +=
        typeof data.handsMs === "number" &&
        Number.isFinite(data.handsMs) &&
        data.handsMs >= 0
          ? data.handsMs
          : data.computeMs - serialBody;
      if (cold) firstMs = Math.round(latency);
      timed++;
    }
    elapsed += latency;
    void pump();
    // A newer frame is already available beyond the model's normal gap.
    // Avoid locking an empty recognizer on a hand from several seconds ago.
    // Later gaps still go through the normal interruption and repeat gates.
    if (staleStart) return;
    observe?.(
      captured,
      data.hands.map((d) => d.points),
      video.videoWidth / video.videoHeight,
      data.anchors,
    );
    current = {
      ...current,
      hands: sequence.push(captured, data.hands),
      anchors: data.anchors,
      pose: gate?.push(captured, data.poses),
    };
    report(current);
  }
  try {
    worker = new Worker("/vision/worker.js", { name: mode });
    worker.onerror = fail;
    watchdog = setTimeout(fail, 60000);
    worker.onmessage = ({ data }: { data: Reply }) => receive(data);
    listen();
  } catch {
    fail();
  }
  return {
    dispose,
    // Count actual completed classifier calls, independently of camera FPS.
    recordInference(ms: number) {
      if (!running || !ready || disposed || !Number.isFinite(ms) || ms < 0)
        return;
      classifierTotal += ms;
      classifierRuns++;
    },
    resolvePose(repeat: boolean) {
      if (!gate || disposed) return;
      if (repeat) gate.reset();
      else gate.dismiss();
    },
    enable(enabled: boolean) {
      if (disposed || enabled === running) return;
      running = enabled;
      epoch++;
      if (!enabled && idleProbe) worker?.postMessage({ type: "forget" });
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
