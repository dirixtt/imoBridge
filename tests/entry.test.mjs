// Synthetic MediaPipe replies only. Run the same classic worker source used
// by scripts/assets.mjs with a controllable clock and a fake hand detector.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

const script = ts.transpileModule(
  readFileSync(
    new URL("../packages/vision/worker.ts", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;

function palm(side, x, score = 0.95) {
  return { side, score, x };
}
const one = palm("Left", 0.3),
  edge = palm("Right", 1.02),
  two = palm("Right", 0.78);

async function setup(apis = {}) {
  let now = 0;
  const replies = [],
    calls = [];
  const graph = {
    detectForVideo(frame, time) {
      const attempt = frame.attempts++;
      calls.push([frame.id, time]);
      now += frame.duration;
      const palms = frame.steps[attempt];
      if (!palms) throw Error("No second pass available");
      return {
        landmarks: palms.map(({ x }) =>
          Array.from({ length: 21 }, () => ({ x, y: 0.52, z: 0 })),
        ),
        handedness: palms.map(({ side, score }) => [
          { categoryName: side, score },
        ]),
      };
    },
  };
  const scope = {
    ...apis,
    self: { name: "uzsl" },
    OffscreenCanvas: class {
      getContext() {
        return { getExtension: () => null };
      }
    },
    onmessage: null,
    postMessage: (msg) => replies.push(msg),
    performance: { now: () => now },
    exports: {
      FilesetResolver: { forVisionTasks: async () => ({}) },
      HandLandmarker: { createFromOptions: async () => graph },
    },
  };
  runInNewContext(script, scope);
  await new Promise((resolve) => setImmediate(resolve));
  const ready = replies.shift();
  assert.equal(ready?.type, "ready");
  async function deliver(frame, time, epoch) {
    await scope.onmessage({ data: { time, epoch, frame } });
    assert.equal(replies.length, 1);
    const reply = replies.shift();
    assert.equal(reply.epoch, epoch);
    return reply;
  }
  async function capture(
    time,
    hands,
    { again, epoch = 0, duration = 45 } = {},
  ) {
    let closed = 0;
    const frame = {
      id: time,
      duration,
      steps: [hands, again],
      attempts: 0,
      close: () => closed++,
    };
    const reply = await deliver(frame, time, epoch);
    assert.equal(closed, 1);
    assert.equal(reply.type, "result");
    return reply;
  }
  return {
    ready,
    deliver,
    capture,
    calls,
    forget: () => scope.onmessage({ data: { type: "forget" } }),
  };
}

test("worker resizes wide and portrait captures once and falls back on unsupported resizing", async () => {
  class Frame {
    closed = 0;
    constructor(width, height) {
      this.displayWidth = width;
      this.displayHeight = height;
    }
    close() {
      this.closed++;
    }
  }
  const sizes = [];
  let closed = 0;
  const { ready, deliver, calls } = await setup({
    VideoFrame: Frame,
    async createImageBitmap(source, opts) {
      const { resizeWidth: width, resizeHeight: height } = opts;
      sizes.push([width, height, opts.resizeQuality]);
      if (source.displayWidth === 960) throw Error("No resize");
      return {
        width: source.displayWidth === 1280 ? 1280 : width,
        height,
        steps: [[one, two]],
        id: sizes.length,
        duration: 20,
        attempts: 0,
        close: () => closed++,
      };
    },
  });
  assert.equal(ready.resizeVideoFrame, true);
  for (const [time, width, height, type] of [
    [100, 854, 480, "result"],
    [200, 720, 1280, "result"],
    [300, 960, 720, "bitmapRequired"],
    [400, 1280, 720, "bitmapRequired"],
  ]) {
    const frame = new Frame(width, height);
    assert.equal((await deliver(frame, time, 3)).type, type);
    assert.equal(frame.closed, 1);
  }
  assert.deepEqual(sizes, [
    [640, 360, "low"],
    [360, 640, "low"],
    [640, 480, "low"],
    [640, 360, "low"],
  ]);
  assert.equal(closed, 3);
  assert.deepEqual(calls, [
    [1, 100],
    [2, 200],
  ]);
});

test("a clipped new hand can reappear on the same frame with only one observation", async () => {
  const { capture, calls } = await setup();
  await capture(100, [one]);
  await capture(200, [edge, one]);
  const result = await capture(300, [one], { again: [two, one] });
  assert.equal(result.hands.length, 2);
  assert.equal(result.hands[0].points[0].x, two.x);
  assert.equal(result.computeMs, 90);
  assert.deepEqual(calls, [
    [100, 100],
    [200, 200],
    [300, 300],
    [300, 301],
  ]);
  for (const start of [400, 1800]) {
    await capture(start, [one]);
    await capture(start + 100, [one, edge]);
    const next = await capture(start + 200, [one], { again: [one, two] });
    assert.equal(next.hands.length, start === 400 ? 1 : 2);
  }
});

test("ordinary loss, unreliable sides, pause, slow tracking and gaps skip the retry", async () => {
  for (const kind of [
    "exit",
    "weak",
    "pause",
    "epoch",
    "slow",
    "gap",
    "other",
    "initial",
  ]) {
    const { capture, calls, forget } = await setup();
    if (kind !== "initial") await capture(100, [one]);
    const incoming =
      kind === "exit" ? two : kind === "weak" ? palm("Right", 1.05, 0.4) : edge;
    await capture(200, [one, incoming]);
    if (kind === "pause") await forget();
    const reply = await capture(
      kind === "gap" ? 500 : 300,
      [kind === "other" ? two : one],
      {
        epoch: kind === "epoch" ? 1 : 0,
        duration: kind === "slow" ? 126 : 40,
        again: [one, two],
      },
    );
    assert.equal(reply.hands.length, 1, kind);
    assert.equal(calls.length, kind === "initial" ? 2 : 3, kind);
  }
});

test("a failed, ambiguous or inconsistent second look preserves the first detection", async () => {
  for (const again of [
    undefined,
    [],
    [one],
    [one, one],
    [one, edge],
    [one, palm("Right", 0.7, 0.4)],
    [palm("Left", 0.6), two],
  ]) {
    const { capture, calls } = await setup();
    await capture(100, [one]);
    await capture(200, [edge, one]);
    const result = await capture(300, [one], { again });
    assert.equal(calls.length, 4);
    assert.equal(result.hands.length, 1);
    assert.equal(result.hands[0].points[0].x, one.x);
    if (!again) {
      await capture(2000, [one]);
      await capture(2100, [edge, one]);
      await capture(2200, [one], { again: [one, two] });
      assert.equal(calls.length, 7);
    }
  }
});

test("context starts the independent pose helper alongside hands, serializes local fallback", async () => {
  const events = [];
  let failHelper, finishHands;
  const handsReady = new Promise((resolve) => {
    finishHands = resolve;
  });
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const scope = {
    self: { name: "context" },
    onmessage: null,
    navigator: { hardwareConcurrency: 2 },
    Worker: class {
      constructor() {
        failHelper = () => this.onmessage({ data: { type: "failure" } });
        events.push("helper");
      }
      terminate() {
        events.push("terminated");
      }
    },
    OffscreenCanvas: class {
      getContext() {
        return { getExtension: () => null };
      }
    },
    postMessage: (msg) => events.push(msg.type),
    exports: {
      FilesetResolver: { forVisionTasks: async () => ({}) },
      HandLandmarker: {
        createFromOptions: async () => {
          events.push("hands");
          await handsReady;
          return {};
        },
      },
      PoseLandmarker: {
        createFromOptions: async () => {
          events.push("pose");
          return {};
        },
      },
    },
  };
  runInNewContext(script, scope);
  await tick();
  assert.deepEqual(events, ["helper", "hands"]);
  failHelper();
  await tick();
  assert.deepEqual(events, ["helper", "hands", "terminated"]);
  finishHands();
  await tick();
  assert.deepEqual(events, ["helper", "hands", "terminated", "pose", "ready"]);
});
