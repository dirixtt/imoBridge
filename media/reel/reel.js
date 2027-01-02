import { chains, dot, drawHand, joints } from "./hand.js";

// Everything is a pure function of time, so any frame can be drawn on its own.
export const DURATION = 34;
const $ = (q, root = document) => root.querySelector(q);
const $$ = (q, root = document) => [...root.querySelectorAll(q)];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => a + (b - a) * k;
const ramp = (t, a, b) => clamp((t - a) / (b - a));
const out = (x) => 1 - (1 - x) ** 4;
const inn = (x) => x ** 3;
const both = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);
const spring = (x) => (x <= 0 ? 0 : 1 - Math.exp(-7 * x) * Math.cos(11 * x));
const rand = (i, salt = 0) => {
  const v = Math.sin(i * 127.1 + salt * 311.7 + 7.3) * 43758.5453;
  return v - Math.floor(v);
};
const fold = (v, a, b) => {
  const span = b - a;
  const m = (((v - a) % (2 * span)) + 2 * span) % (2 * span);
  return a + (m > span ? 2 * span - m : m);
};
const show = (el, alpha, transform) => {
  el.style.visibility = alpha > 0.002 ? "visible" : "hidden";
  el.style.opacity = alpha;
  if (transform !== undefined) el.style.transform = transform;
};

const back = $("#back").getContext("2d");
const front = $("#front").getContext("2d");
const feed = $("#feed").getContext("2d");

/* ---------- headlines ---------- */
const heads = $$("[data-in]").map((el) => {
  $$("p", el).forEach((p) => {
    p.innerHTML = p.textContent
      .split(" ")
      .map(
        (w) =>
          `<span class="mask"><span>${p.className === "break" ? [...w].map((c) => `<i>${c}</i>`).join("") : w}</span></span>`,
      )
      .join(" ");
  });
  return {
    el,
    words: $$(".mask > span", el),
    from: +el.dataset.in,
    to: +el.dataset.out,
    step: +el.dataset.step,
  };
});
function headlines(t) {
  for (const { el, words, from, to, step } of heads) {
    const on = t >= from && t < to + 0.5;
    el.style.visibility = on ? "visible" : "hidden";
    if (!on) continue;
    words.forEach((w, i) => {
      const a = out(ramp(t, from + i * step, from + i * step + 0.5));
      const b = inn(ramp(t, to + i * 0.03, to + 0.3 + i * 0.03));
      w.style.transform = `translateY(${(1 - a) * 130 - b * 130}%) rotate(${(1 - a) * 5}deg)`;
      w.style.opacity = a > 0 ? 1 : 0;
    });
  }
}

/* ---------- hand motion ---------- */
const open = { c: [0, 0, 0, 0, 0], w: 1, rx: 0, ry: 0, rz: 0 };
function track(keys, t) {
  let i = keys.findIndex((k) => k[0] > t);
  if (i < 0) i = keys.length;
  const a = keys[Math.max(0, i - 1)];
  const b = keys[Math.min(keys.length - 1, i)];
  const k = a === b ? 0 : both(ramp(t, a[0], b[0]));
  const pose = {};
  const from = { ...open, ...a[1] };
  const to = { ...open, ...b[1] };
  for (const key in from) {
    pose[key] = Array.isArray(from[key])
      ? from[key].map((v, n) => mix(v, to[key][n], k))
      : mix(from[key], to[key], k);
  }
  return pose;
}
// Small continuous life on top of the keyed poses.
const alive = (pose, t, n = 1) => ({
  ...pose,
  c: pose.c.map((v, i) =>
    Math.max(0, v + 0.035 * n * Math.sin(t * 2.3 + i * 0.9)),
  ),
  rz: pose.rz + 0.035 * n * Math.sin(t * 1.7),
  ry: pose.ry + 0.09 * n * Math.sin(t * 1.3),
});
const hero = [
  [0, { x: 540, y: 1090, s: 395, ry: -0.5 }],
  [1.5, { x: 540, y: 1090, s: 395 }],
  [
    2,
    {
      x: 520,
      y: 1085,
      s: 400,
      c: [0.1, 0, 0.15, 0.5, 0.75],
      rz: 0.14,
      ry: 0.35,
    },
  ],
  [
    2.5,
    {
      x: 560,
      y: 1085,
      s: 400,
      c: [0.2, 0.55, 0.5, 0.35, 0.1],
      rz: -0.12,
      ry: -0.35,
    },
  ],
  [
    3,
    {
      x: 520,
      y: 1080,
      s: 405,
      c: [0.05, 0.1, 0.1, 0.1, 0.1],
      rz: 0.16,
      ry: 0.2,
    },
  ],
  [3.6, { x: 560, y: 1080, s: 405, c: [0, 0, 0, 0, 0], rz: -0.14, ry: -0.2 }],
  [4.4, { x: 540, y: 1180, s: 360, c: [0.1, 0.1, 0.1, 0.1, 0.1], ry: 0.3 }],
  [5, { x: 520, y: 1170, s: 360, c: [0.5, 0.6, 0.65, 0.7, 0.7], rz: 0.1 }],
  [5.5, { x: 560, y: 1170, s: 365, c: [0, 0.05, 0, 0, 0.05], rz: -0.12 }],
  [6.2, { x: 540, y: 1180, s: 365, rz: 0.05, ry: 0.3 }],
  [8, { x: 540, y: 1180, s: 365 }],
];

