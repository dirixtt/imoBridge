// A 21-point hand with bendable fingers, drawn in the style of the app's HandArt.
export const chains = [0, 1, 2, 3, 4].map((f) =>
  [1, 2, 3, 4].map((k) => f * 4 + k),
);
const base = [
  [-0.35, 0.31],
  [-0.36, 0.9],
  [-0.07, 1.02],
  [0.2, 0.98],
  [0.45, 0.83],
];
const aim = [
  [-0.57, 0.65],
  [-0.33, 0.78],
  [-0.16, 0.86],
  [0.13, 0.75],
  [0.33, 0.54],
];
const bones = [
  [0.35, 0.28, 0.24],
  [0.33, 0.3, 0.22],
  [0.37, 0.31, 0.21],
  [0.32, 0.27, 0.19],
  [0.26, 0.21, 0.17],
];

/** pose: {c: [thumb…little curl 0–1], w: spread, rx, ry, rz, x, y, s, m: mirror} → 21 landmarks and 4 outline helpers as [x, y, depth] */
export function joints(pose) {
  const points = [[0, 0, 0]];
  base.forEach((root, f) => {
    let angle = Math.atan2(aim[f][1], aim[f][0]);
    const curl = pose.c[f];
    if (f) angle = Math.PI / 2 + (angle - Math.PI / 2) * pose.w;
    else angle = angle + (1 - pose.w) * -0.45;
    let p = [...root, 0];
    points.push(p);
    let bend = 0;
    bones[f].forEach((length, k) => {
      if (f) bend += curl * [1.25, 1.6, 1.05][k];
      else angle -= curl * [0.75, 0.7, 0.45][k];
      const lift = f ? bend : curl * 0.55;
      p = [
        p[0] + Math.cos(angle) * Math.cos(lift) * length,
        p[1] + Math.sin(angle) * Math.cos(lift) * length,
        p[2] + Math.sin(lift) * length,
      ];
      points.push(p);
    });
  });
  // Outline helpers after the 21 landmarks: thumb web, both sides of the wrist, forearm.
  points.push(
    [-0.44, 0.74, 0],
    [-0.13, 0, 0],
    [0.16, 0.02, 0],
    [0.02, -0.9, 0],
  );
  const [sx, cx, sy, cy, sz, cz] = [pose.rx, pose.ry, pose.rz].flatMap((a) => [
    Math.sin(a),
    Math.cos(a),
  ]);
  return points.map(([x, y, z]) => {
    y -= 0.85;
    [x, z] = [x * cy + z * sy, z * cy - x * sy];
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    const depth = 1 / (1 - z * 0.16);
    return [
      pose.x + (pose.m ? -x : x) * pose.s * depth,
      pose.y - y * pose.s * depth,
      z,
    ];
  });
}

const mix = (a, b, k) => a + (b - a) * k;
const layer = new OffscreenCanvas(1080, 1920);
const soft = new OffscreenCanvas(270, 480);
function limb(g, line, width) {
  g.lineWidth = width;
  g.beginPath();
  line.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
}
/** Draws skin, outline, links and points. `skin`, `links` and `dots` fade the parts. */
export function drawHand(
  ctx,
  p,
  s,
  { skin = 1, links = 1, dots = 1, arm, tint = "#8edbff" } = {},
) {
  const g = layer.getContext("2d");
  g.clearRect(0, 0, 1080, 1920);
  g.lineCap = g.lineJoin = "round";
  const fingers = chains.map((c) => c.map((i) => p[i]));
  const widths = [0.25, 0.225, 0.235, 0.22, 0.19];
  const palm = [22, 1, 21, 5, 9, 13, 17, 23].map((i) => p[i]);
  const edge = Math.max(2, s * 0.014);
  const fill = g.createLinearGradient(
    p[9][0],
    p[9][1] - s,
    p[0][0],
    p[0][1] + s * 0.5,
  );
  fill.addColorStop(0, "#1d4fbd");
  fill.addColorStop(0.55, "#10307f");
  fill.addColorStop(1, "#081a47");
  const line = g.createLinearGradient(p[0][0] - s, 0, p[0][0] + s, 0);
  line.addColorStop(0, "#488eff");
  line.addColorStop(0.5, tint);
  line.addColorStop(1, "#4b72ff");
  const body = (extra) => {
    fingers.forEach((f, i) => limb(g, f, s * widths[i] + extra));
    g.lineWidth = s * 0.2 + extra;
    g.beginPath();
    palm.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.stroke();
    g.fill();
    limb(g, [p[0], arm ?? p[24]], s * 0.46 + extra);
  };
  if (skin > 0) {
    g.strokeStyle = g.fillStyle = line;
    body(edge * 2);
    g.strokeStyle = g.fillStyle = fill;
    body(0);
    // Fingers folded in front of the palm get their own contour.
    fingers
      .map((f, i) => [f, i])
      .filter(([f]) => f[3][2] - f[0][2] > 0.2)
      .sort((a, b) => a[0][3][2] - b[0][3][2])
      .forEach(([f, i]) => {
        g.strokeStyle = line;
        limb(g, f.slice(1), s * widths[i] + edge * 2);
        g.strokeStyle = fill;
        limb(g, f.slice(1), s * widths[i]);
        limb(g, f.slice(0, 2), s * widths[i] * 0.9);
      });
    if (!arm) {
      // A free hand fades out below the wrist, like the one in the app.
      const [a, e] = [p[0], p[24]];
      const fade = g.createLinearGradient(
        mix(a[0], e[0], 0.12),
        mix(a[1], e[1], 0.12),
        mix(a[0], e[0], 0.72),
        mix(a[1], e[1], 0.72),
      );
      fade.addColorStop(0, "#0000");
      fade.addColorStop(1, "#000");
      g.globalCompositeOperation = "destination-out";
      g.fillStyle = fade;
      g.fillRect(0, 0, 1080, 1920);
      g.globalCompositeOperation = "source-over";
    }
    const b = soft.getContext("2d");
    b.clearRect(0, 0, 270, 480);
    b.filter = "blur(7px)";
    b.drawImage(layer, 0, 0, 270, 480);
    ctx.save();
    ctx.globalAlpha = skin * 0.75;
    ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(soft, 0, 0, 1080, 1920);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = skin * 0.94;
    ctx.drawImage(layer, 0, 0);
    ctx.restore();
  }
  ctx.save();
  ctx.lineCap = ctx.lineJoin = "round";
  if (links > 0) {
    ctx.strokeStyle = "#69bcff";
    ctx.globalAlpha = links * 0.9;
    const at = (...i) =>
      limb(
        ctx,
        i.map((j) => p[j]),
        Math.max(1.5, s * 0.013),
      );
    chains.forEach((c) => at(0, ...c));
    at(2, 5, 9, 13, 17);
  }
  ctx.globalAlpha = dots;
  p.slice(0, 21).forEach(([x, y], i) =>
    dot(ctx, x, y, s * (i && i % 4 === 0 ? 0.034 : 0.026)),
  );
  ctx.restore();
}
export function dot(ctx, x, y, r, color = "#e9faff", halo = "#3f9dff") {
  const a = ctx.globalAlpha;
  const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
  glow.addColorStop(0, halo + "aa");
  glow.addColorStop(1, halo + "00");
  ctx.fillStyle = glow;
  ctx.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
  ctx.globalAlpha = a;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fill();
}
