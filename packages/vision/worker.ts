import type {
  GestureRecognizer,
  HandLandmarker,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";
declare const exports: typeof import("@mediapipe/tasks-vision");
type Input = {
  frame: ImageBitmap | VideoFrame;
  time: number;
  epoch: number;
  checkIdle?: boolean;
};
let recognizer: GestureRecognizer | undefined;
let tracker: HandLandmarker;
let body: PoseLandmarker | undefined;
let lastBody = -Infinity,
  bodyEpoch = -1;
type Reference = { x: number; y: number; visibility: number };
type Pose = {
  anchors: Reference[];
  bodyMs: number;
  time: number;
  epoch: number;
};
let anchors: Reference[] = [];
const contextual = self.name === "context";
let helper: Worker | undefined;
type Files = Awaited<ReturnType<typeof exports.FilesetResolver.forVisionTasks>>;
let files: Files;

// Only the hand-only UzSL worker can use this shortcut. Compare with the
// last *analyzed* empty scene so that gradual changes accumulate. A probe
// never creates a tracking result or a neutral observation.
let probe: OffscreenCanvasRenderingContext2D | undefined;
let emptyScene:
  { pixels: Uint8ClampedArray; time: number; epoch: number } | undefined;
let probeDisabled = false;
let slowReads = 0;
function forgetScene() {
  emptyScene = undefined;
  probe = undefined;
  slowReads = 0;
}

// Ignore slight camera noise. A large change in one pixel or smaller changes
// in three pixels require full detection on this very frame.
function similarImage(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  let changed = 0;
  for (let i = 0; i < a.length; i += 4) {
    const delta = Math.max(
      Math.abs(a[i] - b[i]),
      Math.abs(a[i + 1] - b[i + 1]),
      Math.abs(a[i + 2] - b[i + 2]),
    );
    if (delta > 24 || (delta > 9 && ++changed >= 3)) return false;
  }
  return true;
}

function unchanged(input: Input) {
  if (!input.checkIdle || probeDisabled || self.name !== "uzsl") {
    if (emptyScene) forgetScene();
    return false;
  }
  const started = performance.now();
  try {
    const width = 64,
      height = 48;
    if (!probe) {
      const canvas = new OffscreenCanvas(width, height);
      probe =
        canvas.getContext("2d", { willReadFrequently: true }) ?? undefined;
    }
    if (!probe || probe.isContextLost?.()) throw Error();
    probe.drawImage(input.frame, 0, 0, width, height);
    const pixels = probe.getImageData(0, 0, width, height).data;
    probe.clearRect(0, 0, width, height);
    // A cold read or a scheduling stall can exceed the budget once.
    // Stop probing on devices with consistently expensive readback.
    slowReads = performance.now() - started > 12 ? slowReads + 1 : 0;
    if (slowReads >= 3) {
      forgetScene();
      probeDisabled = true;
      return false;
    }
    const { time, epoch } = input;
    const prior = emptyScene;
    if (
      prior &&
      prior.epoch === epoch &&
      time > prior.time &&
      time - prior.time < 200 &&
      similarImage(pixels, prior.pixels)
    )
      return true;
    emptyScene = { pixels, time, epoch };
  } catch {
    // Never penalize devices without an inexpensive CPU canvas readback.
    forgetScene();
    probeDisabled = true;
  }
  return false;
}

function loadBody() {
  return exports.PoseLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: "/vision/pose-59929e1d.task",
      delegate: "CPU",
    },
    runningMode: "VIDEO",
    numPoses: 1,
    outputSegmentationMasks: false,
  });
}

function locate({ time, epoch, frame }: Input): Pose {
  const start = performance.now();
  const person = body!.detectForVideo(frame, time).landmarks[0];
  const anchors = person
    ? [0, 9, 10, 11, 12].map((i) => {
        const { x, y, visibility } = person[i];
        return { x, y, visibility };
      })
    : [];
  return { time, epoch, anchors, bodyMs: performance.now() - start };
}

function poseOnly({ data }: { data: Input }) {
  try {
    postMessage(locate(data));
  } catch {
    postMessage({ type: "failure" });
  } finally {
    data.frame.close();
  }
}

// The parent owns at most one capture. Never dispatch a second pose or
// publish the hands until the pose for this exact frame has completed.
function ask(worker: Worker, input?: Input): Promise<Pose | null> {
  return new Promise((resolve) => {
    const fail = () => {
      worker.terminate();
      helper = undefined;
      resolve(null);
    };
    worker.onerror = (event) => {
      // The parent retries locally. Do not surface an uncaught child error
      // as a fatal error on the camera worker as well.
      event.preventDefault();
      fail();
    };
    worker.onmessageerror = fail;
    worker.onmessage = ({ data }) => {
      if (!input) {
        if (data?.type === "ready") resolve(null);
        else fail();
      } else if (
        data?.time === input.time &&
        data.epoch === input.epoch &&
        Array.isArray(data.anchors)
      ) {
        resolve(data);
      } else fail();
    };
    if (input) {
      // Structured cloning shares the VideoFrame backing store. The parent
      // keeps its own handle for the hand graph and any serial fallback.
      try {
        worker.postMessage(input);
      } catch {
        fail();
      }
    }
  });
}

