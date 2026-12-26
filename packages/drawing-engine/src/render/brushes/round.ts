import { capsuleCoverage } from '../raster.js';
import { forEachSegment } from './polyline.js';
import type { Brush } from './types.js';

/** The default brush: antialiased round caps and joins, width = size. */
export const roundBrush: Brush = {
  reach: (size) => size / 2 + 1,
  paint(mask, input) {
    const radius = Math.max(0.5, input.size / 2);
    forEachSegment(input, (ax, ay, bx, by) => capsuleCoverage(mask, ax, ay, bx, by, radius));
  },
};
