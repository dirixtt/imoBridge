import test from "node:test";
import assert from "node:assert/strict";
import {
  SignCapture,
  packRows,
  personCode,
  shuffled,
} from "../packages/recognition/capture.ts";

// Synthetic rows only. The right hand sits at a chosen place.
function hand(x, y, second) {
  const row = new Float32Array(86);
  // Twenty-one points up from the wrist, with a palm of 0.09.
  for (let k = 0; k < 42; k += 2) {
    row[k] = x;
    row[k + 1] = y - 0.005 * k;
  }
  row[42] = 1;
  if (second) {
    for (let k = 43; k < 85; k += 2) {
      row[k] = second[0];
      row[k + 1] = second[1] - 0.005 * (k - 43);
    }
    row[85] = 1;
  }
  return row;
}
const none = new Float32Array(86);
function player() {
  const capture = new SignCapture();
  let time = 0;
  return {
    capture,
    skip: (ms) => (time += ms),
    now: () => time,
    run(n, at, step = 80) {
      const events = [];
      for (let i = 0; i < n; i++)
        events.push(capture.push((time += step), at(i)));
      return events;
    },
  };
}
const wave = (i) => hand(0.4 + 0.04 * (i % 5), 0.5);

test("one sign between two rests is cut with a small margin", () => {
  const { run } = player();
  const wait = run(20, () => none);
  assert.equal(wait[0], "rest");
  assert.equal(wait.at(-1), "go");
  assert.ok(run(20, wave).every((e) => e === "signing"));
  const end = run(12, () => none);
  const { clip } = end.find((e) => e.clip);
  assert.ok(clip.times[0] === 0 && clip.times.length === clip.rows.length);
  const seen = clip.rows.filter((r) => r[42]).length;
  assert.equal(seen, 20);
  assert.ok(clip.rows.length - seen <= 7);
  // The next word waits for its own rest and reading time.
  assert.equal(end.at(-1), "rest");
});

test("hands that rest inside the picture do not start a sign until they move away", () => {
  const { run } = player();
  const rest = () => hand(0.4, 0.9, [0.6, 0.9]);
  assert.equal(run(25, rest).at(-1), "go");
  assert.equal(
    run(10, (i) => hand(0.4 + i * 0.001, 0.9, [0.6, 0.9])).at(-1),
    "go",
  );
  assert.equal(
    run(15, (i) => hand(0.4, 0.5 - 0.02 * (i % 4), [0.6, 0.9])).at(-1),
    "signing",
  );
  assert.ok(run(12, rest).some((e) => e.clip));
});

test("folded hands that the tracker counts as one or two still count as rest", () => {
  const { run } = player();
  const folded = (i) =>
    hand(0.45, 0.9 + 0.004 * (i % 3), i % 3 ? undefined : [0.5, 0.92]);
  assert.equal(run(25, folded).at(-1), "go");
  assert.equal(run(20, folded).at(-1), "go");
  run(12, (i) => hand(0.45, 0.6 - 0.03 * (i % 5), [0.5, 0.92]));
  assert.ok(run(12, folded).some((e) => e.clip));
});

test("a second hand entering beside a resting one starts the sign", () => {
  const { run } = player();
  run(25, () => hand(0.4, 0.9));
  assert.equal(run(1, () => hand(0.4, 0.9, [0.6, 0.5]))[0], "signing");
});

test("moving hands hold back the cue and a held pose ends the sign", () => {
  const { run } = player();
  assert.ok(run(40, wave).every((e) => e === "rest"));
  run(20, () => none);
  run(8, wave);
  const held = run(25, () => hand(0.5, 0.4));
  const { clip } = held.find((e) => e.clip);
  // Only the start of the hold belongs to the sign.
  assert.ok(clip.times.at(-1) < 8 * 80 + 1000);
});

test("a flicker, an endless movement and lost frames ask for another try", () => {
  let p = player();
  p.run(20, () => none);
  p.run(2, wave);
  assert.ok(p.run(12, () => none).includes("short"));
  p = player();
  p.run(20, () => none);
  assert.ok(p.run(120, wave).includes("long"));
  p = player();
  p.run(20, () => none);
  p.run(8, wave);
  p.skip(2000);
  assert.equal(p.run(1, wave)[0], "interrupted");
});

test("a silent tracker on an unchanged empty picture still gives the cue", () => {
  const p = player();
  p.run(2, () => none);
  assert.equal(p.capture.idle(p.now() + 300), "rest");
  assert.equal(p.capture.idle(p.now() + 1500), "go");
  p.skip(4000);
  assert.equal(p.run(1, wave)[0], "signing");
});

test("rows are stored at a ten-thousandth of the picture", () => {
  const row = hand(0.12345, -0.05);
  const bytes = Buffer.from(packRows([none, row]), "base64");
  assert.equal(bytes.length, 2 * 86 * 2);
  assert.equal(bytes.readInt16LE(86 * 2), 1235);
  assert.equal(bytes.readInt16LE(87 * 2), -500);
  assert.equal(bytes.readInt16LE((86 + 42) * 2), 10000);
});

test("the order is stable for one code and differs between people", () => {
  const words = Array.from({ length: 90 }, (_, i) => i);
  const a = shuffled(words, "K7M2QF");
  assert.deepEqual(a, shuffled(words, "K7M2QF"));
  assert.notDeepEqual(a, shuffled(words, "K7M2QG"));
  assert.deepEqual(
    [...a].sort((x, y) => x - y),
    words,
  );
  assert.match(
    personCode(new Uint8Array([0, 30, 31, 255, 9, 8])),
    /^[2-9A-Z]{6}$/,
  );
});