async function initPose() {
  if (typeof Worker === "function" && navigator.hardwareConcurrency >= 2) {
    try {
      helper = new Worker("/vision/worker.js", { name: "pose-only" });
      await ask(helper);
    } catch {
      helper?.terminate();
      helper = undefined;
    }
  }
  if (!helper) body = await loadBody();
}

// Use the native file path to keep the model out of the graph's serialized options.
function options(path: string) {
  return {
    baseOptions: { modelAssetPath: path, delegate: "CPU" as const },
    numHands: 2,
    runningMode: "VIDEO" as const,
  };
}

async function start() {
  files = await exports.FilesetResolver.forVisionTasks("/vision/wasm");
  const landmarks = "/vision/hands-1c454b1f.task";
  if (self.name === "pose-only") {
    body = await loadBody();
    onmessage = poseOnly;
    postMessage({ type: "ready" });
    return;
  }
  const personal = !contextual && self.name !== "uzsl";
  if (contextual) await initPose();
  try {
    if (personal) {
      recognizer = await exports.GestureRecognizer.createFromOptions(
        files,
        options("/vision/gesture.task"),
      );
    } else {
      // Same two-hand networks as in personal mode. Skip the pose classifier.
      tracker = await exports.HandLandmarker.createFromOptions(
        files,
        options(landmarks),
      );
    }
  } catch {
    if (contextual) throw Error("Hand tracker unavailable");
    if (!personal) {
      recognizer = await exports.GestureRecognizer.createFromOptions(
        files,
        options("/vision/gesture.task"),
      );
    } else {
      try {
        tracker = await exports.HandLandmarker.createFromOptions(
          files,
          options(landmarks),
        );
      } catch {
        tracker = await exports.HandLandmarker.createFromOptions(
          files,
          options("/vision/hand.task"),
        );
      }
    }
  }
  postMessage({
    type: "ready",
    idleProbe: self.name === "uzsl" && typeof OffscreenCanvas === "function",
    gestures: Boolean(recognizer),
    parallelPose: Boolean(helper),
    videoFrame: !personal && !recognizer && typeof VideoFrame === "function",
  });
}
onmessage = async ({ data }: { data: Input | { type: "forget" } }) => {
  if ("type" in data) {
    forgetScene();
    return;
  }
  let pending: Promise<Pose | null> | undefined;
  try {
    const started = performance.now();
    if (unchanged(data)) {
      postMessage({ type: "unchanged", epoch: data.epoch });
      return;
    }
    const update =
      contextual && (bodyEpoch !== data.epoch || data.time - lastBody >= 250);
    if (update && helper) pending = ask(helper, data);
    const handsStart = performance.now();
    const recognized = recognizer?.recognizeForVideo(data.frame, data.time);
    const result = recognized ?? tracker.detectForVideo(data.frame, data.time);
    if (emptyScene && result.landmarks.length) forgetScene();
    const categories = recognized?.gestures ?? [];
    const handsDone = performance.now();
    let bodyMs: number | undefined;
    if (update) {
      let pose = pending ? await pending : null;
      if (!pose) {
        // Failed worker initialization, clone or inference. Continue locally
        // on the retained frame, never using a previous epoch's anchors.
        body ??= await loadBody();
        pose = locate(data);
      }
      anchors = pose.anchors;
      bodyMs = pose.bodyMs;
      bodyEpoch = data.epoch;
      lastBody = data.time;
    }
    const done = performance.now();
    postMessage({
      type: "result",
      anchors: contextual ? anchors : undefined,
      computeMs: done - started,
      bodyMs,
      handsMs: handsDone - handsStart,
      epoch: data.epoch,
      hands: result.landmarks.map((points, index) => ({
        points,
        side: result.handedness[index]?.[0]?.categoryName ?? "",
        confidence: result.handedness[index]?.[0]?.score ?? 0,
      })),
      poses: result.landmarks.map((_, index) => ({
        labelId: categories[index]?.[0]?.categoryName ?? "",
        confidence: categories[index]?.[0]?.score ?? 0,
      })),
    });
  } catch {
    forgetScene();
    if (pending) await pending;
    // Some engines expose WebCodecs but cannot upload a VideoFrame to WebGL.
    // Skip this capture and ask the sender for bitmaps on subsequent frames.
    if (typeof VideoFrame === "function" && data.frame instanceof VideoFrame)
      postMessage({ type: "bitmapRequired", epoch: data.epoch });
    else postMessage({ type: "failure" });
  } finally {
    data.frame.close();
  }
};
void start().catch(() => postMessage({ type: "failure" }));