/* ---------- logo made from the five fingers ---------- */
const bars = [
  [9, 23, 20],
  [15, 29, 15],
  [21, 34, 10],
  [27, 28, 16],
  [33, 25, 19],
].map(([x, a, b]) => [x + 1, a, b]);
const barPoint = (f, k, cx, cy, size) => {
  const [x, a, b] = bars[f];
  return [cx + ((x - 22) * size) / 44, cy + ((mix(a, b, k) - 22) * size) / 44];
};
function icon(ctx, cx, cy, size, square, line, points) {
  if (square > 0) {
    const s = size * square;
    ctx.save();
    ctx.shadowColor = "#2864f6aa";
    ctx.shadowBlur = 90;
    ctx.fillStyle = "#2864f6";
    ctx.beginPath();
    ctx.roundRect(cx - s / 2, cy - s / 2, s, s, (s * 13) / 44);
    ctx.fill();
    ctx.restore();
  }
  if (line > 0) {
    ctx.save();
    ctx.strokeStyle = "#fff";
    ctx.lineCap = "round";
    ctx.lineWidth = (size * 3.6 * line) / 44;
    bars.forEach((_, f) => {
      ctx.beginPath();
      ctx.moveTo(...barPoint(f, 0, cx, cy, size));
      ctx.lineTo(...barPoint(f, 1, cx, cy, size));
      ctx.stroke();
    });
    ctx.restore();
  }
  points?.();
}
// Eight-pointed star lattice from Uzbek tilework, opening on the logo beats.
function star(ctx, cx, cy, p, alpha) {
  if (p <= 0 || alpha <= 0) return;
  ctx.save();
  ctx.translate(cx, cy);
  for (let ring = 0; ring < 5; ring++) {
    const k = out(clamp(p * 1.5 - ring * 0.12));
    const r = (205 + ring * 92) * k;
    ctx.globalAlpha = alpha * (1 - ring / 5.5) * k;
    ctx.strokeStyle = ring % 2 ? "#2fb8b0" : "#3c74ff";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI) / 8 + (ring % 2 ? 1 : -1) * (1 - k) * 0.9;
      const reach = r * (i % 2 ? 1.082 : 1.414);
      ctx.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

/* ---------- backdrop ---------- */
function backdrop(t) {
  back.fillStyle = "#03060f";
  back.fillRect(0, 0, 1080, 1920);
  const pulse = t > 8 ? Math.exp(-((t - 8) % 2) * 2.2) * 0.18 : 0;
  const cold = ramp(t, 4, 7.6) * (1 - ramp(t, 7.9, 8.2));
  const glow = (x, y, r, color, a) => {
    const g = back.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + "00");
    back.globalAlpha = a;
    back.fillStyle = g;
    back.fillRect(0, 0, 1080, 1920);
    back.globalAlpha = 1;
  };
  glow(
    540 + 130 * Math.sin(t * 0.37),
    1120,
    1050,
    "#123a9e",
    (0.62 + pulse) * (1 - cold * 0.65),
  );
  glow(960 + 90 * Math.cos(t * 0.3), 1800, 760, "#0d6f78", 0.42 * (1 - cold));
}
function dust(t) {
  const gather = both(ramp(t, 7.35, 8));
  const a = t < 8 ? 1 : 0;
  if (!a) return;
  for (let i = 0; i < 70; i++) {
    const x = fold(rand(i, 1) * 1080 + (rand(i, 2) - 0.5) * 70 * t, -20, 1100);
    const y = fold(rand(i, 3) * 1920 - rand(i, 4) * 46 * t, -20, 1940);
    back.globalAlpha = (0.12 + 0.35 * rand(i, 5)) * (1 - gather * 0.2);
    dot(back, mix(x, 540, gather), mix(y, 800, gather), 2 + 4 * rand(i, 6));
  }
  back.globalAlpha = 1;
}

