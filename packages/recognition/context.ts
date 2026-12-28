import type { Point } from "./index";
import { packHands } from "./live.ts";

export type Anchor = { x: number; y: number; visibility: number };

// Pose Lite landmarks 0, 9, 10, 11, 12. Work in units of image height,
// with the positive axis running along the shoulders toward screen right.
export function basis(points: Anchor[] | undefined, aspect: number) {
  if (
    !points ||
    points.length !== 5 ||
    !Number.isFinite(aspect) ||
    aspect <= 0 ||
    !points.every(
      ({ x, y, visibility }) =>
        x >= 0 &&
        x <= 1 &&
        y >= 0 &&
        y <= 1 &&
        visibility >= 0.5 &&
        visibility <= 1,
    )
  )
    return null;
  const [nose, a, b, left, right] = points;
  const dx = Math.abs(left.x - right.x) * aspect;
  const dy = left.x >= right.x ? left.y - right.y : right.y - left.y;
  const width2 = dx * dx + dy * dy;
  const x = (2 * nose.x + 3 * a.x + 3 * b.x) / 8;
  const y = (2 * nose.y + 3 * a.y + 3 * b.y) / 8;
  if (dx < 0.12 || Math.abs(dy) > dx || (left.y + right.y) / 2 - y < 0.04)
    return null;
  return { x, y, dx, dy, scale: 0.5 / width2 };
}

// Canonical 16:9 space keeps the hand tensor and motion sampler compatible.
// Missing anchors are not a neutral frame and must never finish a gesture.
export function packContext(
  hands: Point[][],
  aspect: number,
  anchors?: Anchor[],
) {
  const ref = basis(anchors, aspect);
  if (!ref) return null;
  const normalized = hands.map((hand) =>
    hand.map((p) => {
      const x = (p.x - ref.x) * aspect;
      const y = p.y - ref.y;
      return {
        x: 0.5 + ((x * ref.dx + y * ref.dy) * ref.scale * 9) / 16,
        y: 0.34 + (y * ref.dx - x * ref.dy) * ref.scale,
        z: 0,
      };
    }),
  );
  return packHands(normalized, 16 / 9);
}
