import { describe, expect, it } from 'vitest';
import { bresenham, CoverageMask, getStrokeBounds, rasterizeStroke } from '../src/render/index.js';
import { coveredPixels, rasterize, strokeOp } from './render-helpers.js';

function line(x0: number, y0: number, x1: number, y1: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  bresenham(x0, y0, x1, y1, (x, y) => out.push([x, y]));
  return out;
}

describe('bresenham', () => {
  it('visits a single pixel for a zero-length line', () => {
    expect(line(3, 4, 3, 4)).toEqual([[3, 4]]);
  });

  it('draws horizontal, vertical and diagonal lines including both endpoints', () => {
    expect(line(0, 0, 3, 0)).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]]);
    expect(line(0, 3, 0, 0)).toEqual([[0, 3], [0, 2], [0, 1], [0, 0]]);
    expect(line(0, 0, -2, 2)).toEqual([[0, 0], [-1, 1], [-2, 2]]);
  });

  it('is 8-connected with one pixel per step along the major axis', () => {
    const pts = line(0, 0, 10, 3);
    expect(pts).toHaveLength(11);
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1] as [number, number];
      const [bx, by] = pts[i] as [number, number];
      expect(bx - ax).toBe(1);
      expect(Math.abs(by - ay)).toBeLessThanOrEqual(1);
    }
    expect(pts.at(-1)).toEqual([10, 3]);
  });
});

describe('pencil and eraser rasterization', () => {
  it('stamps one pixel for a size-1 single point, flooring coordinates', () => {
    const mask = rasterize(strokeOp({ tool: 'pencil', size: 1, points: [5.7, 9.2] }));
    expect(coveredPixels(mask)).toEqual([[5, 9]]);
  });

  it('is aliased: coverage is exactly 0 or 1', () => {
    const mask = rasterize(strokeOp({ tool: 'pencil', size: 3, points: [0, 0, 17, 5, 3, 30] }));
    for (const v of mask.data) expect(v === 0 || v === 1).toBe(true);
  });

  it('matches the Bresenham pixels for size 1', () => {
    const mask = rasterize(strokeOp({ tool: 'pencil', size: 1, points: [0, 0, 10, 3] }));
    expect(coveredPixels(mask).sort()).toEqual(line(0, 0, 10, 3).sort());
  });

  it('stamps size x size squares (odd and even sizes)', () => {
    const odd = rasterize(strokeOp({ tool: 'eraser', size: 3, points: [10, 10] }));
    expect(coveredPixels(odd)).toHaveLength(9);
    expect(odd.get(9, 9)).toBe(1);
    expect(odd.get(11, 11)).toBe(1);
    const even = rasterize(strokeOp({ tool: 'eraser', size: 4, points: [10, 10] }));
    expect(coveredPixels(even)).toHaveLength(16);
    expect(even.get(9, 9)).toBe(1);
    expect(even.get(12, 12)).toBe(1);
    expect(even.get(8, 8)).toBe(0);
  });

  it('sweeps squares along the line without gaps (equals brute-force stamping)', () => {
    const size = 5;
    const op = strokeOp({ tool: 'pencil', size, points: [3, 4, 40, 17, 12, 33] });
    const mask = rasterize(op);
    const expected = new CoverageMask({ x: mask.x, y: mask.y, width: mask.width, height: mask.height });
    const pts = op.points;
    for (let i = 2; i < pts.length; i += 2) {
      bresenham(pts[i - 2] as number, pts[i - 1] as number, pts[i] as number, pts[i + 1] as number, (x, y) => {
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) expected.max(x + dx, y + dy, 1);
      });
    }
    expect(Array.from(mask.data)).toEqual(Array.from(expected.data));
  });

  it('stays inside the reported stroke bounds', () => {
    const op = strokeOp({ tool: 'pencil', size: 9, points: [0, 0, 50, 5] });
    const bounds = getStrokeBounds(op);
    if (!bounds) throw new Error('expected bounds');
    const covered = coveredPixels(rasterize(op));
    expect(covered.length).toBeGreaterThan(0);
    for (const [x, y] of covered) {
      expect(x).toBeGreaterThanOrEqual(bounds.x);
      expect(y).toBeGreaterThanOrEqual(bounds.y);
      expect(x).toBeLessThan(bounds.x + bounds.width);
      expect(y).toBeLessThan(bounds.y + bounds.height);
    }
  });

  it('ignores empty point lists', () => {
    const op = strokeOp({ tool: 'pencil', points: [] });
    expect(getStrokeBounds(op)).toBeNull();
    const mask = new CoverageMask({ x: 0, y: 0, width: 4, height: 4 });
    rasterizeStroke(mask, op);
    expect(coveredPixels(mask)).toEqual([]);
  });

  it('clips writes to the mask (strokes crossing canvas edges)', () => {
    const mask = new CoverageMask({ x: 0, y: 0, width: 10, height: 10 });
    rasterizeStroke(mask, strokeOp({ tool: 'pencil', size: 4, points: [-5, 5, 15, 5] }));
    expect(mask.get(0, 5)).toBe(1);
    expect(mask.get(9, 5)).toBe(1);
    expect(coveredPixels(mask)).toHaveLength(40);
  });
});
