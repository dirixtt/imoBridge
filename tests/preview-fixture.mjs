// Inject only the video callback clock. Actual frames, timestamps, playback
// counters, worker messages and model results still come from the browser.
export function previewFixture(mode) {
  const video = document.querySelector("video");
  if (mode === "missing") {
    video.requestVideoFrameCallback = undefined;
    return;
  }
  const request = video.requestVideoFrameCallback.bind(video);
  const cancel = video.cancelVideoFrameCallback.bind(video);
  const active = new Map();
  let id = 0;
  window.previewDelay = 1000;
  video.requestVideoFrameCallback = (cb) => {
    const key = ++id;
    const due = performance.now() + window.previewDelay;
    function check(time, metadata) {
      if (!active.has(key)) return;
      if (performance.now() < due && window.previewDelay) {
        active.set(key, request(check));
        return;
      }
      active.delete(key);
      cb(time, metadata);
    }
    active.set(key, request(check));
    return key;
  };
  video.cancelVideoFrameCallback = (key) => {
    if (active.has(key)) cancel(active.get(key));
    active.delete(key);
  };
}
