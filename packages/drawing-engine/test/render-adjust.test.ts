import { describe, expect, it } from 'vitest';
import { ADJUST_EFFECTS, ADJUST_PARAMS, type AdjustEffect, type AdjustOp } from '@tinta/shared';
import { applyAdjust, createPrng, defaultAdjustParams, polygonMask, renderOp, type PixelBuffer } from '../src/render/index.js';
import { blurReach } from '../src/render/adjust-filters.js';
import { fakeCanvas, fakeEnv } from './render-fake-canvas.js';

function noiseImage(width: number, height: number, seed = 1, transparent = false): PixelBuffer {
  const next = createPrng(seed);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.floor(next() * 256);
    data[i + 1] = Math.floor(next() * 256);
    data[i + 2] = Math.floor(next() * 256);
    data[i + 3] = transparent ? Math.floor(next() * 256) : 255;
  }
  return { data, width, height };
}

function solidImage(width: number, height: number, rgba: [number, number, number, number]): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { data, width, height };
}

const clone = (image: PixelBuffer): PixelBuffer => ({ ...image, data: new Uint8ClampedArray(image.data) });
const full = (image: PixelBuffer) => ({ x: 0, y: 0, width: image.width, height: image.height });
const pixel = (image: PixelBuffer, x: number, y: number) => Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4));

/** Parameters that visibly change a noisy image for every effect. */
const STRONG: Partial<Record<AdjustEffect, Record<string, number>>> = {
  'brightness-contrast': { brightness: 30, contrast: 40 },
  'hue-saturation': { hue: 90, saturation: 150, lightness: 10 },
  'gaussian-blur': { radius: 6 },
  pixelate: { size: 5 },
  posterize: { levels: 4 },
};
const paramsFor = (effect: AdjustEffect) => STRONG[effect] ?? defaultAdjustParams(effect);

function changedOutside(before: PixelBuffer, after: PixelBuffer, inside: (x: number, y: number) => boolean): number {
  let count = 0;
  for (let y = 0; y < before.height; y++) {
    for (let x = 0; x < before.width; x++) {
      if (inside(x, y)) continue;
      const i = (y * before.width + x) * 4;
      for (let c = 0; c < 4; c++) if (before.data[i + c] !== after.data[i + c]) count++;
    }
  }
  return count;
}

