import { MAX_CANVAS_AREA, MAX_CANVAS_DIMENSION, type CanvasTransform, type QuarterTurn, type Rect } from '@tinta/shared';

/** 2D affine matrix in canvas order: x' = a*x + c*y + e, y' = b*x + d*y + f. */
export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

export function applyMatrix(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** m1 * m2: applies m2 first, then m1. */
export function multiplyMatrix(m1: Matrix, m2: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

/** Size of a w x h image after a clockwise quarter turn. */
export function orientedSize(width: number, height: number, rotation: QuarterTurn): { width: number; height: number } {
  return rotation === 90 || rotation === 270 ? { width: height, height: width } : { width, height };
}

const QUARTER_ROTATION: Record<QuarterTurn, Matrix> = {
  0: [1, 0, 0, 1, 0, 0],
  90: [0, 1, -1, 0, 0, 0],
  180: [-1, 0, 0, -1, 0, 0],
  270: [0, -1, 1, 0, 0, 0],
};

/**
 * Maps source pixel space (0..srcWidth, 0..srcHeight) into `rect`: rotate clockwise by `rotation`, then flip
 * (in the rotated orientation), then scale to fill the rect.
 */
export function placementMatrix(
  srcWidth: number,
  srcHeight: number,
  rect: Rect,
  rotation: QuarterTurn,
  flipX: boolean,
  flipY: boolean,
): Matrix {
  const oriented = orientedSize(srcWidth, srcHeight, rotation);
  const sx = (oriented.width > 0 ? rect.width / oriented.width : 0) * (flipX ? -1 : 1);
  const sy = (oriented.height > 0 ? rect.height / oriented.height : 0) * (flipY ? -1 : 1);
  const center: Matrix = [1, 0, 0, 1, -srcWidth / 2, -srcHeight / 2];
  const place: Matrix = [sx, 0, 0, sy, rect.x + rect.width / 2, rect.y + rect.height / 2];
  return multiplyMatrix(place, multiplyMatrix(QUARTER_ROTATION[rotation], center));
}

/** New canvas size and the matrix mapping old pixel coordinates onto it. */
export function canvasTransformLayout(
  width: number,
  height: number,
  transform: CanvasTransform,
): { width: number; height: number; matrix: Matrix } {
  switch (transform) {
    case 'rotate-cw':
      return { width: height, height: width, matrix: [0, 1, -1, 0, height, 0] };
    case 'rotate-ccw':
      return { width: height, height: width, matrix: [0, -1, 1, 0, 0, width] };
    case 'rotate-180':
      return { width, height, matrix: [-1, 0, 0, -1, width, height] };
    case 'flip-horizontal':
      return { width, height, matrix: [-1, 0, 0, 1, width, 0] };
    case 'flip-vertical':
      return { width, height, matrix: [1, 0, 0, -1, 0, height] };
  }
}

function clampCanvasSize(width: number, height: number): { width: number; height: number } {
  const w = Math.min(MAX_CANVAS_DIMENSION, Math.max(1, width));
  const h = Math.min(MAX_CANVAS_DIMENSION, Math.max(1, height), Math.max(1, Math.floor(MAX_CANVAS_AREA / w)));
  return { width: w, height: h };
}

/**
 * Stretch to (width x height), then skew by (skewX, skewY) degrees like Paint's "Resize and Skew": a positive
 * horizontal skew slides lower rows to the right. The canvas grows to contain the skewed image (capped to the
 * canvas limits, cropping the far side if exceeded).
 */
export function scaleSkewLayout(
  srcWidth: number,
  srcHeight: number,
  width: number,
  height: number,
  skewX: number,
  skewY: number,
): { width: number; height: number; matrix: Matrix } {
  const sx = srcWidth > 0 ? width / srcWidth : 1;
  const sy = srcHeight > 0 ? height / srcHeight : 1;
  const tx = Math.tan((skewX * Math.PI) / 180);
  const ty = Math.tan((skewY * Math.PI) / 180);
  const offsetX = tx < 0 ? -tx * height : 0;
  const offsetY = ty < 0 ? -ty * width : 0;
  const size = clampCanvasSize(Math.ceil(width + Math.abs(tx) * height - 1e-9), Math.ceil(height + Math.abs(ty) * width - 1e-9));
  return { ...size, matrix: [sx, ty * sx, tx * sy, sy, offsetX, offsetY] };
}