/* ---------- 0–12 s ---------- */
const LOGO = [540, 800, 330];
function opening(t) {
  if (t >= 12.6) return;
  const pose = alive(track(hero, t), t);
  const hand = joints(pose);
  const arrive = (i) =>
    both(ramp(t, -0.5 + rand(i, 9) * 0.5, 0.75 + rand(i, 9) * 0.5));
  const crack = ramp(t, 5.5, 7.4) ** 1.6;
  const fall = both(ramp(t, 7.35, 8));
  const p = hand.map(([x, y, z], i) => {
    if (i > 20) return [x, y, z];
    const k = arrive(i);
    x = mix(540 + (rand(i, 11) - 0.5) * 1500, x, k);
    y = mix(1000 + (rand(i, 12) - 0.5) * 1700, y, k);
    x += crack * ((rand(i, 13) - 0.5) * 900 + 30 * Math.sin(t * 3 + i));
    y += crack * ((rand(i, 14) - 0.5) * 760 + 30 * Math.cos(t * 2.6 + i * 2));
    if (fall > 0) {
      const to = i
        ? barPoint((i - 1) >> 2, ((i - 1) % 4) / 3, ...LOGO)
        : [LOGO[0], LOGO[1]];
      x = mix(x, to[0], fall);
      y = mix(y, to[1], fall);
    }
    return [x, y, z];
  });
  if (t < 8) {
    const flicker =
      t > 5 ? (rand(Math.floor(t * 15), 20) > ramp(t, 5, 7) ? 1 : 0.25) : 1;
    const skin = ramp(t, 0.9, 1.5) * (1 - ramp(t, 5.3, 6.3)) * flicker;
    const links = ramp(t, 0.7, 1.15) * (1 - ramp(t, 5.9, 7)) * flicker;
    drawHand(back, p, pose.s, { skin, links });
    // Meaning leaks away as loose points.
    for (let i = 0; i < 90; i++) {
      const born = 5 + rand(i, 30) * 1.9;
      const age = t - born;
      if (age < 0) continue;
      const root = hand[i % 21];
      const angle = rand(i, 31) * 6.283;
      const far = (180 + 420 * rand(i, 32)) * (1 - Math.exp(-age * 1.5));
      back.globalAlpha = 0.85 * (1 - ramp(age, 1.2, 2.6)) * (1 - fall);
      dot(
        back,
        root[0] + Math.cos(angle) * far,
        root[1] + Math.sin(angle) * far + 60 * age * age,
        3 + 5 * rand(i, 33),
        i % 3 ? "#dff3ff" : "#ffc75f",
        i % 3 ? "#3f9dff" : "#ff9a2e",
      );
    }
    back.globalAlpha = 1;
    return;
  }
  const leave = inn(ramp(t, 11.65, 12.25));
  const beat = 1 + 0.05 * Math.exp(-((t - 8) % 1) * 7);
  back.save();
  back.globalAlpha = 1 - leave;
  star(back, LOGO[0], LOGO[1], ramp(t, 8, 9.6), 0.34 * (1 - leave));
  const lift = -leave * 500;
  icon(
    back,
    LOGO[0],
    LOGO[1] + lift,
    LOGO[2] * beat,
    spring(ramp(t, 8, 9)),
    out(ramp(t, 7.95, 8.2)),
  );
  ring(back, LOGO[0], LOGO[1], t - 8);
  back.restore();
}
function ring(ctx, x, y, age) {
  if (age < 0 || age > 0.9) return;
  const k = out(age / 0.9);
  ctx.save();
  ctx.globalAlpha = (1 - k) * 0.9;
  ctx.strokeStyle = "#8edbff";
  ctx.lineWidth = 16 * (1 - k) + 1;
  ctx.beginPath();
  ctx.arc(x, y, 170 + k * 620, 0, 7);
  ctx.stroke();
  ctx.restore();
}
const letters = $$("#t2 .break i");
function texts(t) {
  const fall = ramp(t, 6.5, 7.9);
  letters.forEach((el, i) => {
    const k = clamp(fall * 1.5 - rand(i, 40) * 0.5) ** 2;
    el.style.transform = `translate(${(rand(i, 41) - 0.5) * 420 * k}px, ${(rand(i, 42) * 700 + 120) * k}px) rotate(${(rand(i, 43) - 0.5) * 200 * k}deg)`;
    el.style.opacity = 1 - k;
    el.style.color = `color-mix(in srgb, #ffc75f ${ramp(t, 5.5, 6) * 100}%, #fff)`;
  });
  const rest = $("#t2");
  rest.style.opacity = 1 - inn(ramp(t, 7.45, 7.9));
  const leave = inn(ramp(t, 11.6, 12.1));
  const brand = $("#brand");
  show(brand, t < 8.2 ? 0 : 1 - leave, `translateY(${-leave * 420}px)`);
  const word = $(".wordmark", brand);
  const k = out(ramp(t, 8.3, 8.95));
  word.style.transform = `translateY(${(1 - k) * 70}px)`;
  word.style.opacity = k;
  word.style.letterSpacing = `${mix(0.06, -0.055, k)}em`;
  const tag = out(ramp(t, 9.25, 9.85));
  show($(".tag", brand), tag, `translateY(${(1 - tag) * 44}px)`);
}

