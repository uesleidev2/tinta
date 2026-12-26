import { describe, expect, it } from 'vitest';
import { BRUSHES } from '../src/render/brushes/index.js';
import { CoverageMask, createPrng } from '../src/render/index.js';
import { PointBuffer, smoothPolyline, StreamingSmoother } from '../src/render/points.js';

function wiggle(seed: number, count: number): number[] {
  const random = createPrng(seed);
  const points: number[] = [];
  let x = 60;
  let y = 60;
  for (let i = 0; i < count; i++) {
    x += (random() - 0.3) * 9;
    y += (random() - 0.5) * 9;
    points.push(Math.round(x * 100) / 100, Math.round(y * 100) / 100);
  }
  return points;
}

describe('StreamingSmoother', () => {
  it('produces smoothPolyline output (minus the final point) however the input grows', () => {
    const points = wiggle(3, 80);
    for (const step of [2, 7.5]) {
      const streaming = new StreamingSmoother(step);
      for (let n = 1; n <= 80; n += 1 + (n % 4)) {
        const stable = streaming.advance(points.slice(0, n * 2));
        const full = new PointBuffer();
        smoothPolyline(points.slice(0, n * 2), full, step);
        const expected = n >= 2 ? full.count - 1 : full.count;
        expect(stable).toBe(expected);
        expect(Array.from(streaming.out.data.subarray(0, stable * 2))).toEqual(Array.from(full.data.subarray(0, stable * 2)));
      }
    }
  });
});

describe('windowed brush painting', () => {
  for (const kind of ['brush', 'calligraphy-brush', 'calligraphy-pen', 'marker', 'oil'] as const) {
    it(`${kind}: painting new segments in windows equals painting the whole polyline`, () => {
      const brush = BRUSHES[kind];
      const size = 14;
      const seed = 99;
      const raw = wiggle(11, 60);
      const smoothed = new PointBuffer();
      smoothPolyline(raw, smoothed, Math.max(2, size / 4));
      const count = smoothed.count;
      const area = { x: 0, y: 0, width: 600, height: 300 };
      const full = new CoverageMask(area);
      brush.paint(full, { points: smoothed.data.subarray(0, count * 2), count, size, seed });
      const parts = new CoverageMask(area);
      let painted = 0;
      const total = count - 1;
      while (painted < total) {
        const end = Math.min(total, painted + 1 + (painted % 5));
        const first = Math.max(0, painted - 1);
        brush.paint(parts, {
          points: smoothed.data.subarray(first * 2, (end + 1) * 2),
          count: end + 1 - first,
          size,
          seed,
          indexBase: first,
          paintFrom: painted,
          lastIndex: total - 1,
        });
        painted = end;
      }
      let diff = 0;
      for (let i = 0; i < full.data.length; i++) diff = Math.max(diff, Math.abs((full.data[i] as number) - (parts.data[i] as number)));
      expect(diff).toBe(0);
    });
  }
});
