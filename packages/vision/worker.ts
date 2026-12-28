import type {
  GestureRecognizer,
  HandLandmarker,
} from "@mediapipe/tasks-vision";
declare const exports: typeof import("@mediapipe/tasks-vision");
type Input = { frame: ImageBitmap | VideoFrame; time: number; epoch: number };
let recognizer: GestureRecognizer | undefined;
let tracker: HandLandmarker;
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
  const personal = self.name !== "uzsl";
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
    postMessage({
      type: "result",
      computeMs: performance.now() - started,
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