/* ---------- phone ---------- */
const H = 720;
const SAFE = { y: 690, s: 1.2 }; // smaller phone of the privacy scene
const said = [
  ["Salomlashish", 16],
  ["Rahmat", 18],
  ["Yordam", 20],
];
const sign = [
  [14, { x: 262, y: 420, s: 92, c: [0.3, 0.3, 0.3, 0.3, 0.3], rz: -0.2 }],
  [14.5, { x: 285, y: 300, s: 98, rz: -0.25 }],
  [14.9, { x: 300, y: 285, s: 98, rz: 0.12 }],
  [15.3, { x: 280, y: 285, s: 98, rz: -0.3, ry: 0.3 }],
  [15.8, { x: 255, y: 330, s: 100, c: [0.1, 0.1, 0.05, 0.1, 0.15] }],
  [16.4, { x: 245, y: 385, s: 96, c: [0.2, 0.45, 0.5, 0.5, 0.45], ry: 0.4 }],
  [
    17,
    {
      x: 225,
      y: 335,
      s: 102,
      c: [0.5, 0.3, 0.35, 0.4, 0.45],
      rz: 0.5,
      ry: 0.3,
    },
  ],
  [17.6, { x: 262, y: 350, s: 104, c: [0, 0, 0, 0, 0], rz: 0.1, rx: 0.5 }],
  [18.3, { x: 275, y: 390, s: 96, c: [0.2, 0.3, 0.3, 0.3, 0.3], rz: -0.1 }],
  [
    18.9,
    { x: 248, y: 335, s: 100, c: [0.6, 0.72, 0.74, 0.74, 0.72], rz: 0.25 },
  ],
  [19.3, { x: 248, y: 300, s: 102, c: [0.3, 0.5, 0.5, 0.5, 0.5], rz: 0.1 }],
  [19.8, { x: 285, y: 320, s: 100, c: [0, 0, 0, 0, 0], rz: -0.25, ry: -0.2 }],
  [21, { x: 275, y: 390, s: 96, c: [0.2, 0.3, 0.3, 0.3, 0.3] }],
  [30, { x: 262, y: 380, s: 96, c: [0.1, 0.1, 0.1, 0.1, 0.1] }],
];
const second = [
  [18.2, { x: 120, y: 620, s: 92, c: [0.3, 0.3, 0.3, 0.3, 0.3], rz: -0.1 }],
  [18.9, { x: 160, y: 405, s: 98, rx: 0.5, rz: -0.5 }],
  [19.3, { x: 160, y: 370, s: 98, rx: 0.5, rz: -0.5 }],
  [19.8, { x: 122, y: 330, s: 98, rz: -0.2 }],
  [20.6, { x: 120, y: 400, s: 94, c: [0.2, 0.3, 0.3, 0.3, 0.3] }],
  [21.4, { x: 110, y: 640, s: 92, c: [0.3, 0.3, 0.3, 0.3, 0.3] }],
];
function person(t) {
  const g = feed.createLinearGradient(0, 0, 0, 1440);
  g.addColorStop(0, "#16264f");
  g.addColorStop(0.6, "#0d1733");
  g.addColorStop(1, "#060a17");
  feed.fillStyle = g;
  feed.fillRect(0, 0, 804, 1440);
  const light = feed.createRadialGradient(620, 260, 0, 620, 260, 620);
  light.addColorStop(0, "#2f66c466");
  light.addColorStop(1, "#2f66c400");
  feed.fillStyle = light;
  feed.fillRect(0, 0, 804, 1440);
  const sway = 6 * Math.sin(t * 1.1);
  const skin = feed.createLinearGradient(0, 150, 0, 1300);
  skin.addColorStop(0, "#3a5796");
  skin.addColorStop(0.45, "#22386f");
  skin.addColorStop(1, "#121f42");
  feed.fillStyle = skin;
  feed.beginPath();
  feed.roundRect(338 + sway, 430, 128, 220, 50);
  feed.fill();
  feed.beginPath();
  feed.ellipse(402 + sway, 350, 118, 150, 0, 0, 7);
  feed.fill();
  feed.beginPath();
  feed.moveTo(70, 1440);
  feed.bezierCurveTo(70, 760, 120, 660, 330, 610);
  feed.quadraticCurveTo(402, 670, 474, 610);
  feed.bezierCurveTo(690, 660, 734, 760, 734, 1440);
  feed.fill();
}
function camera(t) {
  feed.save();
  const on = t >= 22 ? 1 : out(ramp(t, 13.85, 14.3));
  feed.fillStyle = "#000";
  feed.fillRect(0, 0, 804, 1440);
  if (on < 1) {
    // Idle screen: the app's static hand in its viewfinder.
    feed.globalAlpha = 1 - on;
    drawHand(feed, joints({ ...open, x: 402, y: 560, s: 168 }), 168);
    feed.globalAlpha = 1 - on;
    feed.strokeStyle = "#4f86f5";
    feed.lineWidth = 6;
    feed.lineCap = "round";
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      feed.beginPath();
      feed.moveTo(402 + sx * 236, 560 + sy * 160);
      feed.arcTo(
        402 + sx * 236,
        560 + sy * 210,
        402 + sx * 190,
        560 + sy * 210,
        34,
      );
      feed.lineTo(402 + sx * 180, 560 + sy * 210);
      feed.stroke();
    }
  }
  if (on > 0) {
    feed.globalAlpha = on;
    person(t);
    const hands = [[sign, 800, 1330]];
    if (t > 18.2 && t < 21.4) hands.push([second, 10, 1330]);
    for (const [keys, ax, ay] of hands) {
      const pose = alive(track(keys, t), t, 0.8);
      if (keys === second) pose.m = 1;
      pose.x *= 2;
      pose.y *= 2;
      pose.s *= 2;
      feed.globalAlpha = on;
      drawHand(feed, joints(pose), pose.s, { arm: [ax, ay, 0] });
    }
  }
  feed.restore();
}
const phone = $("#phone");
const caption = $(".caption");
const fly = $(".fly");
const words = $$(".words span");
const tap = $(".tap");
let place; // phone position, shared with the front canvas
function device(t) {
  const demo = t >= 11.8 && t < 22.5;
  const safe = t >= 25.9 && t < 30.2;
  phone.style.display = demo || safe ? "" : "none";
  if (!demo && !safe) return;
  let x, y, s, turn;
  if (demo) {
    const enter = out(ramp(t, 11.85, 12.9));
    const leave = inn(ramp(t, 21.55, 21.95));
    const push = both(ramp(t, 14.1, 16)) * (1 - both(ramp(t, 20.3, 21)) * 0.4);
    s = (1.76 + 0.07 * push) * (1 + leave * 0.5);
    x = 540 - 209 * s;
    y = 398 - 18 * push + (1 - enter) * 1700 - leave * 300;
    turn = (1 - enter) * 16;
    phone.style.opacity = 1 - leave;
  } else {
    const enter = out(ramp(t, 25.95, 26.7));
    const shrink = both(ramp(t, 29.5, 30));
    s = mix(SAFE.s, 250 / 418, shrink);
    x = 540 - 209 * s;
    y = mix(SAFE.y + 368 * SAFE.s, 480, shrink) - 368 * s + (1 - enter) * 1500;
    turn = 0;
    phone.style.opacity = 1 - ramp(t, 29.62, 29.68);
  }
  place = { x, y, s };
  phone.style.transform = `translate(${x}px, ${y}px) scale(${s}) rotate(${turn}deg)`;
  camera(t);

  const live = t >= 14;
  show($(".name"), live ? 0 : 1);
  show($(".controls"), live ? 1 : 0);
  const press = Math.exp(-(((t - 13.62) / 0.09) ** 2));
  show(
    $(".idle"),
    live ? 1 - ramp(t, 14, 14.15) : 1,
    `scale(${1 - 0.07 * press})`,
  );

  // Recognised words: caption, then into the message.
  const now = said.filter(([, at]) => t >= at).at(-1);
  const title = $("strong", caption);
  const state = $("small", caption);
  title.textContent = now ? now[0] : "";
  title.style.display = now ? "" : "none";
  state.textContent = now ? "Matnga qo‘shildi" : "Tayyor. Ishora ko‘rsating.";
  state.style.color = now ? "#74ecdd" : "#fff";
  const pop = now ? spring((t - now[1]) * 1.5) : out(ramp(t, 14.3, 14.7));
  show(
    caption,
    safe ? 0 : live ? (now ? 1 : pop) : 0,
    `scale(${mix(0.84, 1, pop)})`,
  );
  show($(".hint"), t < 16.35 ? 1 : 0);
  words.forEach((el, i) => {
    const at = said[i][1] + 0.62;
    show(el, t >= at ? 1 : 0, `scale(${mix(1.25, 1, spring((t - at) * 1.6))})`);
    el.style.color = `color-mix(in srgb, #74ecdd ${100 - ramp(t, at + 0.2, at + 0.8) * 100}%, #fff)`;
  });
  fly.style.visibility = "hidden";
  if (now && t < now[1] + 0.64 && t > now[1] + 0.2) {
    const k = both(ramp(t, now[1] + 0.2, now[1] + 0.62));
    fly.textContent = now[0];
    const target = words[said.indexOf(now)];
    const a = [
      caption.offsetLeft -
        caption.offsetWidth / 2 +
        title.offsetLeft +
        (title.offsetWidth - fly.offsetWidth) / 2,
      caption.offsetTop + title.offsetTop,
    ];
    const b = [20 + target.offsetLeft, H - 128 + 15];
    show(
      fly,
      ramp(t, now[1] + 0.2, now[1] + 0.3),
      `translate(${mix(a[0], b[0], k)}px, ${mix(a[1], b[1], k) - 26 * Math.sin(k * 3.1416)}px) scale(${mix(1, 22 / 36, k)})`,
    );
  }
  const copied = t >= 21;
  $(".copy b").textContent = copied ? "Nusxalandi" : "Nusxalash";
  $(".copy .a").style.display = copied ? "none" : "";
  $(".copy .b").style.display = copied ? "" : "none";
  const pressed = Math.exp(-(((t - 21) / 0.08) ** 2));
  $(".copy").style.transform = `scale(${1 - 0.08 * pressed})`;
  $(".copy").style.opacity = t > 16.6 ? 1 : 0.35;

  // Finger taps.
  const first = t < 15;
  const at = first ? 13.62 : 21;
  const to = first ? [201, 506] : [312, H - 39];
  const near = out(ramp(t, at - 0.5, at - 0.08));
  show(
    tap,
    t > at - 0.5 && t < at + 0.32 && !safe
      ? near * (1 - ramp(t, at + 0.08, at + 0.32))
      : 0,
    `translate(${to[0] + (1 - near) * 90}px, ${to[1] + (1 - near) * 120}px) scale(${t < at ? mix(1.4, 0.8, ramp(t, at - 0.15, at)) : 0.8 + (t - at) * 2.4})`,
  );
}

