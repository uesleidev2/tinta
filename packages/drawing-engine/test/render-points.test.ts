import { describe, expect, it } from 'vitest';
import { forEachSpaced, PointBuffer, smoothPolyline } from '../src/render/points.js';

function list(buffer: PointBuffer): number[][] {
  return Array.from({ length: buffer.count }, (_, i) => [buffer.x(i), buffer.y(i)]);
}

describe('smoothPolyline', () => {
  it('passes through single points and two-point lines unchanged', () => {
    const out = new PointBuffer(1);
    smoothPolyline([3, 4], out);
    expect(list(out)).toEqual([[3, 4]]);
    smoothPolyline([3, 4, 10, 12], out);
    expect(list(out)).toEqual([[3, 4], [10, 12]]);
    smoothPolyline([], out);
    expect(out.count).toBe(0);
  });

  it('starts and ends on the input endpoints and stays inside the input bbox', () => {
    const input = [0, 0, 50, 100, 100, 0, 150, 100];
    const out = new PointBuffer(2);
    smoothPolyline(input, out);
    expect(list(out)[0]).toEqual([0, 0]);
    expect(list(out).at(-1)).toEqual([150, 100]);
    for (const [x, y] of list(out)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(150);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(100);
    }
    expect(out.count).toBeGreaterThan(4);
  });

  it('rounds corners: the sharp input vertex is not on the smoothed path', () => {
    const out = new PointBuffer();
    smoothPolyline([0, 0, 50, 50, 100, 0], out);
    expect(list(out).some(([x, y]) => x === 50 && y === 50)).toBe(false);
  });

  it('coarser steps produce fewer points', () => {
    const input = Array.from({ length: 200 }, (_, i) => (i % 2 === 0 ? i * 2 : Math.sin(i / 10) * 40));
    const fine = new PointBuffer();
    const coarse = new PointBuffer();
    smoothPolyline(input, fine, 2);
    smoothPolyline(input, coarse, 20);
    expect(coarse.count).toBeLessThan(fine.count / 3);
  });

  it('grows past its initial capacity', () => {
    const out = new PointBuffer(1);
    for (let i = 0; i < 1000; i++) out.push(i, -i);
    expect(out.count).toBe(1000);
    expect(out.x(999)).toBe(999);
  });
});

describe('forEachSpaced', () => {
  it('visits the start and then every spacing pixels across segments', () => {
    const visits: number[][] = [];
    forEachSpaced([0, 0, 5, 0, 5, 5], 3, 2, (x, y) => visits.push([x, y]));
    expect(visits).toEqual([[0, 0], [2, 0], [4, 0], [5, 1], [5, 3], [5, 5]]);
  });

  it('visits a lone point once', () => {
    const visits: number[][] = [];
    forEachSpaced([7, 8], 1, 4, (x, y) => visits.push([x, y]));
    expect(visits).toEqual([[7, 8]]);
  });

  it('skips duplicate points without dividing by zero', () => {
    const visits: number[][] = [];
    forEachSpaced([0, 0, 0, 0, 3, 0], 3, 1, (x, y) => visits.push([x, y]));
    expect(visits).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]]);
  });
});
