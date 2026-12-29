// Single-threaded, same-origin CPU inference. Accept only the pinned release.
importScripts("/uzsl/ort.wasm.min.js");
let session, phases;
async function load(contract, expected) {
  const { sha256, shape } = contract;
  if (!/^[0-9a-f]{64}$/.test(sha256) || shape.join() !== "1,24,2,43")
    throw Error();
  const res = await fetch("/uzsl/" + sha256 + ".onnx", { redirect: "error" });
  if (!res.ok) throw Error();
  const bytes = await res.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (
    Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join("") !==
    sha256
  )
    throw Error();
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = self.location.origin + "/uzsl/";
  const model = await ort.InferenceSession.create(bytes, {
    executionProviders: ["wasm"],
  });
  if (
    model.inputNames.join() !== "hands" ||
    model.outputNames.join() !== expected
  )
    throw Error();
  return model;
}
async function checkOrder(data) {
  if (!phases || !(data instanceof Float32Array) || data.length !== 24 * 86)
    throw Error();
  const hands = new ort.Tensor("float32", data, [1, 24, 2, 43]);
  try {
    const { order } = await phases.run({ hands });
    try {
      if (order.data.length !== 24 || !order.data.every(Number.isFinite))
        throw Error();
      return Array.from(order.data);
    } finally {
      order.dispose();
    }
  } finally {
    hands.dispose();
  }
}
async function infer(data) {
  const hands = new ort.Tensor("float32", data, [1, 24, 2, 43]);
  try {
    const { logits, similarity } = await session.run({ hands });
    try {
      return {
        logits: Array.from(logits.data),
        similarity: Array.from(similarity.data),
      };
    } finally {
      logits.dispose();
      similarity.dispose();
    }
  } finally {
    hands.dispose();
  }
}
self.onmessage = async ({ data }) => {
  try {
    if (data.load) {
      session = await load(data.load, "logits,similarity");
      if (data.phases) phases = await load(data.phases, "order");
      self.postMessage({ ready: true });
      return;
    }
    const outputs = [];
    for (const sample of data.samples) outputs.push(await infer(sample));
    const order = data.order ? await checkOrder(data.order) : undefined;
    self.postMessage({ outputs, order });
  } catch {
    self.postMessage({ failed: true });
  }
};
