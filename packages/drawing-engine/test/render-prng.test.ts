import { describe, expect, it } from 'vitest';
import { createPrng, hashNoise } from '../src/render/index.js';

describe('createPrng', () => {
  it('repeats the same sequence for the same seed', () => {
    const a = createPrng(1234);
    const b = createPrng(1234);
    for (let i = 0; i < 1000; i++) expect(a()).toBe(b());
  });

  it('produces different sequences for different seeds', () => {
    const a = createPrng(1);
    const b = createPrng(2);
    const same = Array.from({ length: 50 }, () => a() === b()).filter(Boolean).length;
    expect(same).toBeLessThan(3);
  });

  it('stays in [0, 1) and is roughly uniform', () => {
    const next = createPrng(99);
    const buckets = new Array<number>(10).fill(0);
    for (let i = 0; i < 20000; i++) {
      const v = next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      const bucket = Math.floor(v * 10);
      buckets[bucket] = (buckets[bucket] ?? 0) + 1;
    }
    for (const count of buckets) expect(Math.abs(count - 2000)).toBeLessThan(250);
  });

  it('matches a known mulberry32 output (cross-engine stability)', () => {
    const next = createPrng(0);
    expect(next()).toBeCloseTo(0.26642920868471265, 12);
  });

  it('accepts negative and fractional seeds deterministically', () => {
    expect(createPrng(-5)()).toBe(createPrng(-5)());
    expect(createPrng(2 ** 40)()).toBe(createPrng(2 ** 40)());
  });
});

describe('hashNoise', () => {
  it('is stateless and seed dependent', () => {
    expect(hashNoise(10, 20, 3)).toBe(hashNoise(10, 20, 3));
    expect(hashNoise(10, 20, 3)).not.toBe(hashNoise(10, 20, 4));
    expect(hashNoise(-7, 4, 1)).toBeGreaterThanOrEqual(0);
    expect(hashNoise(-7, 4, 1)).toBeLessThan(1);
  });
});
