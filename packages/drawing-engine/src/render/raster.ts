import type { CoverageMask } from './mask.js';

const COVERAGE = 0;
const PROXIMITY = 1;
type CapsuleMode = typeof COVERAGE | typeof PROXIMITY;

function capsule(
  mask: CoverageMask,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
  alpha: number,
  mode: CapsuleMode,
): void {
  const r = Math.max(0.5, radius);
  const reach = r + 0.5;
  const reach2 = reach * reach;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const length = Math.sqrt(len2);
  const ux = length > 0 ? dx / length : 0;
  const uy = length > 0 ? dy / length : 0;
  const y0 = Math.max(mask.y, Math.floor(Math.min(ay, by) - reach));
  const y1 = Math.min(mask.y + mask.height - 1, Math.ceil(Math.max(ay, by) + reach));
  const xMin = mask.x;
  const xMax = mask.x + mask.width - 1;
  const data = mask.data;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5 - ay;
    // Row interval (relative to ax) where the capsule can reach: union of both end discs and the side band.
    let lo = Infinity;
    let hi = -Infinity;
    const ha = reach2 - py * py;
    if (ha > 0) {
      const s = Math.sqrt(ha);
      lo = -s;
      hi = s;
    }
    const qy = py - dy;
    const hb = reach2 - qy * qy;
    if (hb > 0) {
      const s = Math.sqrt(hb);
      if (dx - s < lo) lo = dx - s;
      if (dx + s > hi) hi = dx + s;
    }
    if (length > 0) {
      let bandLo = -Infinity;
      let bandHi = Infinity;
      // |n . p| < reach with n = (-uy, ux)
      if (uy !== 0) {
        const a = (-reach - ux * py) / -uy;
        const b = (reach - ux * py) / -uy;
        bandLo = Math.max(bandLo, Math.min(a, b));
        bandHi = Math.min(bandHi, Math.max(a, b));
      } else if (Math.abs(ux * py) >= reach) {
        bandHi = -Infinity;
      }
      // 0 <= u . p <= length
      if (ux !== 0) {
        const a = -uy * py / ux;
        const b = (length - uy * py) / ux;
        bandLo = Math.max(bandLo, Math.min(a, b));
        bandHi = Math.min(bandHi, Math.max(a, b));
      } else {
        const along = uy * py;
        if (along < 0 || along > length) bandHi = -Infinity;
      }
      if (bandHi > bandLo) {
        if (bandLo < lo) lo = bandLo;
        if (bandHi > hi) hi = bandHi;
      }
    }
    if (hi < lo) continue;
    const x0 = Math.max(xMin, Math.floor(ax + lo - 0.5));
    const x1 = Math.min(xMax, Math.ceil(ax + hi - 0.5));
    const row = (y - mask.y) * mask.width - mask.x;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - ax;
      let t = len2 > 0 ? (px * dx + py * dy) / len2 : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const ex = px - dx * t;
      const ey = py - dy * t;
      const d2 = ex * ex + ey * ey;
      if (d2 >= reach2) continue;
      const d = Math.sqrt(d2);
      let v = mode === COVERAGE ? Math.min(1, reach - d) * alpha : (reach - d) / reach;
      if (v > 1) v = 1;
      const i = row + x;
      if (v > (data[i] as number)) data[i] = v;
    }
  }
}

/** Antialiased round-capped segment of the given radius, written with max coverage. */
export function capsuleCoverage(
  mask: CoverageMask,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
  alpha = 1,
): void {
  capsule(mask, ax, ay, bx, by, radius, alpha, COVERAGE);
}

/**
 * Writes normalized closeness to the segment: (reach - distance) / reach with reach = radius + 0.5, so 1 on the
 * centerline and 0 just outside the edge. Max-combined, so after a whole polyline each pixel holds its
 * distance to the nearest segment; brushes then map it through their own profile.
 */
export function capsuleProximity(mask: CoverageMask, ax: number, ay: number, bx: number, by: number, radius: number): void {
  capsule(mask, ax, ay, bx, by, radius, 1, PROXIMITY);
}

let edges = new Float64Array(48);

/**
 * Antialiased convex polygon (flat [x, y, ...] vertices, either winding) written with max coverage.
 * Coverage is approximated from the signed distance to the nearest edge, exact for edges away from corners.
 */
