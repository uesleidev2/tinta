import type { Rect } from '@tinta/shared';
import type { PixelBuffer } from './flood-fill.js';

export interface MagicWandOptions {
  /** 0..100 percent, like Paint.NET. 0 selects only the exact color, 100 everything. */
  tolerance: number;
  /** Select every similar pixel in the image instead of only the connected (4-neighbor) region. */
  global: boolean;
}

/**
 * Paint.NET's color distance test: the summed squared RGBA difference must not exceed 4 · tol², where
 * tol = (tolerance / 100)² · 256, so low tolerances are strict and 50% allows about 64 levels per channel.
 */
export function wandThreshold(tolerance: number): number {
  const t = Math.max(0, Math.min(100, tolerance)) / 100;
  const tol = t * t * 256;
  return tol * tol * 4;
}

/** Pixels similar to the one at (x, y), as 1/0 flags over the whole image (row-major), or null outside it. */
export function magicWandMask(image: PixelBuffer, x: number, y: number, options: MagicWandOptions): Uint8Array | null {
  const { data, width, height } = image;
  const sx = Math.floor(x);
  const sy = Math.floor(y);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;
  const s = (sy * width + sx) * 4;
  const r0 = data[s] as number;
  const g0 = data[s + 1] as number;
  const b0 = data[s + 2] as number;
  const a0 = data[s + 3] as number;
  const limit = wandThreshold(options.tolerance);
  const total = width * height;
  const similar = (p: number): boolean => {
    const i = p * 4;
    const dr = (data[i] as number) - r0;
    const dg = (data[i + 1] as number) - g0;
    const db = (data[i + 2] as number) - b0;
    const da = (data[i + 3] as number) - a0;
    return dr * dr + dg * dg + db * db + da * da <= limit;
  };
  const mask = new Uint8Array(total);
  if (options.global) {
    for (let p = 0; p < total; p++) if (similar(p)) mask[p] = 1;
    return mask;
  }
  const visited = new Uint8Array(total);
  let stack = new Int32Array(1024);
  let top = 0;
  const push = (p: number) => {
    if (top === stack.length) {
      const next = new Int32Array(stack.length * 2);
      next.set(stack);
      stack = next;
    }
    stack[top++] = p;
  };
  push(sy * width + sx);
  while (top > 0) {
    const p = stack[--top] as number;
    if (visited[p]) continue;
    const row = p - (p % width);
    let left = p;
    while (left > row && !visited[left - 1] && similar(left - 1)) left--;
    let right = p;
    while (right < row + width - 1 && !visited[right + 1] && similar(right + 1)) right++;
    if (!similar(p)) {
      visited[p] = 1;
      continue;
    }
    for (let q = left; q <= right; q++) {
      visited[q] = 1;
      mask[q] = 1;
    }
    for (const offset of [-width, width]) {
      const nrow = row + offset;
      if (nrow < 0 || nrow >= total) continue;
      let inRun = false;
      for (let q = left + offset; q <= right + offset; q++) {
        const ok = !visited[q] && similar(q);
        if (ok && !inRun) push(q);
        inRun = ok;
      }
    }
  }
  return mask;
}

