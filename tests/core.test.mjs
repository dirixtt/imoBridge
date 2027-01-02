import test from "node:test";
import assert from "node:assert/strict";
import { Player, testTone, canRoute } from "../packages/audio/playback.ts";
import {
  speechHandler,
  serviceStatus,
  getProvider,
} from "../packages/audio/server.ts";
import { noModel } from "../packages/recognition/index.ts";
import { cameraError, release } from "../packages/vision/camera.ts";

// Synthetic media fixtures only. No recordings or device access.
function harness() {
  const events = [],
    plays = [];
  const audio = {
    sinkId: "",
    setSinkId: async (id) => {
      audio.sinkId = id;
    },
    play: async () => {
      plays.push(audio.sinkId);
      audio.onplaying();
    },
    pause() {},
    removeAttribute() {},
    load() {},
  };
  const player = new Player(
    (s) => events.push(s),
    async () => ["test-cable"],
    () => audio,
  );
  return { player, audio, events, plays };
}
test("missing recognition model stays silent", async () => {
  assert.equal(noModel.manifest, null);
  assert.equal(await noModel.predict([new Float32Array(42)]), null);
});
test("camera failures and track cleanup", () => {
  assert.deepEqual(
    ["NotAllowedError", "NotReadableError", "NotFoundError", "Other"].map(
      cameraError,
    ),
    ["denied", "busy", "missing", "lost"],
  );
  let stops = 0;
  const track = {
    onended() {},
    stop() {
      stops++;
    },
  };
  release({ getTracks: () => [track] });
  assert.equal(stops, 1);
  assert.equal(track.onended, null);
});
test("tone is a low amplitude 650 ms mono WAV", async () => {
  const bytes = await testTone().arrayBuffer();
  const wav = new DataView(bytes);
  assert.equal(wav.getUint32(24, true), 24000);
  const pcm = new Int16Array(bytes, 44);
  assert.equal(pcm.length, 15600);
  assert.equal(Math.max(...pcm.map(Math.abs)), 2000);
});
test("default playback works without routing API, explicit sink fails closed", async () => {
  const { audio, player, plays, events } = harness();
  delete audio.setSinkId;
  assert.equal(canRoute(audio), false);
  await player.play(testTone);
  audio.onended();
  player.choose("test-cable");
  await player.play(testTone);
  assert.deepEqual(plays, [""]);
  assert.equal(events.at(-1), "routeError");
});
test("route rejection never retries on speakers", async () => {
  const { audio, player, plays, events } = harness();
  audio.setSinkId = async () => {
    throw Error();
  };
  player.choose("test-cable");
  await player.play(testTone);
  assert.deepEqual(plays, []);
  assert.equal(events.at(-1), "routeError");
});
test("removed cable cancels playback until explicit reselection", async () => {
  const { player, events, plays } = harness();
  player.choose("test-cable");
  await player.play(testTone);
  assert.equal(player.checkDevices([]), false);
  await player.play(testTone);
  assert.equal(events.at(-1), "removed");
  assert.deepEqual(plays, ["test-cable"]);
  player.choose("");
  assert.equal(events.at(-1), "idle");
  await player.play(testTone);
  assert.equal(plays.length, 2);
});
test("repeated clicks never enqueue duplicates and interruptions release the job", async () => {
  const { audio, player, plays, events } = harness();
  await Promise.all([player.play(testTone), player.play(testTone)]);
  await player.play(testTone);
  assert.equal(plays.length, 1);
  audio.onpause();
  assert.equal(events.at(-1), "stopped");
  await player.play(testTone);
  audio.onerror();
  assert.equal(events.at(-1), "failed");
  audio.play = async () => {
    throw Error();
  };
  await player.play(testTone);
  assert.equal(events.at(-1), "failed");
});
test("mute aborts a pending speech request, stale completions cannot play", async () => {
  const { player, plays, events } = harness();
  let signal;
  const { promise, resolve } = Promise.withResolvers();
  const pending = player.play((s) => {
    signal = s;
    return promise;
  });
  player.mute(true);
  assert.ok(signal.aborted);
  resolve(testTone());
  await pending;
  await player.play(testTone);
  assert.deepEqual(plays, []);
  assert.equal(events.at(-1), "muted");
  player.mute(false);
  await player.play(testTone);
  assert.equal(plays.length, 1);
  player.mute(true);
  assert.equal(events.at(-1), "muted");
});
test("stop while switching sink discards old audio", async () => {
  const { player, audio, plays } = harness();
  player.choose("test-cable");
  audio.setSinkId = async (id) => {
    audio.sinkId = id;
    player.stop();
  };
  await player.play(testTone);
  assert.deepEqual(plays, []);
});
const request = (text, headers = {}) =>
  new Request("http://localhost/api/speech", {
    method: "POST",
    body: JSON.stringify({ text }),
    headers: { "content-type": "application/json", ...headers },
  });
test("speech configuration and privacy limits", async () => {
  const handler = speechHandler(() => ({
    synthesize: async () => {
      throw Error("private");
    },
  }));
  assert.equal((await speechHandler(() => null)(request("x"))).status, 503);
  assert.equal(
    (await handler(request("x", { origin: "https://elsewhere.example" })))
      .status,
    403,
  );
  assert.equal(
    (await handler(request("x", { "content-type": "text/plain" }))).status,
    415,
  );
  for (const [input, status] of [
    ["", 400],
    ["x".repeat(501), 400],
    ["y".repeat(5000), 413],
    ["x", 502],
  ]) {
    const res = await handler(request(input));
    assert.equal(res.status, status);
    assert.equal(await res.text(), "");
  }
});
test("speech limit is enforced before provider access", async () => {
  let calls = 0;
  const handler = speechHandler(() => ({
    synthesize: async () => {
      calls++;
      return testTone();
    },
  }));
  for (let i = 0; i < 15; i++)
    assert.equal((await handler(request("x"))).status, 200);
  assert.equal((await handler(request("x"))).status, 429);
  assert.equal(calls, 15);
});
test("synthetic Azure transport escapes SSML, keeps secrets server-side", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.ok(url.startsWith("https://testregion.tts.speech.microsoft.com/"));
    assert.match(options.body, /&lt;hello&gt;&amp;/);
    assert.equal(options.headers["Ocp-Apim-Subscription-Key"], "dummy");
    return new Response(new Blob(["fixture"], { type: "audio/mpeg" }));
  });
  process.env.AZURE_SPEECH_KEY = "dummy";
  process.env.AZURE_SPEECH_REGION = "testregion";
  const res = await speechHandler(getProvider)(request("<hello>&"));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "fixture");
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("the public speech status reveals only whether it is configured", async () => {
  const off = await serviceStatus(() => null)();
  assert.deepEqual(await off.json(), { ready: false });
  const on = serviceStatus(() => ({ synthesize: () => new Blob() }))();
  assert.deepEqual(await on.json(), { ready: true });
  assert.equal(on.headers.get("cache-control"), "no-store");
});
