import assert from "node:assert/strict";
import test from "node:test";
import { serviceStatus, textHandler } from "../packages/audio/server.ts";
import { getTranslator, respond } from "../packages/sentence/server.ts";
import policy from "../packages/recognition/uzsl-model.json" with { type: "json" };
import newWords from "../packages/recognition/new-words.json" with { type: "json" };

const request = (text, headers = {}) =>
  new Request("http://localhost/api/sentence", {
    method: "POST",
    body: JSON.stringify({ text }),
    headers: { "content-type": "application/json", ...headers },
  });
const handler = () => textHandler(getTranslator, respond, 30);
function configure(t) {
  process.env.ANTHROPIC_API_KEY = "dummy";
  process.env.ANTHROPIC_MODEL = "test-model";
  t.after(() => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_MODEL;
  });
}
function reply(t, sentences, changes = {}) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: String(url), options, body: JSON.parse(options.body) });
    return Response.json({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "test-model",
      content: [{ type: "text", text: JSON.stringify({ sentences }) }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
      ...changes,
    });
  });
  return calls;
}

test("sentences need both settings and reveal neither", async (t) => {
  configure(t);
  const status = serviceStatus(getTranslator);
  assert.deepEqual(await status().json(), { ready: true });
  delete process.env.ANTHROPIC_MODEL;
  assert.deepEqual(await status().json(), { ready: false });
  assert.equal((await handler()(request("Ota Kutmoq"))).status, 503);
});

test("only the words are sent and the key stays on the server", async (t) => {
  configure(t);
  const calls = reply(t, [
    " Otam  kutyapti. ",
    "Otam kutyapti.",
    "Otamni kutyapman.",
    "x",
  ]);
  const res = await handler()(request("Ota Kutmoq"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  // Repeated readings are dropped and never more than two are offered.
  assert.deepEqual(await res.json(), {
    sentences: ["Otam kutyapti.", "Otamni kutyapman."],
  });
  assert.equal(calls.length, 1);
  const { url, options, body } = calls[0];
  assert.match(url, /\/v1\/messages/);
  assert.equal(
    new Headers(options.headers).get("authorization"),
    "Bearer dummy",
  );
  assert.equal(body.model, "test-model");
  assert.deepEqual(body.messages, [{ role: "user", content: "Ota Kutmoq" }]);
  assert.equal(body.output_config.format.type, "json_schema");
});

test("an unfinished or declined reply never becomes a sentence", async (t) => {
  configure(t);
  for (const stop_reason of [
    "refusal",
    "max_tokens",
    "schema_enforcement_failed",
  ]) {
    reply(t, ["Otam kutyapti."], { stop_reason });
    const res = await handler()(request("Ota Kutmoq"));
    assert.equal(res.status, 502);
    assert.equal(await res.text(), "");
  }
});

test("another site cannot use the sentence service", async (t) => {
  configure(t);
  const calls = reply(t, ["x"]);
  const res = await handler()(
    request("Ota Kutmoq", { origin: "https://elsewhere.example" }),
  );
  assert.equal(res.status, 403);
  assert.equal(calls.length, 0);
});

test("new recording words are not in the vocabulary yet", () => {
  assert.equal(new Set(newWords).size, newWords.length);
  for (const word of newWords) assert.ok(!policy.labels.includes(word), word);
});