/* ---------- vocabulary ---------- */
const vocabulary =
  "Oila Bola Do‘st Ota Opa|Shifoxona Hamshira Sog‘liq|Avtobus Metro Poyezd Mashina|Kutmoq Tushunmoq So‘ramoq|Meva Sabzavot Do‘kon Narx|Navro‘z Raqs Futbol Musobaqa|Yozmoq Tinglamoq Ko‘rsatmoq|Salomlashish Rahmat Yordam|Uchrashuv Tanishmoq Aloqa|Boshlamoq To‘xtamoq Qaytmoq|Aeroport Svetofor Qo‘shni|Bog‘ Rivojlanish Taraqqiyot|Gaplashmoq Eshitmoq Javob bermoq|Kassa Chegirma Xarajat|Suzish Shanba Yanvar Masjid|Himoya qilmoq Chaqirmoq".split(
    "|",
  );
const wall = $("#wall");
vocabulary.forEach((row, i) => {
  const el = document.createElement("div");
  const line = row
    .replace(/(Javob|Himoya) /g, "$1_")
    .split(" ")
    .map((w) => `<span>${w.replace("_", " ")}</span>`)
    .join("");
  el.innerHTML = line + line + line;
  el.style.top = `${i * 122 - 20}px`;
  el.style.color = ["#4da3ff", "#dcebff", "#5fd8cc", "#dcebff"][i % 4];
  wall.append(el);
});
function numbers(t) {
  const on = t >= 21.85 && t < 26.2;
  wall.style.visibility = on ? "visible" : "hidden";
  const count = $("#count");
  if (!on) return show(count, 0);
  const leave = inn(ramp(t, 25.75, 26.15));
  [...wall.children].forEach((el, i) => {
    const side = i % 2 ? 1 : -1;
    const k = out(
      ramp(t, 21.85 + rand(i, 50) * 0.25, 22.7 + rand(i, 50) * 0.25),
    );
    const x =
      -760 +
      side *
        ((1 - k) * 1700 + (t - 22) * (70 + 50 * rand(i, 51)) + leave * 1900);
    const mid = Math.abs(i * 122 + 40 - 940) < 480 ? 0.12 : 0.5;
    el.style.transform = `translateX(${x}px)`;
    el.style.opacity = mix(0.75, mid, both(ramp(t, 22.1, 22.7))) * (1 - leave);
  });
  const k = ramp(t, 22.15, 24);
  const value = Math.round(90 * (1 - (1 - k) ** 2.2));
  $("b", count).textContent = value;
  const enter = spring((t - 22.1) * 1.3);
  const hit = t > 24 ? 0.07 * Math.exp(-(t - 24) * 6) : 0;
  show(
    count,
    ramp(t, 22.1, 22.25) * (1 - leave),
    `scale(${mix(0.7, 1, enter) + hit - leave * 0.3})`,
  );
}

