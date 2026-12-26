import { BRUSH_KINDS, type BrushKind, type StrokeOp } from '@tinta/shared';
import { CoverageMask, getStrokeBounds, rasterizeStroke } from '../src/render/index.js';

export const ALL_BRUSHES: readonly BrushKind[] = BRUSH_KINDS;

export function strokeOp(overrides: Partial<StrokeOp> = {}): StrokeOp {
  return {
    kind: 'stroke',
    tool: 'brush',
    brush: 'brush',
    color: '#000000',
    size: 8,
    opacity: 1,
    seed: 42,
    points: [10, 10, 60, 30, 90, 80],
    ...overrides,
  };
}

/** Rasterizes into a mask covering the op bounds plus a margin, so writes outside the bounds are detectable. */
export function rasterize(op: StrokeOp, margin = 20): CoverageMask {
  const b = getStrokeBounds(op) ?? { x: 0, y: 0, width: 1, height: 1 };
  const mask = new CoverageMask({ x: b.x - margin, y: b.y - margin, width: b.width + margin * 2, height: b.height + margin * 2 });
  rasterizeStroke(mask, op);
  return mask;
}

export function coveredPixels(mask: CoverageMask): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) if ((mask.data[y * mask.width + x] as number) > 0) out.push([mask.x + x, mask.y + y]);
  }
  return out;
}

export function sum(mask: CoverageMask): number {
  let total = 0;
  for (const v of mask.data) total += v;
  return total;
}
