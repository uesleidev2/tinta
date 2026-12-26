import type { BrushInput } from './types.js';

/** Stroke-wide index of the last segment for this input (see BrushInput.lastIndex). */
export function lastSegmentIndex(input: BrushInput): number {
  return input.lastIndex ?? (input.indexBase ?? 0) + Math.max(0, input.count - 2);
}

/**
 * Calls `segment` for each consecutive point pair with its stroke-wide index; a single point yields one
 * zero-length segment. Segments before `input.paintFrom` are skipped, or passed with `paint = false` when
 * `withContext` is set so brushes that carry state between segments can update it.
 */
export function forEachSegment(
  input: BrushInput,
  segment: (ax: number, ay: number, bx: number, by: number, index: number, paint: boolean) => void,
  withContext = false,
): void {
  const { points, count } = input;
  const base = input.indexBase ?? 0;
  const from = input.paintFrom ?? 0;
  if (count === 0) return;
  if (count === 1) {
    if (base >= from) segment(points[0] as number, points[1] as number, points[0] as number, points[1] as number, base, true);
    return;
  }
  for (let i = 1; i < count; i++) {
    const index = base + i - 1;
    const paint = index >= from;
    if (!paint && !withContext) continue;
    segment(points[i * 2 - 2] as number, points[i * 2 - 1] as number, points[i * 2] as number, points[i * 2 + 1] as number, index, paint);
  }
}
