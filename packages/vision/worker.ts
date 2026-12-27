import type {
  GestureRecognizer,
  HandLandmarker,
} from "@mediapipe/tasks-vision";
declare const exports: typeof import("@mediapipe/tasks-vision");
type Input = { frame: ImageBitmap; time: number; epoch: number };
let recognizer: GestureRecognizer | undefined;
let tracker: HandLandmarker;
async function start() {
  const files = await exports.FilesetResolver.forVisionTasks("/vision/wasm");
  // GestureRecognizer already runs palm detection and the hand landmark network.
  // Only load the standalone landmarker as a fallback.
  try {
    recognizer = await exports.GestureRecognizer.createFromOptions(files, {
      baseOptions: { modelAssetPath: "/vision/gesture.task", delegate: "CPU" },
      numHands: 2,
      runningMode: "VIDEO",
    });
  } catch {
    tracker = await exports.HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: "/vision/hand.task", delegate: "CPU" },
      numHands: 2,
      runningMode: "VIDEO",
    });
  }
  postMessage({ type: "ready", gestures: Boolean(recognizer) });
}
onmessage = ({ data }: { data: Input }) => {
  try {
    const recognized = recognizer?.recognizeForVideo(data.frame, data.time);
    const result = recognized ?? tracker.detectForVideo(data.frame, data.time);
    const categories = recognized?.gestures ?? [];
    postMessage({
      type: "result",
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
    postMessage({ type: "failure" });
  } finally {
    data.frame.close();
  }
};
void start().catch(() => postMessage({ type: "failure" }));
