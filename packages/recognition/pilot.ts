// Temporal sampler shared by the private pilot and the experimental text-only recognizer.
// Frame layout [2,43] with each wrist-ordered slot containing xy pairs and presence.
export const pilotWidth = 86;
export function preparePilot(samples: Float32Array): Float32Array | null {
  if (samples.length % pilotWidth || !samples.every(Number.isFinite))
    throw new Error("Invalid hand features");
  const frames = samples.length / pilotWidth;
  let start = -1,
    end = -1,
    active = 0;
  for (let t = 0; t < frames; t++) {
    const a = samples[t * pilotWidth + 42],
      b = samples[t * pilotWidth + 85];
    if (![0, 1].includes(a) || ![0, 1].includes(b))
      throw new Error("Invalid mask");
    if (a || b) {
      if (start < 0) start = t;
      end = t;
      active++;
    }
  }
  if (active < 8 || active < frames * 0.2) return null;
  const output = new Float32Array(24 * pilotWidth);
  for (let t = 0; t < 24; t++) {
    const pos = (start + Math.round(((end - start) * t) / 23)) * pilotWidth;
    output.set(samples.subarray(pos, pos + pilotWidth), t * pilotWidth);
  }
  return output;
}
