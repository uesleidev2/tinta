import { hashNoise } from '../prng.js';
import { capsuleProximity } from '../raster.js';
import { forEachSegment } from './polyline.js';
import type { Brush } from './types.js';

export function watercolorRadius(size: number): number {
  return Math.max(1, size * 0.6);
}

/**
 * Wet wash: low alpha inside, pigment pooling (darker) toward the edge, faint blotchy texture.
 * Built from the distance to the stroke centerline so the profile is the same along the whole stroke.
 */
export const watercolorBrush: Brush = {
  reach: (size) => watercolorRadius(size) + 1,
  paint(mask, input) {
    const radius = watercolorRadius(input.size);
    const reach = radius + 0.5;
    forEachSegment(input, (ax, ay, bx, by) => capsuleProximity(mask, ax, ay, bx, by, radius));
    const seed = input.seed;
    const data = mask.data;
    for (let y = 0; y < mask.height; y++) {
      for (let x = 0; x < mask.width; x++) {
        const i = y * mask.width + x;
        const p = data[i] as number;
        if (p === 0) continue;
        const edge = 1 - p;
        const pooled = 0.3 + 0.35 * edge * edge * edge * edge;
        const texture = 0.85 + 0.15 * hashNoise((mask.x + x) >> 1, (mask.y + y) >> 1, seed);
        data[i] = Math.min(1, p * reach) * pooled * texture;
      }
    }
  },
};
