import { convexCoverage, convexHull } from '../raster.js';
import { forEachSegment, lastSegmentIndex } from './polyline.js';
import type { Brush } from './types.js';

const MARKER_ALPHA = 0.5;
/** Interior segment ends overlap their neighbour so antialiased seams between quads stay fully covered. */
const SEAM_OVERLAP = 1;
const quad = new Float64Array(8);
const joint = new Float64Array(8);
const hull = new Float64Array(16);

/**
 * Flat translucent ink: square caps at the stroke ends, bevel joins between segments. Max coverage means
 * overlaps inside one stroke never darken.
 */
export const markerBrush: Brush = {
  reach: (size) => (size / 2) * Math.SQRT2 + 1,
  paint(mask, input) {
    const r = Math.max(0.5, input.size / 2);
    const lastIndex = lastSegmentIndex(input);
    let dx = 1;
    let dy = 0;
    forEachSegment(
      input,
      (ax, ay, bx, by, index, paint) => {
        const prevNx = -dy * r;
        const prevNy = dx * r;
        const length = Math.hypot(bx - ax, by - ay);
        if (length > 0) {
          dx = (bx - ax) / length;
          dy = (by - ay) / length;
        }
        const nx = -dy * r;
        const ny = dx * r;
        if (!paint) return;
        const start = index === 0 ? r : SEAM_OVERLAP;
        const end = index === lastIndex ? r : SEAM_OVERLAP;
        quad[0] = ax - dx * start + nx;
        quad[1] = ay - dy * start + ny;
        quad[2] = bx + dx * end + nx;
        quad[3] = by + dy * end + ny;
        quad[4] = bx + dx * end - nx;
        quad[5] = by + dy * end - ny;
        quad[6] = ax - dx * start - nx;
        quad[7] = ay - dy * start - ny;
        convexCoverage(mask, quad, 4, MARKER_ALPHA);
        if (index > 0) {
          joint[0] = ax + prevNx;
          joint[1] = ay + prevNy;
          joint[2] = ax - prevNx;
          joint[3] = ay - prevNy;
          joint[4] = ax + nx;
          joint[5] = ay + ny;
          joint[6] = ax - nx;
          joint[7] = ay - ny;
          const n = convexHull(joint, 4, hull);
          convexCoverage(mask, hull, n, MARKER_ALPHA);
        }
      },
      true,
    );
  },
};
