// A second model can veto a proposed title, never invent one. Its four
// temporal bins are relative intervals, not manually annotated sign phases.
export type MotionIssue = "direction" | "sequence";

export function motionIssue(
  id: number,
  order: number[] | undefined,
  classCount: number,
  margin: number,
): MotionIssue | null {
  // Output order is pinned by the model contracts in uzsl-assets.mjs.
  if (
    !Array.isArray(order) ||
    order.length !== classCount + 3 ||
    !order.every(Number.isFinite) ||
    !Number.isInteger(id) ||
    id < 1 ||
    id >= classCount ||
    !Number.isFinite(margin) ||
    margin <= 0
  )
    throw Error("Invalid motion verification");
  const rival = Math.max(...order.filter((_, index) => index !== id));
  if (order[id] - rival >= margin) return null;
  return order[classCount] === rival && rival > order[id]
    ? "direction"
    : "sequence";
}
