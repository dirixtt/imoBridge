import type { Anchor } from "../recognition/context";
import type { Point } from "../recognition";

type Hands = (Point[] | null)[];
const chains = [
  [0, 1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
  [0, 5, 9, 13, 17, 0],
];

// Compare with the last drawing so slow movements accumulate. This tolerance
// affects only the overlay, never the model input or the hand counter.
export function changed(previous: Hands, hands: Hands) {
  return (
    previous.length !== hands.length ||
    hands.some((hand, i) => {
      const old = previous[i];
      if (!hand || !old) return hand !== old;
      return (
        hand.length !== old.length ||
        hand.some(
          (p, k) =>
            Math.abs(p.x - old[k].x) * 640 >= 1 ||
            Math.abs(p.y - old[k].y) * 480 >= 1,
        )
      );
    })
  );
}

export function handOverlay() {
  let target: HTMLCanvasElement | null = null;
  let drawn: Hands = [];
  let prior: Anchor[] | undefined;
  return (
    canvas: HTMLCanvasElement | null,
    hands: Hands,
    anchors?: Anchor[],
  ) => {
    if (!canvas) {
      target = null;
      drawn = [];
      return;
    }
    if (target === canvas && prior === anchors && !changed(drawn, hands))
      return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    target = canvas;
    prior = anchors;
    drawn = hands;
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    if (anchors?.length === 5) {
      ctx.fillStyle = "#64ffbb";
      ctx.strokeStyle = "#124f49";
      for (const { x, y, visibility } of anchors) {
        if (visibility < 0.5) continue;
        ctx.beginPath();
        ctx.arc(x * width, y * height, 4.5, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
      }
    }
    hands.forEach((hand, i) => {
      if (!hand) return;
      ctx.strokeStyle = i === 0 ? "#29e7fe" : "#ffcc55";
      ctx.beginPath();
      for (const chain of chains) {
        for (const [j, k] of chain.entries()) {
          const p = hand[k];
          if (j === 0) ctx.moveTo(p.x * width, p.y * height);
          else ctx.lineTo(p.x * width, p.y * height);
        }
      }
      ctx.stroke();
      ctx.beginPath();
      for (const point of hand) {
        const x = point.x * width,
          y = point.y * height;
        ctx.moveTo(x + 3.5, y);
        ctx.arc(x, y, 3.5, 0, 2 * Math.PI);
      }
      ctx.fillStyle = "white";
      ctx.strokeStyle = "#1851ee";
      ctx.fill();
      ctx.stroke();
    });
  };
}
