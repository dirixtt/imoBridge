import {
  FilesetResolver,
  GestureRecognizer,
  HandLandmarker,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";

// Some browsers expose WebGL only on a page canvas. MediaPipe still needs a
// texture upload even with CPU inference. This module loads only on that path.
// Serialize initialization because the WASM loader uses page-global state.
let initializing = Promise.resolve();
export function createPageCamera(
  mode: "personal" | "context" | "uzsl",
  cancelled: () => boolean,
) {
  const task = initializing.then(() => initialize(mode, cancelled));
  initializing = task.then(
    () => {},
    () => {},
  );
  return task;
}
async function initialize(
  mode: "personal" | "context" | "uzsl",
  cancelled: () => boolean,
) {
  if (cancelled()) return;
  const files = await FilesetResolver.forVisionTasks("/vision/wasm");
  const options = (name: string) => ({
    canvas: document.createElement("canvas"),
    baseOptions: {
      modelAssetPath: "/vision/" + name + ".task",
      delegate: "CPU" as const,
    },
    runningMode: "VIDEO" as const,
  });
  let tracker: HandLandmarker | undefined,
    gestures: GestureRecognizer | undefined,
    body: PoseLandmarker | undefined;
  function close() {
    tracker?.close();
    gestures?.close();
    body?.close();
  }
  try {
    if (mode === "personal")
      gestures = await GestureRecognizer.createFromOptions(files, {
        ...options("gesture"),
        numHands: 2,
      });
    else
      tracker = await HandLandmarker.createFromOptions(files, {
        ...options("hands-1c454b1f"),
        numHands: 2,
      });
    if (!cancelled() && mode === "context")
      body = await PoseLandmarker.createFromOptions(
        files,
        options("pose-59929e1d"),
      );
    if (cancelled()) {
      close();
      return;
    }
  } catch (error) {
    close();
    throw error;
  }
  let lastPose = -Infinity,
    lastEpoch = -1;
  let anchors: { x: number; y: number; visibility: number }[] = [];
  const scaled = document.createElement("canvas");
  return {
    close,
    analyze(
      video: HTMLVideoElement,
      ratio: number,
      time: number,
      epoch: number,
    ) {
      if (ratio < 1) {
        const width = Math.max(1, Math.round(video.videoWidth * ratio)),
          height = Math.max(1, Math.round(video.videoHeight * ratio));
        if (scaled.width !== width || scaled.height !== height) {
          scaled.width = width;
          scaled.height = height;
        }
        scaled.getContext("2d")!.drawImage(video, 0, 0, width, height);
      }
      const source = ratio < 1 ? scaled : video;
      const start = performance.now();
      const recognized = gestures?.recognizeForVideo(source, time);
      const result = recognized ?? tracker!.detectForVideo(source, time);
      const handsDone = performance.now();
      let bodyMs: number | undefined;
      if (body && (epoch !== lastEpoch || time - lastPose >= 250)) {
        const person = body.detectForVideo(source, time).landmarks[0];
        anchors = person
          ? [0, 9, 10, 11, 12].map((i) => {
              const { x, y, visibility } = person[i];
              return { x, y, visibility };
            })
          : [];
        lastPose = time;
        lastEpoch = epoch;
        bodyMs = performance.now() - handsDone;
      }
      return {
        type: "result" as const,
        epoch,
        anchors: body ? anchors : undefined,
        bodyMs,
        handsMs: handsDone - start,
        computeMs: performance.now() - start,
        hands: result.landmarks.map((points, i) => ({
          points,
          side: result.handedness[i]?.[0]?.categoryName ?? "",
          confidence: result.handedness[i]?.[0]?.score ?? 0,
        })),
        poses: result.landmarks.map((_, i) => ({
          labelId: recognized?.gestures[i]?.[0]?.categoryName ?? "",
          confidence: recognized?.gestures[i]?.[0]?.score ?? 0,
        })),
      };
    },
  };
}