export function convexCoverage(mask: CoverageMask, verts: ArrayLike<number>, n: number, alpha = 1): void {
  if (n < 3) return;
  let area = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = verts[i * 2] as number;
    const y = verts[i * 2 + 1] as number;
    const j = (i + 1) % n;
    area += x * (verts[j * 2 + 1] as number) - (verts[j * 2] as number) * y;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (area === 0) return;
  const sign = area > 0 ? 1 : -1;
  if (edges.length < n * 3) edges = new Float64Array(n * 6);
  let m = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const vx = verts[i * 2] as number;
    const vy = verts[i * 2 + 1] as number;
    const ex = (verts[j * 2] as number) - vx;
    const ey = (verts[j * 2 + 1] as number) - vy;
    const length = Math.sqrt(ex * ex + ey * ey);
    if (length === 0) continue;
    // Outward unit normal for the polygon's winding (y axis points down): distance = nx * x + ny * y - c.
    const nx = (sign * ey) / length;
    const ny = (-sign * ex) / length;
    edges[m * 3] = nx;
    edges[m * 3 + 1] = ny;
    edges[m * 3 + 2] = nx * vx + ny * vy;
    m++;
  }
  const xMin = Math.max(mask.x, Math.floor(minX - 1));
  const xMax = Math.min(mask.x + mask.width - 1, Math.ceil(maxX + 1));
  const y0 = Math.max(mask.y, Math.floor(minY - 1));
  const y1 = Math.min(mask.y + mask.height - 1, Math.ceil(maxY + 1));
  const data = mask.data;
  for (let y = y0; y <= y1; y++) {
    const cy = y + 0.5;
    // Pixel centers with any coverage satisfy nx * cx <= 0.5 + c - ny * cy for every edge.
    let lo = xMin + 0.5;
    let hi = xMax + 0.5;
    for (let k = 0; k < m && lo <= hi; k++) {
      const nx = edges[k * 3] as number;
      const limit = 0.5 + (edges[k * 3 + 2] as number) - (edges[k * 3 + 1] as number) * cy;
      if (nx > 1e-12) hi = Math.min(hi, limit / nx);
      else if (nx < -1e-12) lo = Math.max(lo, limit / nx);
      else if (limit < 0) hi = -Infinity;
    }
    if (hi < lo) continue;
    const x0 = Math.max(xMin, Math.floor(lo - 0.5));
    const x1 = Math.min(xMax, Math.ceil(hi - 0.5));
    const row = (y - mask.y) * mask.width - mask.x;
    for (let x = x0; x <= x1; x++) {
      const cx = x + 0.5;
      let outside = -Infinity;
      for (let k = 0; k < m; k++) {
        const d = (edges[k * 3] as number) * cx + (edges[k * 3 + 1] as number) * cy - (edges[k * 3 + 2] as number);
        if (d > outside) outside = d;
      }
      const v = Math.min(1, Math.max(0, 0.5 - outside)) * alpha;
      const k = row + x;
      if (v > (data[k] as number)) data[k] = v;
    }
  }
}

const hullOrder = new Int32Array(16);
const hullIdx = new Int32Array(34);

/** Convex hull (Andrew's monotone chain) of up to 16 points into `out`; returns the vertex count. */
export function convexHull(points: ArrayLike<number>, n: number, out: Float64Array): number {
  if (n > 16) throw new Error('convexHull supports at most 16 points');
  for (let i = 0; i < n; i++) hullOrder[i] = i;
  for (let i = 1; i < n; i++) {
    const k = hullOrder[i] as number;
    const kx = points[k * 2] as number;
    const ky = points[k * 2 + 1] as number;
    let j = i - 1;
    while (j >= 0) {
      const o = hullOrder[j] as number;
      const ox = points[o * 2] as number;
      const oy = points[o * 2 + 1] as number;
      if (ox < kx || (ox === kx && oy <= ky)) break;
      hullOrder[j + 1] = o;
      j--;
    }
    hullOrder[j + 1] = k;
  }
  const cross = (o: number, a: number, b: number): number =>
    ((points[a * 2] as number) - (points[o * 2] as number)) * ((points[b * 2 + 1] as number) - (points[o * 2 + 1] as number)) -
    ((points[a * 2 + 1] as number) - (points[o * 2 + 1] as number)) * ((points[b * 2] as number) - (points[o * 2] as number));
  let m = 0;
  for (let i = 0; i < n; i++) {
    const p = hullOrder[i] as number;
    while (m >= 2 && cross(hullIdx[m - 2] as number, hullIdx[m - 1] as number, p) <= 0) m--;
    hullIdx[m++] = p;
  }
  const lower = m + 1;
  for (let i = n - 2; i >= 0; i--) {
    const p = hullOrder[i] as number;
    while (m >= lower && cross(hullIdx[m - 2] as number, hullIdx[m - 1] as number, p) <= 0) m--;
    hullIdx[m++] = p;
  }
  const count = Math.max(0, m - 1);
  for (let i = 0; i < count; i++) {
    const p = hullIdx[i] as number;
    out[i * 2] = points[p * 2] as number;
    out[i * 2 + 1] = points[p * 2 + 1] as number;
  }
  return count;
}
