import { describe, expect, it } from 'vitest';
import { polygonSpans } from '../src/render/index.js';
import { polygonMask } from '../src/render/region.js';

function spans(points: number[], clip = { x: -50, y: -50, width: 200, height: 200 }): string[] {
  const out: string[] = [];
  polygonSpans(points, clip, (y, x0, x1) => out.push(`${y}:${x0}-${x1}`));
  return out;
}

describe('polygonSpans', () => {
  it('covers exactly the pixels of an integer rectangle polygon', () => {
    expect(spans([2, 1, 5, 1, 5, 3, 2, 3])).toEqual(['1:2-5', '2:2-5']);
  });

  it('includes pixels whose center is inside a triangle', () => {
    const mask = polygonMask([0, 0, 4, 0, 0, 4], { x: 0, y: 0, width: 4, height: 4 });
    // Centers exactly on the hypotenuse (x + y = 4) are outside: spans are half-open.
    expect(Array.from(mask)).toEqual([1, 1, 1, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('uses even-odd for self-intersecting polygons', () => {
    // Bow-tie: the two lobes are filled, nothing is double-counted.
    const out = spans([0, 0, 10, 10, 10, 0, 0, 10]);
    expect(out.length).toBeGreaterThan(0);
    for (const s of out) {
      const [, range] = s.split(':');
      const [a, b] = (range ?? '').split('-').map(Number);
      expect((b as number) - (a as number)).toBeGreaterThan(0);
    }
  });

  it('clips to the clip rect', () => {
    expect(spans([-10, -10, 10, -10, 10, 10, -10, 10], { x: 0, y: 0, width: 3, height: 2 })).toEqual(['0:0-3', '1:0-3']);
  });

  it('ignores polygons with fewer than 3 points', () => {
    expect(spans([0, 0, 10, 10])).toEqual([]);
  });
});