/* ---------- privacy ---------- */
function privacy(t) {
  const on = t > 26.4 && t < 30;
  const lock = $("#lock");
  const pop = spring((t - 27.3) * 1.3);
  show(
    lock,
    t > 27.3 && t < 29.8 ? 1 - ramp(t, 29.45, 29.65) : 0,
    `scale(${pop * (1 + 0.16 * Math.exp(-Math.max(0, t - 28) * 7) * (t >= 28 ? 1 : 0))})`,
  );
  $(".shackle").style.transform =
    `translateY(${-3.4 * (1 - out(ramp(t, 27.88, 28)))}px)`;
  if (!on || !place) return;
  const { x, y, s } = place;
  const box = [
    x + 8 * s + 12,
    y + 8 * s + 12,
    x + 410 * s - 12,
    y + 728 * s - 12,
  ];
  const gone = ramp(t, 29.4, 29.7);
  front.save();
  front.beginPath();
  front.roundRect(x + 8 * s, y + 8 * s, 402 * s, 720 * s, 48 * s);
  front.clip();
  let hit = 0;
  for (let i = 0; i < 46; i++) {
    const age = Math.max(0, t - 26.55 - rand(i, 60) * 0.7);
    const angle = rand(i, 61) * 6.283;
    const speed = 300 + 330 * rand(i, 62);
    const travel = speed * (age - 0.12 * age * age);
    const px = fold(x + 270 * s + Math.cos(angle) * travel, box[0], box[2]);
    const py = fold(y + 390 * s + Math.sin(angle) * travel, box[1], box[3]);
    const gap = Math.min(px - box[0], box[2] - px, py - box[1], box[3] - py);
    hit += gap < 14 ? 1 : 0;
    front.globalAlpha = ramp(age, 0, 0.15) * (1 - gone);
    dot(
      front,
      px,
      py,
      4 + 5 * rand(i, 63),
      gap < 30 ? "#b9fff5" : "#e9faff",
      gap < 30 ? "#2fe0cc" : "#3f9dff",
    );
  }
  front.restore();
  // The edge lights up where points are turned back.
  front.save();
  const shut = t >= 28 ? Math.exp(-(t - 28) * 2.5) : 0;
  front.globalAlpha = clamp(0.3 + hit * 0.1 + shut) * (1 - gone);
  front.strokeStyle = "#74ecdd";
  front.shadowColor = "#2fe0cc";
  front.shadowBlur = 40 + 60 * shut;
  front.lineWidth = 5 + 6 * shut;
  front.beginPath();
  front.roundRect(x, y, 418 * s, 736 * s, 56 * s);
  front.stroke();
  front.restore();
}

