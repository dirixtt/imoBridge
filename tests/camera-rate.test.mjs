import assert from "node:assert/strict";
import test from "node:test";
import { cameraRateRecovery } from "../packages/vision/camera-rate.ts";

// Synthetic media devices. The real constraints API runs in browser.spec.
function fixture() {
  const calls = [];
  const track = {
    enabled: true,
    muted: false,
    readyState: "live",
    getSettings: () => ({ width: 640, height: 480, frameRate: 1 }),
    getCapabilities: () => ({ frameRate: { max: 24 } }),
    getConstraints: () => ({ facingMode: "user", frameRate: { ideal: 24 } }),
    async applyConstraints(value) {
      calls.push(value);
    },
  };
  const video = { srcObject: { getVideoTracks: () => [track] } };
  return { track, video, calls, ...cameraRateRecovery(video) };
}

test("slow input needs two consecutive windows on the same running camera", () => {
  const a = fixture(),
    b = fixture();
  const slow = () => a.sample(1, 1, 132);
  slow();
  a.reset();
  slow();
  for (const sample of [
    [24, 1, 110],
    [1, 20, 120],
    [1, 1, 1220],
    [0, 0, null],
    [null, 1, 96],
    [1, 0, 96],
    [8, 8, 65],
  ]) {
    a.sample(...sample);
    slow();
  }
  a.video.srcObject = b.video.srcObject;
  slow();
  assert.deepEqual(a.calls, []);
  assert.deepEqual(b.calls, []);
  slow();
  assert.deepEqual(b.calls, [
    {
      width: { exact: 640 },
      height: { exact: 480 },
      facingMode: "user",
      frameRate: { min: 10, ideal: 24, max: 30 },
    },
  ]);
  // A mode switch opens a new tracker on the same stream.
  b.sample(1, 1, 120);
  b.sample(1, 1, 120);
  assert.equal(b.calls.length, 1);
});

test("a slow CPU, limited camera or explicit frame limit cannot trigger a camera change", () => {
  for (const changes of [
    { enabled: false },
    { muted: true },
    { readyState: "ended" },
    { getSettings: () => ({ frameRate: 24, width: 640, height: 480 }) },
    { getSettings: () => ({ frameRate: 1 }) },
    { getCapabilities: undefined },
    { getCapabilities: () => ({ frameRate: { max: 5 } }) },
    {
      getCapabilities: () => {
        throw Error("unsupported");
      },
    },
    { getConstraints: () => ({ frameRate: { max: 5 } }) },
    { getConstraints: () => ({ frameRate: { exact: 1 } }) },
  ]) {
    const t = fixture();
    Object.assign(t.track, changes);
    for (let i = 0; i < 4; i++) t.sample(1, 1, 120);
    assert.equal(t.calls.length, 0);
  }
});

test("an unsupported rate and resolution combination cannot start a retry loop", async () => {
  const t = fixture();
  let calls = 0;
  t.track.applyConstraints = async () => {
    calls++;
    throw Error("overconstrained");
  };
  for (let i = 0; i < 5; i++) t.sample(1, null, 75);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);
  assert.equal(t.track.enabled, true);
});
