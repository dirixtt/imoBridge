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

test("synthetic UzSL capture falls back without counting rejected frames or queuing stale images", async (t) => {
  let callback,
    latest,
    now = 100,
    index = 0;
  const closed = [],
    sent = [],
    observed = [];
  const video = {
    videoWidth: 640,
    videoHeight: 480,
    readyState: 4,
    requestVideoFrameCallback(fn) {
      callback = fn;
      return 1;
    },
    cancelVideoFrameCallback() {},
  };
  const worker = {
    postMessage({ frame }, transfer) {
      assert.equal(transfer[0], frame);
      if (frame instanceof VideoFrame && index === 6)
        throw Error("No transfer");
      sent.push(frame);
    },
    terminate() {},
  };
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  globalThis.Worker = function () {
    return worker;
  };
  globalThis.VideoFrame = class {
    displayWidth = 640;
    displayHeight = 480;
    id = index;
    close() {
      closed.push(this.id);
    }
  };
  globalThis.createImageBitmap = async (_, opts) => ({ id: index, opts });
  const start = () => {
    const tracker = trackVideo(
      video,
      (v) => (latest = v),
      (time) => observed.push(time),
      "uzsl",
    );
    worker.onmessage({
      data: { type: "ready", gestures: false, videoFrame: true },
    });
    return tracker;
  };
  let tracker = start();
  t.after(() => {
    tracker.dispose();
    delete globalThis.Worker;
    delete globalThis.VideoFrame;
    delete globalThis.createImageBitmap;
  });
  const tick = (ms) => {
    now += ms;
    t.mock.timers.tick(ms);
  };
  const show = async () => {
    tick(100);
    index++;
    callback();
  };
  const reply = (bodyMs) =>
    worker.onmessage({
      data: {
        type: "result",
        epoch: 0,
        hands: [],
        poses: [],
        computeMs: 13.5,
        bodyMs,
      },
    });
  await show();
  await show();
  await show();
  assert.equal(sent.length, 1);
  assert.ok(sent[0] instanceof VideoFrame);
  worker.onmessage({ data: { type: "bitmapRequired", epoch: 0 } });
  await Promise.resolve();
  assert.deepEqual(observed, []);
  tick(20);
  reply(9);
  await show();
  tick(20);
  reply();
  assert.deepEqual(
    sent.map((f) => f.id),
    [1, 3, 4],
  );
  assert.ok(sent.slice(1).every((f) => !(f instanceof VideoFrame)));
  tick(1560);
  assert.equal(latest.fps, 1);
  assert.deepEqual(latest.rates.timing, {
    prepareMs: 0,
    computeMs: 13.5,
    firstMs: 14,
    context: { handsMs: 9, bodyMs: 9 },
  });
  await show();
  reply();
  tick(1900);
  assert.deepEqual(latest.rates.timing, { prepareMs: 0, computeMs: 13.5 });
  tick(2000);
  assert.equal(latest.rates.timing, undefined);
  tracker.dispose();
  tracker = start();
  await show();
  assert.deepEqual(closed, [6]);
  assert.equal(sent.at(-1).id, 6);
  assert.ok(!(sent.at(-1) instanceof VideoFrame));
  reply();
  tracker.dispose();
  video.videoWidth = 1280;
  video.videoHeight = 960;
  tracker = start();
  await show();
  assert.equal(sent.at(-1).opts.resizeWidth, 640);
  assert.equal(sent.at(-1).opts.resizeHeight, 480);
});
