// Single-threaded, same-origin CPU inference. Accept only the pinned release.
importScripts("/uzsl/ort.wasm.min.js");
let session, phases, boundaries;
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
async function checkWindow(net, name, data) {
  if (!net || !(data instanceof Float32Array) || data.length !== 24 * 86)
    throw Error();
  const hands = new ort.Tensor("float32", data, [1, 24, 2, 43]);
  try {
    const output = (await net.run({ hands }))[name];
    try {
      if (output.data.length !== 24 || !output.data.every(Number.isFinite))
        throw Error();
      return Array.from(output.data);
    } finally {
      output.dispose();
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
      if (data.boundary) boundaries = await load(data.boundary, "starts");
      self.postMessage({ ready: true });
      return;
    }
    const outputs = [];
    for (const sample of data.samples) outputs.push(await infer(sample));
    const order = data.order
      ? await checkWindow(phases, "order", data.order)
      : undefined;
    const starts = data.trace
      ? await checkWindow(boundaries, "starts", data.trace)
      : undefined;
    self.postMessage({ outputs, order, starts });
  } catch {
    self.postMessage({ failed: true });
  }
};
