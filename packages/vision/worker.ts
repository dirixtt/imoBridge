import type {
  GestureRecognizer,
  HandLandmarker,
  HandLandmarkerResult,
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
const dictionary = contextual || self.name === "uzsl";
let helper: Worker | undefined;
type Files = Awaited<ReturnType<typeof exports.FilesetResolver.forVisionTasks>>;
let files: Files;

// With two tracked palms MediaPipe can reuse an old crop for a hand that
// just entered at the edge. If that crop loses the hand on its very next
// frame, a second pass can run the palm detector on the current image.
// Keep only the side of the continuing hand, never a previous set of points.
type Entry = { time: number; epoch: number; side: string; clipped: boolean };
let entry: Entry | undefined;
let retryAfter = -Infinity;

function side(result: HandLandmarkerResult, index: number) {
  const label = result.handedness[index]?.[0];
  return label?.score >= 0.8 ? label.categoryName : undefined;
}

function clipped(result: HandLandmarkerResult, index: number) {
  return result.landmarks[index].some(
    (p) => p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1,
  );
}

function checkEntry(input: Input, start: number, first: HandLandmarkerResult) {
  const { time, epoch, frame } = input;
  const prev = entry;
  entry = undefined;
  if (time < retryAfter || !first.landmarks.length) return first;
  const recent =
    prev && prev.epoch === epoch && time > prev.time && time - prev.time <= 200;
  const stable = side(first, 0);
  if (first.landmarks.length === 2) {
    if (recent && !prev.clipped) {
      const incoming = stable === prev.side ? 1 : 0;
      const other = side(first, incoming);
      if (
        other &&
        other !== prev.side &&
        side(first, 1 - incoming) === prev.side &&
        clipped(first, incoming)
      )
        entry = { time, epoch, side: prev.side, clipped: true };
    }
    return first;
  }
  if (!stable) return first;
  entry = { time, epoch, side: stable, clipped: false };
  if (
    !recent ||
    !prev.clipped ||
    stable !== prev.side ||
    performance.now() - start > 125
  )
    return first;

  entry = undefined;
  retryAfter = time + 1500;
  try {
    // MediaPipe needs an increasing timestamp. Only the original capture
    // time and one observation ever reach the sampler and FPS counter.
    const second = tracker.detectForVideo(frame, time + 1);
    if (second.landmarks.length !== 2) return first;
    const kept = side(second, 0) === stable ? 0 : 1;
    const other = side(second, 1 - kept);
    if (
      !other ||
      other === stable ||
      side(second, kept) !== stable ||
      clipped(second, 1 - kept)
    )
      return first;
    const a = first.landmarks[0][0],
      b = second.landmarks[kept][0];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 0.05) return second;
  } catch {
    // Keep the valid first result on platforms that cannot reuse a frame.
    retryAfter = Infinity;
  }
  return first;
}

// Compare with the last *analyzed* empty scene so gradual changes accumulate.
// A probe never creates a tracking result, body anchor or neutral observation.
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

function unchanged(input: Input, refreshPose: boolean) {
  if (!input.checkIdle || probeDisabled || !dictionary) {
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
      !refreshPose &&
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

async function startPoseHelper() {
  if (typeof Worker === "function" && navigator.hardwareConcurrency >= 2) {
    try {
      helper = new Worker("/vision/worker.js", { name: "pose-only" });
      await ask(helper);
    } catch {
      helper?.terminate();
      helper = undefined;
    }
  }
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
  // DOM canvases may support WebGL even when worker canvases do not.
  if (self.name !== "pose-only") {
    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = new OffscreenCanvas(1, 1).getContext("webgl2");
    } catch {
      /* No worker canvas */
    }
    if (!gl) {
      postMessage({ type: "pageCanvas" });
      return;
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
  files = await exports.FilesetResolver.forVisionTasks("/vision/wasm");
  const landmarks = "/vision/hands-1c454b1f.task";
  if (self.name === "pose-only") {
    body = await loadBody();
    onmessage = poseOnly;
    postMessage({ type: "ready" });
    return;
  }
  const personal = !dictionary;
  // The nested worker owns a separate WASM loader. Start it alongside the
  // hand graph, but never initialize two graphs concurrently in this worker.
  const poseStartup = contextual ? startPoseHelper() : undefined;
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
    if (contextual) {
      helper?.terminate();
      throw Error("Hand tracker unavailable");
    }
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
  if (poseStartup) {
    await poseStartup;
    if (!helper) body = await loadBody();
  }
  postMessage({
    type: "ready",
    idleProbe: !personal && typeof OffscreenCanvas === "function",
    gestures: Boolean(recognizer),
    parallelPose: Boolean(helper),
    videoFrame: !personal && !recognizer && typeof VideoFrame === "function",
    resizeVideoFrame: dictionary && typeof createImageBitmap === "function",
  });
}
onmessage = async ({ data }: { data: Input | { type: "forget" } }) => {
  if ("type" in data) {
    forgetScene();
    entry = undefined;
    return;
  }
  let pending: Promise<Pose | null> | undefined;
  const source = data.frame;
  try {
    const started = performance.now();
    // A wide 480p stream can exceed the graph's 640-pixel input limit.
    // Resize the verified snapshot once for both hand and pose tracking.
    if (typeof VideoFrame === "function" && source instanceof VideoFrame) {
      const { displayWidth, displayHeight } = source;
      const ratio = 640 / Math.max(displayWidth, displayHeight);
      if (ratio < 1) {
        const width = Math.max(1, Math.round(displayWidth * ratio));
        const height = Math.max(1, Math.round(displayHeight * ratio));
        data.frame = await createImageBitmap(source, {
          resizeWidth: width,
          resizeHeight: height,
          resizeQuality: "low",
        });
        source.close();
        // Some implementations accept the options but ignore the size.
        if (data.frame.width !== width || data.frame.height !== height)
          throw Error("Unsupported frame resize");
      }
    }
    // Do not postpone a body update (including the first one after resume).
    // Its full hand check also establishes the new comparison image.
    const update =
      contextual && (bodyEpoch !== data.epoch || data.time - lastBody >= 250);
    if (unchanged(data, update)) {
      postMessage({ type: "unchanged", epoch: data.epoch });
      return;
    }
    if (update && helper) pending = ask(helper, data);
    const handsStart = performance.now();
    const recognized = recognizer?.recognizeForVideo(data.frame, data.time);
    let result = recognized ?? tracker.detectForVideo(data.frame, data.time);
    // The steady two-palm path needs no additional state or side checks.
    if ((entry || result.landmarks.length === 1) && !recognized && dictionary)
      result = checkEntry(data, handsStart, result);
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
    entry = undefined;
    if (pending) await pending;
    // Some engines expose WebCodecs but cannot upload a VideoFrame to WebGL.
    // Skip this capture and ask the sender for bitmaps on subsequent frames.
    if (typeof VideoFrame === "function" && source instanceof VideoFrame)
      postMessage({ type: "bitmapRequired", epoch: data.epoch });
    else postMessage({ type: "failure" });
  } finally {
    data.frame.close();
  }
};
void start().catch(() => postMessage({ type: "failure" }));
