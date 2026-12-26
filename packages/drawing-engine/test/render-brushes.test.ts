import { describe, expect, it } from 'vitest';
import { getStrokeBounds } from '../src/render/index.js';
import { airbrushRadius } from '../src/render/brushes/airbrush.js';
import { ALL_BRUSHES, coveredPixels, rasterize, strokeOp, sum } from './render-helpers.js';

describe('brushes', () => {
  for (const brush of ALL_BRUSHES) {
    describe(brush, () => {
      it('is deterministic for the same op', () => {
        const op = strokeOp({ brush, size: 12 });
        expect(Array.from(rasterize(op).data)).toEqual(Array.from(rasterize(op).data));
      });

      it('keeps all coverage inside getStrokeBounds', () => {
        for (const size of [1, 5, 24, 200]) {
          const op = strokeOp({ brush, size, points: [100, 100, 140, 90, 141, 160, 60, 120] });
          const bounds = getStrokeBounds(op);
          if (!bounds) throw new Error('expected bounds');
          for (const [x, y] of coveredPixels(rasterize(op, 40))) {
            expect(x >= bounds.x && x < bounds.x + bounds.width && y >= bounds.y && y < bounds.y + bounds.height).toBe(true);
          }
        }
      });

      it('paints something for a single point', () => {
        expect(sum(rasterize(strokeOp({ brush, size: 10, points: [50, 50] })))).toBeGreaterThan(0);
      });

      it('writes coverage in [0, 1]', () => {
        for (const v of rasterize(strokeOp({ brush, size: 16 })).data) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      });

      it.skipIf(brush === 'airbrush')('leaves no gaps along a fast straight move', () => {
        const op = strokeOp({ brush, size: 10, points: [0, 50, 300, 50] });
        const mask = rasterize(op);
        let empty = 0;
        for (let x = 5; x < 295; x++) {
          let column = 0;
          for (let y = 40; y <= 60; y++) column += mask.get(x, y);
          if (column === 0) empty++;
        }
        expect(empty).toBe(0);
      });
    });
  }

  it('depends on the seed for random brushes only', () => {
    for (const brush of ['airbrush', 'oil', 'crayon', 'natural-pencil'] as const) {
      const a = rasterize(strokeOp({ brush, size: 20, seed: 1 }));
      const b = rasterize(strokeOp({ brush, size: 20, seed: 2 }));
      expect(Array.from(a.data)).not.toEqual(Array.from(b.data));
    }
    const a = rasterize(strokeOp({ brush: 'brush', seed: 1 }));
    const b = rasterize(strokeOp({ brush: 'brush', seed: 2 }));
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
  });

  it('does not darken where a stroke crosses itself (brush, marker, watercolor)', () => {
    for (const brush of ['brush', 'marker', 'watercolor'] as const) {
      const once = rasterize(strokeOp({ brush, size: 14, points: [20, 50, 120, 50] }));
      const back = rasterize(strokeOp({ brush, size: 14, points: [20, 50, 120, 50, 20, 50, 120, 50] }));
      expect(back.get(70, 50)).toBeCloseTo(once.get(70, 50), 6);
    }
  });

  it('round brush is fully opaque in the middle and antialiased at the edge', () => {
    const mask = rasterize(strokeOp({ brush: 'brush', size: 10, points: [20, 50, 80, 50] }));
    // Centerline on the y=50 pixel boundary: rows 45..54 are inside, rows 44 and 55 just outside.
    expect(mask.get(50, 50)).toBe(1);
    expect(mask.get(50, 45)).toBe(1);
    expect(mask.get(50, 54)).toBe(1);
    expect(mask.get(50, 44)).toBe(0);
    expect(mask.get(50, 55)).toBe(0);
    const capped = rasterize(strokeOp({ brush: 'brush', size: 9, points: [20.3, 50.3, 80.3, 50.3] }));
    const edge = capped.get(50, 45);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(1);
  });

  it('marker caps coverage at 0.5 and has square caps', () => {
    const mask = rasterize(strokeOp({ brush: 'marker', size: 10, points: [20, 50, 80, 50] }));
    expect(Math.max(...mask.data)).toBeCloseTo(0.5, 6);
    // Square cap extends half the size past the endpoint, corners included.
    expect(mask.get(16, 46)).toBeCloseTo(0.5, 6);
  });

  it('calligraphy is wide across the nib and thin along it', () => {
    const across = sum(rasterize(strokeOp({ brush: 'calligraphy-brush', size: 20, points: [50, 50, 70, 70] })));
    const along = sum(rasterize(strokeOp({ brush: 'calligraphy-brush', size: 20, points: [50, 50, 70, 30] })));
    expect(across).toBeGreaterThan(along * 2);
    // The pen's nib is perpendicular to the brush's.
    const penAcross = sum(rasterize(strokeOp({ brush: 'calligraphy-pen', size: 20, points: [50, 50, 70, 30] })));
    const penAlong = sum(rasterize(strokeOp({ brush: 'calligraphy-pen', size: 20, points: [50, 50, 70, 70] })));
    expect(penAcross).toBeGreaterThan(penAlong * 2);
  });

  it('airbrush dots stay within radius and grow with distance travelled', () => {
    const op = strokeOp({ brush: 'airbrush', size: 10, points: [100, 100] });
    const radius = airbrushRadius(10);
    for (const [x, y] of coveredPixels(rasterize(op))) {
      expect(Math.hypot(x + 0.5 - 100, y + 0.5 - 100)).toBeLessThanOrEqual(radius + 1);
    }
    const short = sum(rasterize(strokeOp({ brush: 'airbrush', size: 10, points: [100, 100, 120, 100] })));
    const long = sum(rasterize(strokeOp({ brush: 'airbrush', size: 10, points: [100, 100, 220, 100] })));
    expect(long).toBeGreaterThan(short * 3);
  });

  it('watercolor is translucent with darker edges than its center', () => {
    const mask = rasterize(strokeOp({ brush: 'watercolor', size: 30, points: [20, 100, 200, 100] }));
    let center = 0;
    let edge = 0;
    for (let x = 80; x < 140; x++) {
      center += mask.get(x, 100);
      edge += mask.get(x, 100 + 16);
    }
    expect(center / 60).toBeLessThan(0.5);
    expect(edge).toBeGreaterThan(center);
  });

  it('natural pencil is thinner than the round brush at the same size', () => {
    const pencil = coveredPixels(rasterize(strokeOp({ brush: 'natural-pencil', size: 20, points: [20, 50, 120, 50] }))).length;
    const brush = coveredPixels(rasterize(strokeOp({ brush: 'brush', size: 20, points: [20, 50, 120, 50] }))).length;
    expect(pencil).toBeLessThan(brush * 0.7);
  });
});
