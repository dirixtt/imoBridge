import test from "node:test";
import assert from "node:assert/strict";
import { trackVideo } from "../packages/vision/camera.ts";

import { IsolatedSigns, packHands } from "../packages/recognition/live.ts";
import { RollingSigns } from "../packages/recognition/stream.ts";
import policy from "../packages/recognition/uzsl-model.json" with { type: "json" };
import phases from "../packages/recognition/uzsl-phases.json" with { type: "json" };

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
  tracker.recordInference(2.4);
  tracker.recordInference(5);
  tracker.recordInference(Number.NaN);
  tracker.recordInference(-1);
  advance(2000);
  assert.equal(latest.rates.classifierMs, 3.7);
  assert.equal(latest.fps, 0);
  assert.equal(latest.rates.analysisMs, null);
  tracker.enable(false);
  assert.equal(callback, null);
  assert.equal(latest.rates, undefined);
  tracker.recordInference(200);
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
  assert.equal(latest.rates.classifierMs, undefined);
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
  const reply = (bodyMs, handsMs) =>
    worker.onmessage({
      data: {
        type: "result",
        epoch: 0,
        hands: [],
        poses: [],
        computeMs: 13.5,
        bodyMs,
        handsMs,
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
    firstMs: 20,
    context: { handsMs: 9, bodyMs: 9 },
  });
  await show();
  // 12 ms of hands and 9 ms of pose overlap in 13.5 ms of wall time.
  reply(9, 12);
  tick(1900);
  assert.deepEqual(latest.rates.timing, {
    prepareMs: 0,
    computeMs: 13.5,
    context: { handsMs: 12, bodyMs: 9 },
  });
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
// A cold graph can spend several seconds on its first frame. Its reply
// must count as completed work without becoming the start of a new sign.
test("cold tracker timings stay truthful and a fresh movement works immediately", async (t) => {
  let now = 100,
    next,
    latest;
  const sent = [],
    seen = [];
  const video = {
    videoWidth: 640,
    videoHeight: 480,
    readyState: 4,
    requestVideoFrameCallback(fn) {
      next = fn;
      return 1;
    },
    cancelVideoFrameCallback() {
      next = undefined;
    },
  };
  const worker = {
    postMessage({ time }) {
      sent.push(time);
    },
    terminate() {},
  };
  globalThis.Worker = function () {
    return worker;
  };
  globalThis.createImageBitmap = async () => ({ close() {} });
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  t.mock.method(performance, "now", () => now);
  const isolated = new IsolatedSigns(policy);
  const rolling = new RollingSigns(policy, phases.rollingMargin);
  const tracker = trackVideo(
    video,
    (frame) => (latest = frame),
    (time, hands) => {
      seen.push(time);
      const row = packHands(hands, 4 / 3);
      assert.notEqual(isolated.push(time, row), "interrupted");
      assert.notEqual(rolling.push(time, row), "interrupted");
    },
    "uzsl",
  );
  t.after(() => {
    tracker.dispose();
    delete globalThis.Worker;
    delete globalThis.createImageBitmap;
  });
  const tick = async (ms) => {
    now += ms;
    t.mock.timers.tick(ms);
    next();
    await Promise.resolve();
  };
  const result = (i, computeMs = 50) =>
    worker.onmessage({
      data: {
        type: "result",
        epoch: 0,
        computeMs,
        poses: [],
        hands: [
          {
            side: "Right",
            confidence: 1,
            points: Array.from({ length: 21 }, () => ({
              x: 0.2 + 0.04 * i,
              y: 0.5,
              z: 0,
            })),
          },
        ],
      },
    });
  worker.onmessage({ data: { type: "ready", gestures: false } });
  await tick(0);
  for (let i = 0; i < 6; i++) await tick(2000);
  assert.equal(latest.fps, 0);
  assert.equal(latest.rates.startup, "waiting");
  assert.deepEqual(sent, [100]);
  result(0, 12000);
  await Promise.resolve();
  assert.deepEqual(sent, [100, 12100]);
  assert.equal(latest.hands.length, 0);
  for (let i = 1; i <= 16; i++) {
    result(i);
    await tick(125);
  }
  assert.equal(seen[0], 12100);
  assert.equal(seen.length, 16);
  assert.equal(latest.fps, 9);
  assert.equal(latest.rates.startup, "first");
  assert.equal(latest.rates.timing.firstMs, 12000);
  assert.equal(isolated.complete().reviewOnly, false);
  assert.ok(rolling.next());
  await tick(2000);
  assert.equal(latest.rates.startup, undefined);
  assert.equal(latest.fps, 0);
});

test("idle probes cannot count as analyses, supply neutral or survive pause", async (t) => {
  let now = 100,
    next,
    latest;
  const sent = [],
    observed = [];
  const worker = {
    postMessage(data) {
      sent.push(data);
    },
    terminate() {},
  };
  globalThis.Worker = function () {
    return worker;
  };
  globalThis.createImageBitmap = async () => ({ close() {} });
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const video = {
    videoWidth: 640,
    videoHeight: 480,
    readyState: 4,
    requestVideoFrameCallback(cb) {
      next = cb;
      return 1;
    },
    cancelVideoFrameCallback() {},
  };
  const tracker = trackVideo(
    video,
    (f) => {
      latest = f;
    },
    (time) => observed.push(time),
    "uzsl",
  );
  t.after(() => {
    tracker.dispose();
    delete globalThis.Worker;
    delete globalThis.createImageBitmap;
  });
  worker.onmessage({
    data: { type: "ready", gestures: false, idleProbe: true },
  });
  const show = async (ms) => {
    now += ms;
    t.mock.timers.tick(ms);
    next();
    await Promise.resolve();
  };
  function reply(type = "result", hands = [], epoch = 0) {
    worker.onmessage({ data: { type, epoch, hands, poses: [] } });
  }
  for (let i = 0; i < 10; i++) {
    await show(i === 0 ? 0 : 100);
    assert.equal(sent.at(-1).checkIdle, false);
    reply();
  }
  for (let i = 0; i < 10; i++) {
    await show(100);
    assert.equal(sent.at(-1).checkIdle, true);
    reply(i % 2 ? "unchanged" : "result");
  }
  await show(100);
  assert.equal(observed.length, 15);
  assert.equal(latest.fps, 8); // 15 actual completions in two seconds
  assert.equal(latest.rates.saving, true);
  reply("result", [
    {
      points: Array.from({ length: 21 }, () => ({ x: 0.4, y: 0.4, z: 0 })),
      side: "Right",
      confidence: 1,
    },
  ]);
  await show(100);
  assert.equal(sent.at(-1).checkIdle, false);
  reply();
  await show(1100);
  assert.equal(sent.at(-1).checkIdle, true);
  tracker.enable(false);
  assert.deepEqual(sent.at(-1), { type: "forget" });
  tracker.enable(true);
  await show(100);
  reply("unchanged"); // late reply from the old epoch
  await Promise.resolve();
  assert.equal(sent.at(-1).epoch, 2);
  assert.equal(sent.at(-1).checkIdle, false);
  reply("result", [], 2);
  assert.equal(observed.length, 18);
});

test("synthetic slow callbacks use unique timestamps and never queue, replay, or poll through a pause", (t) => {
  let now = 100,
    frames = 0,
    timestamp = 0,
    callback,
    latest;
  const sent = [],
    closed = [],
    seen = [];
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
  const worker = {
    postMessage({ frame }) {
      sent.push(frame.timestamp);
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
    timestamp = timestamp;
    close() {
      closed.push(this.timestamp);
    }
  };
  const tracker = trackVideo(
    video,
    (state) => {
      latest = state;
    },
    (time) => seen.push(time),
    "context",
  );
  t.after(() => {
    tracker.dispose();
    delete globalThis.Worker;
    delete globalThis.VideoFrame;
  });
  const advance = (ms) => {
    now += ms;
    t.mock.timers.tick(ms);
  };
  const reply = (epoch = 0) =>
    worker.onmessage({ data: { type: "result", epoch, hands: [], poses: [] } });
  worker.onmessage({
    data: { type: "ready", videoFrame: true, gestures: false },
  });
  frames = 1;
  timestamp = 100;
  callback();
  reply();
  frames = 48;
  timestamp = 200;
  advance(2000);
  assert.equal(latest.fps, 0.5);
  assert.equal(latest.rates.preview, 0.5);
  assert.equal(latest.rates.independent, undefined);
  advance(100);
  assert.deepEqual(sent, [100, 200]);
  // A slow worker sees only the newest timestamp at completion.
  frames += 8;
  timestamp = 300;
  advance(150);
  frames += 8;
  timestamp = 400;
  advance(150);
  assert.deepEqual(sent, [100, 200]);
  reply();
  reply();
  advance(100);
  callback(); // The preview catches up to the already processed frame.
  frames++;
  advance(100); // The delivery counter can also include drops.
  assert.deepEqual(sent, [100, 200, 400]);
  assert.ok(closed.includes(400));
  assert.equal(seen.length, 3);
  frames += 24;
  advance(1400);
  assert.equal(latest.rates.independent, true);
  assert.equal(latest.fps, 1);
  assert.equal(latest.rates.preview, 0.5);
  timestamp = 500;
  frames++;
  advance(100);
  assert.equal(sent.at(-1), 500);
  tracker.enable(false);
  assert.equal(callback, null);
  timestamp = 600;
  frames += 48;
  advance(2300);
  reply(); // Old capture must not enter the next session.
  assert.equal(seen.length, 3);
  tracker.enable(true);
  advance(200);
  assert.equal(sent.at(-1), 500);
  callback();
  reply(2);
  assert.equal(sent.at(-1), 600);
  tracker.dispose();
  frames += 30;
  timestamp = 700;
  advance(2500);
  assert.equal(sent.at(-1), 600);
});

test("without video callbacks the playback clock alone cannot confirm the same still hand", async (t) => {
  let now = 10,
    delivered = 1,
    tick,
    state;
  const sent = [];
  const video = {
    currentTime: 0,
    videoWidth: 640,
    videoHeight: 480,
    readyState: 4,
    getVideoPlaybackQuality: () => ({ totalVideoFrames: delivered }),
  };
  const worker = {
    postMessage({ frame }) {
      sent.push(frame.number);
    },
    terminate() {},
  };
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  globalThis.requestAnimationFrame = (fn) => {
    tick = fn;
    return 1;
  };
  globalThis.cancelAnimationFrame = () => {
    tick = null;
  };
  globalThis.Worker = function () {
    return worker;
  };
  globalThis.createImageBitmap = async () => ({ number: delivered });
  const tracker = trackVideo(video, (s) => {
    state = s;
  });
  t.after(() => {
    tracker.dispose();
    delete globalThis.Worker;
    delete globalThis.createImageBitmap;
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  worker.onmessage({ data: { type: "ready", gestures: true } });
  for (let i = 0; i < 40; i++) {
    now += 100;
    video.currentTime += 0.1;
    t.mock.timers.tick(100);
    if (i === 8) delivered++;
    const count = sent.length;
    tick();
    await Promise.resolve();
    if (sent.length !== count)
      worker.onmessage({
        data: { type: "result", epoch: 0, hands: [], poses: [] },
      });
  }
  assert.deepEqual(sent, [1, 2]);
  assert.equal(state.rates.preview, null);
  assert.equal(state.rates.received, 0);
  assert.equal(state.fps, 0);
  tracker.dispose();
  assert.equal(tick, null);
});
