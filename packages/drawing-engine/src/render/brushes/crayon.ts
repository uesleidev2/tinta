import { hashNoise } from '../prng.js';
import { capsuleCoverage } from '../raster.js';
import { forEachSegment } from './polyline.js';
import type { Brush } from './types.js';

/** Waxy stroke: full-width coverage broken up by a fixed two-scale paper grain (pigment skips the valleys). */
export const crayonBrush: Brush = {
  reach: (size) => size / 2 + 1,
  paint(mask, input) {
    const radius = Math.max(1, input.size / 2);
    forEachSegment(input, (ax, ay, bx, by) => capsuleCoverage(mask, ax, ay, bx, by, radius));
    const seed = input.seed;
    const coarseSeed = seed ^ 0x9e3779b9;
    const data = mask.data;
    for (let y = 0; y < mask.height; y++) {
      const gy = mask.y + y;
      for (let x = 0; x < mask.width; x++) {
        const i = y * mask.width + x;
        const v = data[i] as number;
        if (v === 0) continue;
        const gx = mask.x + x;
        const grain = 0.55 * hashNoise(gx, gy, seed) + 0.45 * hashNoise(gx >> 1, gy >> 1, coarseSeed);
        data[i] = v * (grain > 0.42 ? 0.92 : grain * 0.6);
      }
    }
  },
};