describe('applyAdjust', () => {
  for (const effect of ADJUST_EFFECTS) {
    it(`${effect}: deterministic, changes pixels, and writes only inside the area and mask`, () => {
      const source = noiseImage(40, 30, 7, true);
      const area = { x: 5, y: 4, width: 22, height: 18 };
      const inside = polygonMask([5, 4, 27, 4, 5, 22], area);
      const a = clone(source);
      const b = clone(source);
      applyAdjust(a, area, inside, effect, paramsFor(effect), 1234);
      applyAdjust(b, area, inside, effect, paramsFor(effect), 1234);
      expect(Array.from(a.data)).toEqual(Array.from(b.data));
      expect(Array.from(a.data)).not.toEqual(Array.from(source.data));
      const insideAt = (x: number, y: number) =>
        x >= area.x && y >= area.y && x < area.x + area.width && y < area.y + area.height && inside[(y - area.y) * area.width + (x - area.x)] === 1;
      expect(changedOutside(source, a, insideAt)).toBe(0);
    });
  }

  it('has a default for every parameter, inside its range', () => {
    for (const effect of ADJUST_EFFECTS) {
      for (const [key, [min, max, def]] of Object.entries(ADJUST_PARAMS[effect])) {
        expect(def, `${effect}.${key}`).toBeGreaterThanOrEqual(min);
        expect(def, `${effect}.${key}`).toBeLessThanOrEqual(max);
      }
    }
  });

  const identities: Array<[AdjustEffect, Record<string, number>]> = [
    ['brightness-contrast', { brightness: 0, contrast: 0 }],
    ['hue-saturation', { hue: 0, saturation: 100, lightness: 0 }],
    ['gaussian-blur', { radius: 0 }],
    ['pixelate', { size: 1 }],
    ['noise', { intensity: 0, saturation: 100, coverage: 100 }],
    ['noise', { intensity: 64, saturation: 100, coverage: 0 }],
  ];
  for (const [effect, params] of identities) {
    it(`${effect} ${JSON.stringify(params)} changes nothing`, () => {
      const source = noiseImage(32, 24, 3, true);
      const out = clone(source);
      applyAdjust(out, full(out), null, effect, params, 99);
      expect(Array.from(out.data)).toEqual(Array.from(source.data));
    });
  }

  it('invert twice restores the image and keeps alpha', () => {
    const source = noiseImage(16, 16, 5, true);
    const out = clone(source);
    applyAdjust(out, full(out), null, 'invert', {}, 0);
    expect(pixel(out, 3, 3)).toEqual(pixel(source, 3, 3).map((v, i) => (i === 3 ? v : 255 - v)));
    applyAdjust(out, full(out), null, 'invert', {}, 0);
    expect(Array.from(out.data)).toEqual(Array.from(source.data));
  });

  it('black and white makes gray pixels with Paint.NET luma', () => {
    const out = solidImage(2, 2, [255, 0, 0, 255]);
    applyAdjust(out, full(out), null, 'black-and-white', {}, 0);
    expect(pixel(out, 0, 0)).toEqual([76, 76, 76, 255]);
  });

  it('sepia tints gray toward brown', () => {
    const out = solidImage(1, 1, [128, 128, 128, 255]);
    applyAdjust(out, full(out), null, 'sepia', {}, 0);
    const [r, g, b] = pixel(out, 0, 0);
    expect(r).toBeGreaterThan(g!);
    expect(g).toBeGreaterThan(b!);
  });

  it('posterize to 2 levels leaves only 0 and 255', () => {
    const out = noiseImage(16, 16, 9);
    applyAdjust(out, full(out), null, 'posterize', { levels: 2 }, 0);
    for (let i = 0; i < out.data.length; i += 4) for (let c = 0; c < 3; c++) expect([0, 255]).toContain(out.data[i + c]);
  });

  it('auto-level stretches a low-contrast image to the full range', () => {
    const out = solidImage(10, 10, [100, 100, 100, 255]);
    for (let i = 0; i < 50 * 4; i += 4) out.data.set([140, 120, 110, 255], i);
    applyAdjust(out, full(out), null, 'auto-level', {}, 0);
    expect(pixel(out, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(pixel(out, 9, 9)).toEqual([0, 0, 0, 255]);
  });

  it('brightness raises and full contrast thresholds', () => {
    const out = solidImage(1, 1, [100, 100, 100, 255]);
    applyAdjust(out, full(out), null, 'brightness-contrast', { brightness: 20, contrast: 0 }, 0);
    expect(pixel(out, 0, 0)).toEqual([120, 120, 120, 255]);
    const t = solidImage(1, 1, [100, 100, 100, 255]);
    applyAdjust(t, full(t), null, 'brightness-contrast', { brightness: 0, contrast: 100 }, 0);
    expect(pixel(t, 0, 0)).toEqual([0, 0, 0, 255]);
  });

  it('hue rotation by 120° turns red into green', () => {
    const out = solidImage(1, 1, [255, 0, 0, 255]);
    applyAdjust(out, full(out), null, 'hue-saturation', { hue: 120, saturation: 100, lightness: 0 }, 0);
    expect(pixel(out, 0, 0)).toEqual([0, 255, 0, 255]);
    applyAdjust(out, full(out), null, 'hue-saturation', { hue: 0, saturation: 0, lightness: 0 }, 0);
    const [r, g, b] = pixel(out, 0, 0);
    expect(r).toBe(g);
    expect(g).toBe(b);
  });

  it('blur keeps flat areas exact, spreads a dot and never darkens next to transparency', () => {
    const flat = solidImage(30, 30, [12, 200, 99, 255]);
    applyAdjust(flat, full(flat), null, 'gaussian-blur', { radius: 8 }, 0);
    expect(pixel(flat, 15, 15)).toEqual([12, 200, 99, 255]);
    expect(pixel(flat, 0, 0)).toEqual([12, 200, 99, 255]);

    const dot = solidImage(21, 21, [255, 0, 0, 0]);
    dot.data.set([255, 0, 0, 255], (10 * 21 + 10) * 4);
    applyAdjust(dot, full(dot), null, 'gaussian-blur', { radius: 3 }, 0);
    const center = pixel(dot, 10, 10);
    const near = pixel(dot, 11, 10);
    expect(center[3]).toBeLessThan(255);
    expect(near[3]).toBeGreaterThan(0);
    expect(near.slice(0, 3)).toEqual([255, 0, 0]);
    expect(pixel(dot, 0, 0)[3]).toBe(0);
  });

  it('blur near the area edge matches blurring the whole image (reads around the area)', () => {
    const source = noiseImage(60, 50, 11);
    const whole = clone(source);
    applyAdjust(whole, full(whole), null, 'gaussian-blur', { radius: 5 }, 0);
    const reach = blurReach(5);
    const area = { x: 20, y: 15, width: 12, height: 10 };
    const read = { x: area.x - reach, y: area.y - reach, width: area.width + reach * 2, height: area.height + reach * 2 };
    const crop: PixelBuffer = { width: read.width, height: read.height, data: new Uint8ClampedArray(read.width * read.height * 4) };
    for (let y = 0; y < read.height; y++) crop.data.set(source.data.subarray(((read.y + y) * 60 + read.x) * 4, ((read.y + y) * 60 + read.x + read.width) * 4), y * read.width * 4);
    applyAdjust(crop, { x: reach, y: reach, width: area.width, height: area.height }, null, 'gaussian-blur', { radius: 5 }, 0);
    for (let y = 0; y < area.height; y++) {
      for (let x = 0; x < area.width; x++) expect(pixel(crop, reach + x, reach + y)).toEqual(pixel(whole, area.x + x, area.y + y));
    }
  });

  it('blur radius 10 on 1152×648 runs under 150 ms', () => {
    const image = noiseImage(1152, 648, 2);
    applyAdjust(clone(image), full(image), null, 'gaussian-blur', { radius: 10 }, 0);
    // Best of five, so a busy machine (other test workers, a build) does not make the budget flaky.
    let best = Infinity;
    for (let i = 0; i < 5; i++) {
      const copy = clone(image);
      const start = performance.now();
      applyAdjust(copy, full(copy), null, 'gaussian-blur', { radius: 10 }, 0);
      best = Math.min(best, performance.now() - start);
    }
    expect(best).toBeLessThan(150);
  });

  it('sharpen and emboss leave flat areas flat', () => {
    const flat = solidImage(8, 8, [90, 90, 90, 255]);
    applyAdjust(flat, full(flat), null, 'sharpen', { amount: 20 }, 0);
    expect(pixel(flat, 4, 4)).toEqual([90, 90, 90, 255]);
    applyAdjust(flat, full(flat), null, 'emboss', { angle: 45 }, 0);
    expect(pixel(flat, 4, 4)).toEqual([128, 128, 128, 255]);
  });

  it('noise depends only on the seed', () => {
    const source = solidImage(20, 20, [128, 128, 128, 255]);
    const a = clone(source);
    const b = clone(source);
    applyAdjust(a, full(a), null, 'noise', defaultAdjustParams('noise'), 1);
    applyAdjust(b, full(b), null, 'noise', defaultAdjustParams('noise'), 2);
    expect(Array.from(a.data)).not.toEqual(Array.from(b.data));
  });

  it('pixelate fills cells aligned to the document origin', () => {
    const image = noiseImage(12, 12, 4);
    applyAdjust(image, { x: 1, y: 1, width: 10, height: 10 }, null, 'pixelate', { size: 4 }, 0, 0, 0);
    expect(pixel(image, 4, 4)).toEqual(pixel(image, 7, 7));
    expect(pixel(image, 1, 1)).toEqual(pixel(image, 3, 3));
    expect(pixel(image, 3, 3)).not.toEqual(pixel(image, 4, 4));
  });
});

describe('renderOp adjust', () => {
  const op = (overrides: Partial<AdjustOp> = {}): AdjustOp => ({
    kind: 'adjust',
    effect: 'invert',
    rect: { x: 2, y: 2, width: 6, height: 6 },
    mask: null,
    params: {},
    seed: 0,
    ...overrides,
  });

  it('inverts only the rect and leaves the context balanced', () => {
    const canvas = fakeCanvas(12, 12, 255);
    renderOp(canvas.ctx, op(), fakeEnv().env);
    expect(canvas.depth()).toBe(0);
    const at = (x: number, y: number) => canvas.pixels[(y * 12 + x) * 4];
    expect(at(2, 2)).toBe(0);
    expect(at(7, 7)).toBe(0);
    expect(at(1, 1)).toBe(255);
    expect(at(8, 8)).toBe(255);
  });

  it('clips to the polygon mask and to the canvas', () => {
    const canvas = fakeCanvas(10, 10, 255);
    renderOp(canvas.ctx, op({ rect: { x: -5, y: -5, width: 30, height: 30 }, mask: [0, 0, 10, 0, 0, 10] }), fakeEnv().env);
    const at = (x: number, y: number) => canvas.pixels[(y * 10 + x) * 4];
    expect(at(1, 1)).toBe(0);
    expect(at(9, 9)).toBe(255);
  });
});
