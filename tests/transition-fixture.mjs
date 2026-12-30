// Artificial fluent joins. Ease into the next hand shape along a shallow
// arc, retaining the nearest mask for a hand that appears or disappears.
export function glide(left, right, count, blink = false) {
  const a = left.at(-1),
    b = right[0];
  const bridge = Array.from({ length: count }, (_, i) => {
    if (blink && i === Math.floor(count / 2)) return new Float32Array(86);
    const t = (i + 1) / (count + 1);
    const u = t * t * (3 - 2 * t);
    const row = (u < 0.5 ? a : b).slice();
    for (const p of [0, 43]) {
      if (!a[p + 42] || !b[p + 42]) continue;
      for (let k = p; k < p + 42; k += 2) {
        row[k] = a[k] + u * (b[k] - a[k]);
        row[k + 1] =
          a[k + 1] + u * (b[k + 1] - a[k + 1]) + 0.03 * Math.sin(Math.PI * t);
      }
    }
    return row;
  });
  return [...left, ...bridge, ...right];
}
