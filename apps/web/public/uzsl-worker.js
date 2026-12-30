// Single-threaded, same-origin CPU inference. Accept only the pinned release.
importScripts("/uzsl/ort.wasm.min.js");
let session, phases, boundaries, maxBatch;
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
// Only combine windows from one capture endpoint. Waiting for more frames
// here would increase latency and could mix distinct gestures.
async function infer(samples) {
  const count = samples.length;
  const width = 24 * 86;
  if (
    !Array.isArray(samples) ||
    !count ||
    count > maxBatch ||
    samples.some((s) => !(s instanceof Float32Array) || s.length !== width)
  )
    throw Error();
  const data = count === 1 ? samples[0] : new Float32Array(count * width);
  if (count > 1) samples.forEach((s, i) => data.set(s, i * width));
  const hands = new ort.Tensor("float32", data, [count, 24, 2, 43]);
  try {
    const { logits, similarity } = await session.run({ hands });
    try {
      for (const t of [logits, similarity]) {
        if (
          t.dims.length !== 2 ||
          t.dims[0] !== count ||
          t.dims[1] !== 21 ||
          !t.data.every(Number.isFinite)
        )
          throw Error();
      }
      return samples.map((_, i) => ({
        logits: Array.from(logits.data.subarray(i * 21, (i + 1) * 21)),
        similarity: Array.from(similarity.data.subarray(i * 21, (i + 1) * 21)),
      }));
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
      if (
        data.load.batchAxis !== 0 ||
        data.load.maxBatch !== 16 ||
        data.load.labels.length !== 21
      )
        throw Error();
      maxBatch = data.load.maxBatch;
      session = await load(data.load, "logits,similarity");
      if (data.phases) phases = await load(data.phases, "order");
      if (data.boundary) boundaries = await load(data.boundary, "starts");
      self.postMessage({ ready: true });
      return;
    }
    const outputs = await infer(data.samples);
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
