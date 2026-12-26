import type { CoverageMask } from '../mask.js';

export interface BrushInput {
  /** Smoothed polyline, flat [x, y, ...]; only the first `count` points are valid. */
  points: Float64Array;
  count: number;
  size: number;
  seed: number;
}

/** A brush writes coverage (0..1) into a mask; the stroke's color and opacity are applied by the caller. */
export interface Brush {
  /** Max distance from the polyline at which the brush may write coverage. */
  reach(size: number): number;
  paint(mask: CoverageMask, input: BrushInput): void;
}