/* ---------- ending ---------- */
function ending(t) {
  const end = $("#end");
  show(end, t >= 30 ? 1 : 0);
  if (t < 29.5) return;
  const k = both(ramp(t, 29.5, 30));
  const size = 250;
  if (t < 30) {
    // The phone folds into the app icon.
    const w = mix(418 * SAFE.s, size, k);
    const h = mix(736 * SAFE.s, size, k);
    front.save();
    front.globalAlpha = ramp(t, 29.5, 29.64);
    front.fillStyle = "#2864f6";
    front.beginPath();
    front.roundRect(
      540 - w / 2,
      mix(SAFE.y + 368 * SAFE.s, 480, k) - h / 2,
      w,
      h,
      mix(71, (size * 13) / 44, k),
    );
    front.fill();
    front.restore();
    return;
  }
  star(back, 540, 480, ramp(t, 30, 31.6), 0.34);
  const beat = 1 + 0.05 * Math.exp(-((t - 30) % 1) * 7);
  icon(back, 540, 480, size * beat, 1, 0, () => {
    chains.forEach((c, f) => {
      const grow = spring((t - 30 - f * 0.05) * 1.6);
      const a = barPoint(f, 0.5 - grow / 2, 540, 480, size * beat);
      const b = barPoint(f, 0.5 + grow / 2, 540, 480, size * beat);
      back.strokeStyle = "#fff";
      back.lineCap = "round";
      back.lineWidth = (size * 3.6) / 44;
      back.beginPath();
      back.moveTo(...a);
      back.lineTo(...b);
      if (grow > 0.02) back.stroke();
    });
  });
  ring(back, 540, 480, t - 30);
  const name = out(ramp(t, 30.15, 30.7));
  show($(".wordmark", end), name, `translateY(${(1 - name) * 50}px)`);
  const pill = spring((t - 31.25) * 1.3);
  const nudge = t > 32 ? 0.035 * Math.exp(-((t - 32) % 1) * 6) : 0;
  show(
    $(".url", end),
    ramp(t, 31.25, 31.4),
    `scale(${mix(0.7, 1, pill) + nudge})`,
  );
}

window.seek = (t) => {
  front.clearRect(0, 0, 1080, 1920);
  backdrop(t);
  dust(t);
  headlines(t);
  texts(t);
  opening(t);
  device(t);
  show($("#note"), ramp(t, 14.2, 14.6) * (1 - ramp(t, 21.4, 21.6)));
  numbers(t);
  privacy(t);
  ending(t);
};
await document.fonts.load("800 40px Manrope");
await document.fonts.ready;
window.ready = true;
// Opened by hand, the page simply plays. The renderer adds #still.
if (location.hash !== "#still") {
  const began = performance.now();
  const play = (now) => {
    window.seek(((now - began) / 1000) % DURATION);
    requestAnimationFrame(play);
  };
  requestAnimationFrame(play);
}
