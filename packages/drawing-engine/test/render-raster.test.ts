import { describe, expect, it } from 'vitest';
import { CoverageMask, createPrng } from '../src/render/index.js';
import { capsuleCoverage, capsuleProximity, convexCoverage, convexHull } from '../src/render/raster.js';

const AREA = { x: -5, y: -5, width: 70, height: 70 };

function referenceCapsule(mask: CoverageMask, ax: number, ay: number, bx: number, by: number, radius: number, alpha: number): void {
  const reach = Math.max(0.5, radius) + 0.5;
  for (let y = mask.y; y < mask.y + mask.height; y++) {
    for (let x = mask.x; x < mask.x + mask.width; x++) {
      const px = x + 0.5 - ax;
      const py = y + 0.5 - ay;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy) / len2)) : 0;
      const d = Math.hypot(px - dx * t, py - dy * t);
      if (d < reach) mask.max(x, y, Math.min(1, reach - d) * alpha);
    }
  }
}

function referenceConvex(mask: CoverageMask, verts: number[], alpha: number): void {
  const n = verts.length / 2;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += (verts[i * 2] as number) * (verts[j * 2 + 1] as number) - (verts[j * 2] as number) * (verts[i * 2 + 1] as number);
  }
  const sign = Math.sign(area);
  const xs = verts.filter((_, i) => i % 2 === 0);
  const ys = verts.filter((_, i) => i % 2 === 1);
  // Acute corners would grow distance-field spikes; coverage is limited to the bbox plus one pixel.
  const left = Math.floor(Math.min(...xs) - 1);
  const right = Math.ceil(Math.max(...xs) + 1);
  const top = Math.floor(Math.min(...ys) - 1);
  const bottom = Math.ceil(Math.max(...ys) + 1);
  for (let y = Math.max(mask.y, top); y <= Math.min(mask.y + mask.height - 1, bottom); y++) {
    for (let x = Math.max(mask.x, left); x <= Math.min(mask.x + mask.width - 1, right); x++) {
      let outside = -Infinity;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ex = (verts[j * 2] as number) - (verts[i * 2] as number);
        const ey = (verts[j * 2 + 1] as number) - (verts[i * 2 + 1] as number);
        const d = (sign * (ey * (x + 0.5 - (verts[i * 2] as number)) - ex * (y + 0.5 - (verts[i * 2 + 1] as number)))) / Math.hypot(ex, ey);
        outside = Math.max(outside, d);
      }
      mask.max(x, y, Math.min(1, Math.max(0, 0.5 - outside)) * alpha);
    }
  }
}

function expectClose(actual: CoverageMask, expected: CoverageMask): void {
  for (let i = 0; i < actual.data.length; i++) {
    expect(Math.abs((actual.data[i] as number) - (expected.data[i] as number))).toBeLessThan(1e-5);
  }
}

describe('capsuleCoverage', () => {
  it('matches a brute-force reference for random segments (row-span culling is exact)', () => {
    const random = createPrng(7);
    for (let n = 0; n < 60; n++) {
      const ax = random() * 60;
      const ay = random() * 60;
      const horizontal = n % 5 === 0;
      const vertical = n % 7 === 0;
      const bx = vertical ? ax : random() * 60;
      const by = horizontal ? ay : random() * 60;
      const radius = random() * 12;
      const actual = new CoverageMask(AREA);
      const expected = new CoverageMask(AREA);
      capsuleCoverage(actual, ax, ay, bx, by, radius, 0.8);
      referenceCapsule(expected, ax, ay, bx, by, radius, 0.8);
      expectClose(actual, expected);
    }
  });

  it('handles zero-length segments as discs', () => {
    const actual = new CoverageMask(AREA);
    const expected = new CoverageMask(AREA);
    capsuleCoverage(actual, 30.3, 20.7, 30.3, 20.7, 6);
    referenceCapsule(expected, 30.3, 20.7, 30.3, 20.7, 6, 1);
    expectClose(actual, expected);
  });

  it('proximity is 1 on the centerline and falls to 0 at the edge', () => {
    const mask = new CoverageMask(AREA);
    capsuleProximity(mask, 10.5, 30.5, 50.5, 30.5, 10);
    expect(mask.get(30, 30)).toBeCloseTo(1, 6);
    expect(mask.get(30, 20)).toBeCloseTo(0.5 / 10.5, 6);
    expect(mask.get(30, 19)).toBe(0);
  });
});

describe('convexCoverage', () => {
  it('matches a brute-force reference for random convex hulls', () => {
    const random = createPrng(11);
    const hull = new Float64Array(32);
    for (let n = 0; n < 40; n++) {
      const pts = Array.from({ length: 8 }, () => random() * 60);
      const count = convexHull(pts, 4, hull);
      if (count < 3) continue;
      const verts = Array.from(hull.subarray(0, count * 2));
      const actual = new CoverageMask(AREA);
      const expected = new CoverageMask(AREA);
      convexCoverage(actual, verts, count, 0.7);
      referenceConvex(expected, verts, 0.7);
      expectClose(actual, expected);
    }
  });

  it('fills axis-aligned rectangles exactly on pixel boundaries', () => {
    const mask = new CoverageMask(AREA);
    convexCoverage(mask, [10, 10, 20, 10, 20, 15, 10, 15], 4);
    expect(mask.get(10, 10)).toBe(1);
    expect(mask.get(19, 14)).toBe(1);
    expect(mask.get(20, 12)).toBe(0);
    expect(mask.get(9, 12)).toBe(0);
  });

  it('ignores degenerate polygons', () => {
    const mask = new CoverageMask(AREA);
    convexCoverage(mask, [0, 0, 10, 10, 20, 20], 3);
    expect(mask.data.every((v) => v === 0)).toBe(true);
  });
});

describe('convexHull', () => {
  it('drops interior and collinear points', () => {
    const out = new Float64Array(32);
    const count = convexHull([0, 0, 10, 0, 10, 10, 0, 10, 5, 5, 5, 0], 6, out);
    expect(count).toBe(4);
    expect(Array.from(out.subarray(0, 8)).sort()).toEqual([0, 0, 0, 0, 10, 10, 10, 10]);
  });
});
