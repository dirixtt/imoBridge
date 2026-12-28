import test from "node:test";
import assert from "node:assert/strict";
import { trackVideo } from "../packages/vision/camera.ts";

test("synthetic video skips queued frames, counts completions and ignores pre-pause replies", async (t) => {
  let now = 100,
    frames = 0,
    callback;
  const sent = [],
    seen = [];
  let latest;
  const video = {
    videoWidth: 640,
    videoHeight: 480,
    readyState: 4,
    getVideoPlaybackQuality: () => ({ totalVideoFrames: frames }),
    requestVideoFrameCallback(fn) {
      callback = fn;
      return 1;
    },
    cancelVideoFrameCallback() {
      callback = null;
    },
  };
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const worker = {
    postMessage({ frame }) {
      sent.push(frame.index);
    },
    terminate() {},
  };
  globalThis.Worker = function () {
    return worker;
  };
  globalThis.createImageBitmap = async () => ({ index: frames });
  const tracker = trackVideo(
    video,
    (value) => {
      latest = value;
    },
    (time) => seen.push(time),
  );
  t.after(() => {
    tracker.dispose();
    delete globalThis.Worker;
    delete globalThis.createImageBitmap;
  });
  const advance = (ms) => {
    now += ms;
    t.mock.timers.tick(ms);
  };
  const present = async (ms) => {
    advance(ms);
    frames++;
    callback();
  };
  const reply = (epoch = 0) =>
    worker.onmessage({ data: { type: "result", epoch, hands: [], poses: [] } });
  worker.onmessage({ data: { type: "ready", gestures: false } });
  await present(40);
  await present(40);
  await present(40);
  assert.deepEqual(sent, [1]);
  reply();
  await Promise.resolve();
  assert.deepEqual(sent, [1, 3]);
  reply();
  await present(20);
  assert.deepEqual(sent, [1, 3]);
  advance(50);
  await Promise.resolve();
  assert.deepEqual(sent, [1, 3, 4]);
  advance(1810);
  assert.equal(latest.fps, 1);
  assert.deepEqual(latest.rates, { received: 2, preview: 2, analysisMs: 40 });
  advance(2000);
  assert.equal(latest.fps, 0);
  assert.equal(latest.rates.analysisMs, null);
  tracker.enable(false);
  assert.equal(callback, null);
  assert.equal(latest.rates, undefined);
  tracker.enable(true);
  reply();
  assert.deepEqual(seen, [140, 220]);
  await present(40);
  reply(2);
  assert.deepEqual(seen, [140, 220, 4140]);
  advance(1960);
  assert.equal(latest.fps, 0.5);
  assert.equal(latest.rates.received, 0.5);
  assert.equal(latest.rates.preview, 0.5);
  tracker.dispose();
  assert.equal(callback, null);
});
