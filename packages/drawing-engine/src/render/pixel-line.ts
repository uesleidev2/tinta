import type { CoverageMask } from './mask.js';

/** Visits every pixel of the 8-connected Bresenham line between two integer pixels, endpoints included. */
export function bresenham(x0: number, y0: number, x1: number, y1: number, visit: (x: number, y: number) => void): void {
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    visit(x, y);
    if (x === x1 && y === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** Square side used by pencil and eraser for a given op size. */
export function hardStampSize(size: number): number {
  return Math.max(1, Math.round(size));
}

let spanMin = new Int32Array(0);
let spanMax = new Int32Array(0);

/**
 * Aliased pencil/eraser line: a side x side square stamped at every Bresenham pixel from (x0, y0) to (x1, y1)
 * (coordinates floored). The square's top-left sits floor((side - 1) / 2) up-left of the pixel.
 * Filled as per-row spans so cost is O(length * side), not O(length * side^2).
 */
export function stampSquareLine(mask: CoverageMask, ax: number, ay: number, bx: number, by: number, side: number): void {
  const x0 = Math.floor(ax);
  const y0 = Math.floor(ay);
  const x1 = Math.floor(bx);
  const y1 = Math.floor(by);
  const off = (side - 1) >> 1;
  const top = Math.min(y0, y1) - off;
  const rows = Math.abs(y1 - y0) + side;
  if (spanMin.length < rows) {
    spanMin = new Int32Array(rows * 2);
    spanMax = new Int32Array(rows * 2);
  }
  spanMin.fill(0x7fffffff, 0, rows);
  spanMax.fill(-0x80000000, 0, rows);
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    const left = x - off;
    const right = left + side;
    const first = y - off - top;
    for (let r = first; r < first + side; r++) {
      if (left < (spanMin[r] as number)) spanMin[r] = left;
      if (right > (spanMax[r] as number)) spanMax[r] = right;
    }
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  for (let r = 0; r < rows; r++) {
    const a = spanMin[r] as number;
    const b = spanMax[r] as number;
    if (b > a) mask.fillSpan(top + r, a, b);
  }
}

/** Rasterizes a full pencil/eraser polyline. A single point stamps once. */
export function rasterizeHardStroke(mask: CoverageMask, points: ArrayLike<number>, size: number): void {
  const count = points.length >> 1;
  if (count === 0) return;
  const side = hardStampSize(size);
  if (count === 1) {
    const x = points[0] as number;
    const y = points[1] as number;
    stampSquareLine(mask, x, y, x, y, side);
    return;
  }
  for (let i = 1; i < count; i++) {
    stampSquareLine(
      mask,
      points[i * 2 - 2] as number,
      points[i * 2 - 1] as number,
      points[i * 2] as number,
      points[i * 2 + 1] as number,
      side,
    );
  }
}
