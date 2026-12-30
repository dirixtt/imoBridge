import type {
  GestureRecognizer,
  HandLandmarker,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";
declare const exports: typeof import("@mediapipe/tasks-vision");
type Input = { frame: ImageBitmap | VideoFrame; time: number; epoch: number };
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
    gestures: Boolean(recognizer),
    parallelPose: Boolean(helper),
    videoFrame: !personal && !recognizer && typeof VideoFrame === "function",
  });
}
onmessage = async ({ data }: { data: Input }) => {
  let pending: Promise<Pose | null> | undefined;
  try {
    const started = performance.now();
    const update =
      contextual && (bodyEpoch !== data.epoch || data.time - lastBody >= 250);
    if (update && helper) pending = ask(helper, data);
    const handsStart = performance.now();
    const recognized = recognizer?.recognizeForVideo(data.frame, data.time);
    const result = recognized ?? tracker.detectForVideo(data.frame, data.time);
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
