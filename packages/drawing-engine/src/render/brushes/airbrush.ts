import { forEachSpaced } from '../points.js';
import { createPrng } from '../prng.js';
import type { Brush } from './types.js';

const DOT_ALPHA = 0.35;

export function airbrushRadius(size: number): number {
  return Math.max(1.5, size * 1.5);
}

/** Spray of single-pixel translucent dots, uniformly distributed in a disc; dot count grows with distance. */
export const airbrush: Brush = {
  reach: (size) => airbrushRadius(size) + 1,
  paint(mask, input) {
    const radius = airbrushRadius(input.size);
    const perStep = Math.max(2, Math.round(radius * 0.45));
    const random = createPrng(input.seed);
    forEachSpaced(input.points, input.count, Math.max(1, input.size / 4), (cx, cy) => {
      for (let i = 0; i < perStep; i++) {
        const angle = random() * Math.PI * 2;
        const distance = Math.sqrt(random()) * radius;
        mask.over(Math.floor(cx + Math.cos(angle) * distance), Math.floor(cy + Math.sin(angle) * distance), DOT_ALPHA);
      }
    });
  },
};
