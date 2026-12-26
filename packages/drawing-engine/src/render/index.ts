export type { Context2D, RenderEnv, Surface } from './types.js';
export { renderOp } from './render-op.js';
export { renderCanvasOp } from './canvas-ops.js';
export { getOpBounds } from './bounds.js';
export {
  buildShapePath,
  getShapeBounds,
  shapeGeometry,
  shapeVertices,
  tracePath,
  type PathCommand,
  type PathSink,
  type ShapeGeometry,
} from './shapes.js';
export { createPrng, hashNoise } from './prng.js';
export { floodFill, type PixelBuffer } from './flood-fill.js';
export { layoutText, wrapText, fontString, textLineHeight, type TextLayout, type TextLine, type MeasureText } from './text.js';
export { getStrokeBounds, rasterizeStroke, renderColorErasePreview } from './stroke.js';
export { CoverageMask } from './mask.js';
export { bresenham } from './pixel-line.js';
export { polygonMask, polygonSpans } from './region.js';
export { adjustReach, applyAdjust, defaultAdjustParams, renderAdjust } from './adjust.js';
export { applyGradient, gradientPosition, renderGradient } from './gradient.js';
export { contoursToPolygon, limitContours, magicWandMask, maskBounds, traceMaskContours, wandThreshold, type MagicWandOptions } from './magic-wand.js';
export { canvasTransformLayout, orientedSize, placementMatrix, scaleSkewLayout, type Matrix } from './transform.js';
export { IncrementalStroke } from './stroke-preview.js';
