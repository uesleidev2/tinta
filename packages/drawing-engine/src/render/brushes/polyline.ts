import type { BrushInput } from './types.js';

/** Calls `segment` for each consecutive point pair; a single point yields one zero-length segment. */
export function forEachSegment(
  input: BrushInput,
  segment: (ax: number, ay: number, bx: number, by: number, index: number) => void,
): void {
  const { points, count } = input;
  if (count === 0) return;
  if (count === 1) {
    segment(points[0] as number, points[1] as number, points[0] as number, points[1] as number, 0);
    return;
  }
  for (let i = 1; i < count; i++) {
    segment(points[i * 2 - 2] as number, points[i * 2 - 1] as number, points[i * 2] as number, points[i * 2 + 1] as number, i - 1);
  }
}
