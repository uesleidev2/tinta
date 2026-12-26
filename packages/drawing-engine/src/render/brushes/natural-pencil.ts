import { hashNoise } from '../prng.js';
import { capsuleCoverage } from '../raster.js';
import { forEachSegment } from './polyline.js';
import type { Brush } from './types.js';

/** Graphite: a thin line (half the size) whose density follows a fine per-pixel grain. */
export const naturalPencilBrush: Brush = {
  reach: (size) => size / 4 + 1,
  paint(mask, input) {
    const radius = Math.max(0.6, input.size / 4);
    forEachSegment(input, (ax, ay, bx, by) => capsuleCoverage(mask, ax, ay, bx, by, radius, 0.9));
    const seed = input.seed;
    const data = mask.data;
    for (let y = 0; y < mask.height; y++) {
      for (let x = 0; x < mask.width; x++) {
        const i = y * mask.width + x;
        const v = data[i] as number;
        if (v !== 0) data[i] = v * (0.35 + 0.65 * hashNoise(mask.x + x, mask.y + y, seed));
      }
    }
  },
};
