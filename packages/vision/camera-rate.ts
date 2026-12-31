// A camera stream may outlive the tracker when switching recognition modes.
// Never start multiple negotiations on that stream, even after a rejection.
const attempted = new WeakSet<MediaStreamTrack>();

export function cameraRateRecovery(video: HTMLVideoElement) {
  let slowTrack: MediaStreamTrack | undefined;
  function reset() {
    slowTrack = undefined;
  }
  function sample(
    input: number | null,
    preview: number | null,
    analysisMs: number | null,
  ) {
    // Only act on sustained low camera input. A stalled preview, a cold graph
    // or a busy inference worker alone must never change camera constraints.
    if (
      !input ||
      input < 0 ||
      input >= 8 ||
      (preview !== null && (preview <= 0 || preview >= 8)) ||
      analysisMs === null ||
      analysisMs >= 1000 / input
    )
      return reset();
    const stream = video.srcObject;
    if (!stream || !("getVideoTracks" in stream)) return reset();
    const track = stream.getVideoTracks()[0];
    if (
      !track ||
      attempted.has(track) ||
      !track.enabled ||
      track.muted ||
      track.readyState !== "live"
    )
      return reset();
    if (slowTrack !== track) {
      slowTrack = track;
      return;
    }
    reset();
    try {
      const { frameRate, width, height } = track.getSettings();
      if (
        !frameRate ||
        frameRate <= 0 ||
        frameRate >= 8 ||
        !width ||
        !height ||
        !(Number(track.getCapabilities?.().frameRate?.max) >= 10) ||
        typeof track.applyConstraints !== "function"
      )
        return;
      const constraints = track.getConstraints();
      // Respect explicit limits. The app normally requests an ideal 24 FPS.
      const rate = constraints.frameRate;
      if (
        typeof rate === "object" &&
        (rate.exact !== undefined ||
          rate.max !== undefined ||
          rate.min !== undefined)
      )
        return;
      attempted.add(track);
      // Preserve the active camera, dimensions and other settings. A browser
      // that cannot satisfy the new range retains the existing live stream.
      void track
        .applyConstraints({
          ...constraints,
          width: { exact: width },
          height: { exact: height },
          frameRate: { min: 10, ideal: 24, max: 30 },
        })
        .catch(() => {});
    } catch {
      // Optional camera settings APIs can throw on restricted devices.
    }
  }
  return { sample, reset };
}
