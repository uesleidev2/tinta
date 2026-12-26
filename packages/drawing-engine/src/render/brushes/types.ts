import type { CoverageMask } from '../mask.js';

export interface BrushInput {
  /** Smoothed polyline, flat [x, y, ...]; only the first `count` points are valid. */
  points: Float64Array;
  count: number;
  size: number;
  seed: number;
  /** Stroke-wide index of the first segment (when painting a window of a longer stroke). Default 0. */
  indexBase?: number;
  /** Segments with a stroke-wide index below this only update brush state and paint nothing. Default 0. */
  paintFrom?: number;
  /** Stroke-wide index of the stroke's final segment, or -1 when it is not in this window. Default: the last one here. */
  lastIndex?: number;
}

/** A brush writes coverage (0..1) into a mask; the stroke's color and opacity are applied by the caller. */
export interface Brush {
  /** Max distance from the polyline at which the brush may write coverage. */
  reach(size: number): number;
  paint(mask: CoverageMask, input: BrushInput): void;
}
