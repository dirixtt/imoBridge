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
let anchors: { x: number; y: number; visibility: number }[] = [];
function locate({ time, epoch, frame }: Input) {
  if (!body) return;
  if (bodyEpoch !== epoch || time - lastBody >= 250) {
    const person = body.detectForVideo(frame, time).landmarks[0];
    anchors = person
      ? [0, 9, 10, 11, 12].map((i) => {
          const { x, y, visibility } = person[i];
          return { x, y, visibility };
        })
      : [];
    bodyEpoch = epoch;
    lastBody = time;
  }
  return anchors;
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
  const files = await exports.FilesetResolver.forVisionTasks("/vision/wasm");
  const landmarks = "/vision/hands-1c454b1f.task";
  const contextual = self.name === "context";
  const personal = !contextual && self.name !== "uzsl";
  if (contextual) {
    body = await exports.PoseLandmarker.createFromOptions(files, {
      baseOptions: {
        modelAssetPath: "/vision/pose-59929e1d.task",
        delegate: "CPU",
      },
      runningMode: "VIDEO",
      numPoses: 1,
      outputSegmentationMasks: false,
    });
  }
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
    videoFrame: !personal && !recognizer && typeof VideoFrame === "function",
  });
}
onmessage = ({ data }: { data: Input }) => {
  try {
    const started = performance.now();
    const recognized = recognizer?.recognizeForVideo(data.frame, data.time);
    const result = recognized ?? tracker.detectForVideo(data.frame, data.time);
    const categories = recognized?.gestures ?? [];
    const handsDone = performance.now();
    const previous = lastBody;
    const refs = locate(data);
    const done = performance.now();
    postMessage({
      type: "result",
      anchors: refs,
      computeMs: done - started,
      bodyMs: previous !== lastBody ? done - handsDone : undefined,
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
