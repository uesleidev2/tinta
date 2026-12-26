import { convexCoverage, convexHull } from '../raster.js';
import { forEachSegment } from './polyline.js';
import type { Brush } from './types.js';

const corners = new Float64Array(16);
const hull = new Float64Array(16);

/**
 * Flat nib held at a fixed angle (degrees, counter-clockwise from +x on screen). Each segment fills the convex
 * hull of the nib rectangle at both ends, so strokes are wide across the nib and thin along it.
 */
export function createCalligraphyBrush(angleDegrees: number, lengthScale: number, thicknessScale: number): Brush {
  const angle = (angleDegrees * Math.PI) / 180;
  const ux = Math.cos(angle);
  const uy = -Math.sin(angle);
  return {
    reach: (size) => (size * lengthScale) / 2 + (size * thicknessScale) / 2 + 2,
    paint(mask, input) {
      const half = Math.max(1, input.size * lengthScale) / 2;
      const thin = Math.max(1, input.size * thicknessScale) / 2;
      const hx = ux * half;
      const hy = uy * half;
      const tx = -uy * thin;
      const ty = ux * thin;
      forEachSegment(input, (ax, ay, bx, by) => {
        let k = 0;
        for (let e = 0; e < 2; e++) {
          const px = e === 0 ? ax : bx;
          const py = e === 0 ? ay : by;
          for (let s = 0; s < 4; s++) {
            const su = s < 2 ? 1 : -1;
            const st = s % 2 === 0 ? 1 : -1;
            corners[k++] = px + su * hx + st * tx;
            corners[k++] = py + su * hy + st * ty;
          }
        }
        const n = convexHull(corners, 8, hull);
        convexCoverage(mask, hull, n);
      });
    },
  };
}

export const calligraphyBrush = createCalligraphyBrush(45, 1, 0.25);
export const calligraphyPen = createCalligraphyBrush(135, 0.85, 0.16);
