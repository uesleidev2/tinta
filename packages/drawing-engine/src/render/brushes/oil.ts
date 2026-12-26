import { capsuleCoverage } from '../raster.js';
import { createPrng, hashNoise } from '../prng.js';
import { forEachSegment } from './polyline.js';
import type { Brush } from './types.js';

/**
 * Thick paint: an opaque core plus bristle sub-strokes at fixed offsets with jittered paths; bristles near the
 * edge carry less paint, which gives the streaky, soft-edged texture.
 */
export const oilBrush: Brush = {
  reach: (size) => size * 0.75 + 2,
  paint(mask, input) {
    const { size, seed } = input;
    const random = createPrng(seed);
    const spread = size * 0.45;
    const count = Math.min(16, Math.max(4, Math.round(size * 0.3)));
    const bristles = new Float64Array(count * 3);
    for (let b = 0; b < count; b++) {
      const angle = random() * Math.PI * 2;
      const distance = Math.sqrt(random()) * spread;
      const falloff = spread > 0 ? distance / spread : 0;
      bristles[b * 3] = Math.cos(angle) * distance;
      bristles[b * 3 + 1] = Math.sin(angle) * distance;
      bristles[b * 3 + 2] = (0.65 + 0.35 * random()) * (1 - 0.6 * falloff * falloff);
    }
    const coreRadius = Math.max(0.5, size * 0.3);
    const bristleRadius = Math.max(0.5, size / 8);
    const jitter = size * 0.05;
    forEachSegment(input, (ax, ay, bx, by, index) => {
      capsuleCoverage(mask, ax, ay, bx, by, coreRadius, 0.85);
      for (let b = 0; b < count; b++) {
        const ox = bristles[b * 3] as number;
        const oy = bristles[b * 3 + 1] as number;
        const strength = bristles[b * 3 + 2] as number;
        const j0x = (hashNoise(index, b * 2, seed) - 0.5) * 2 * jitter;
        const j0y = (hashNoise(index, b * 2 + 1, seed) - 0.5) * 2 * jitter;
        const j1x = (hashNoise(index + 1, b * 2, seed) - 0.5) * 2 * jitter;
        const j1y = (hashNoise(index + 1, b * 2 + 1, seed) - 0.5) * 2 * jitter;
        capsuleCoverage(mask, ax + ox + j0x, ay + oy + j0y, bx + ox + j1x, by + oy + j1y, bristleRadius, strength);
      }
    });
  },
};