/** Bounding box of the set flags of a row-major mask, or null when none is set. */
export function maskBounds(mask: Uint8Array, width: number, height: number): Rect | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (!mask[row + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/**
 * Outlines of the set pixels of a row-major mask as closed contours along pixel edges (flat integer corner
 * points, collinear points removed). Outer edges and hole edges both come out, so filling the contours with the
 * even-odd rule reproduces the mask exactly.
 */
export function traceMaskContours(mask: Uint8Array, width: number, height: number): number[][] {
  const bounds = maskBounds(mask, width, height);
  if (!bounds) return [];
  const bw = bounds.width;
  const bh = bounds.height;
  const vw = bw + 1;
  const out1 = new Int32Array(vw * (bh + 1)).fill(-1);
  const out2 = new Int32Array(vw * (bh + 1)).fill(-1);
  const set = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < bw && y < bh && mask[(bounds.y + y) * width + bounds.x + x] === 1;
  const edge = (fx: number, fy: number, tx: number, ty: number) => {
    const from = fy * vw + fx;
    if (out1[from] === -1) out1[from] = ty * vw + tx;
    else out2[from] = ty * vw + tx;
  };
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (!set(x, y)) continue;
      if (!set(x, y - 1)) edge(x, y, x + 1, y);
      if (!set(x + 1, y)) edge(x + 1, y, x + 1, y + 1);
      if (!set(x, y + 1)) edge(x + 1, y + 1, x, y + 1);
      if (!set(x - 1, y)) edge(x, y + 1, x, y);
    }
  }
  const contours: number[][] = [];
  const take = (v: number): number => {
    const a = out1[v] as number;
    if (a !== -1) {
      out1[v] = out2[v] as number;
      out2[v] = -1;
      return a;
    }
    return -1;
  };
  for (let start = 0; start < out1.length; start++) {
    while (out1[start] !== -1) {
      const loop: number[] = [start];
      let cur = take(start);
      while (cur !== start && cur !== -1) {
        loop.push(cur);
        cur = take(cur);
      }
      const n = loop.length;
      const points: number[] = [];
      for (let k = 0; k < n; k++) {
        const prev = loop[(k + n - 1) % n] as number;
        const v = loop[k] as number;
        const next = loop[(k + 1) % n] as number;
        if (v - prev === next - v) continue;
        points.push(bounds.x + (v % vw), bounds.y + Math.floor(v / vw));
      }
      if (points.length >= 6) contours.push(points);
    }
  }
  return contours;
}

function contourArea(points: readonly number[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i += 2) {
    const j = (i + 2) % points.length;
    area += (points[i] as number) * (points[j + 1] as number) - (points[j] as number) * (points[i + 1] as number);
  }
  return Math.abs(area) / 2;
}

const contourCost = (c: readonly number[]): number => c.length / 2 + 3;

/**
 * The contours whose joined polygon (see contoursToPolygon) fits in `maxPairs` points, dropping the smallest
 * contours first (tiny islands and holes of a noisy region).
 */
export function limitContours(contours: readonly number[][], maxPairs: number): number[][] {
  const valid = contours.filter((c) => c.length >= 6);
  let total = valid.reduce((sum, c) => sum + contourCost(c), 0);
  if (total <= maxPairs) return valid;
  const keep = new Set<number[]>();
  total = 0;
  for (const c of [...valid].sort((a, b) => contourArea(b) - contourArea(a))) {
    if (total + contourCost(c) > maxPairs) continue;
    keep.add(c);
    total += contourCost(c);
  }
  return valid.filter((c) => keep.has(c));
}

/**
 * Joins contours into one polygon that fills like the contours under the even-odd rule: every contour hangs off
 * a vertical spine at the leftmost x by a horizontal bridge. Spine segments are walked exactly twice at the same
 * x (they cancel) and horizontal bridges never cross a pixel-center row, so scanline fills and canvas even-odd
 * paths stay exact. When the points would exceed `maxPairs`, the smallest contours are dropped.
 */
export function contoursToPolygon(contours: readonly number[][], maxPairs = Infinity): number[] {
  const kept = limitContours(contours, maxPairs);
  if (kept.length === 0) return [];
  if (kept.length === 1) return [...kept[0]!];
  let spine = Infinity;
  for (const c of kept) for (let i = 0; i < c.length; i += 2) if ((c[i] as number) < spine) spine = c[i] as number;
  const ordered = [...kept].sort((a, b) => (a[1] as number) - (b[1] as number));
  const out: number[] = [];
  for (const c of ordered) {
    const sx = c[0] as number;
    const sy = c[1] as number;
    out.push(spine, sy);
    for (const n of c) out.push(n);
    out.push(sx, sy, spine, sy);
  }
  return out;
}
