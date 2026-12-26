import type { DrawOp, Rect } from '@tinta/shared';
import { inflateRect, pixelRect, unionRect } from './rect.js';
import { getShapeBounds } from './shapes.js';
import { getStrokeBounds } from './stroke.js';

/**
 * Conservative integer dirty rect of what renderOp may paint for `op` (may extend past the canvas).
 * null means the whole canvas (flood fill); an empty rect means nothing is painted.
 */
export function getOpBounds(op: DrawOp): Rect | null {
  switch (op.kind) {
    case 'stroke':
      return getStrokeBounds(op) ?? { x: 0, y: 0, width: 0, height: 0 };
    case 'shape':
      return getShapeBounds(op);
    case 'fill':
      return null;
    case 'text':
    case 'erase-region':
      return pixelRect(inflateRect(op.rect, 1));
    case 'image':
    case 'alpha-mask':
    case 'adjust':
    case 'gradient':
      return pixelRect(inflateRect(op.rect, 1));
    case 'selection':
      return pixelRect(inflateRect(unionRect(op.source, op.target), 1));
  }
}
